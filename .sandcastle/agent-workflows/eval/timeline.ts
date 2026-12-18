import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod/v4";
import { totalTokens } from "./prices";
import { assistantSchema, startsPrompt, tokensOf, userSchema } from "./trace";

// A session, turn by turn: where an agent's time and money went. Read from the
// session files the trace copied into the case folder. Each turn is one API
// response: its time, its tokens and the tool calls it made, each with a
// shortened result. A sub-agent's session sits under the call that started
// it. A resumed segment of a session (the extraction pass) is a session of
// its own.

export type TimelineCall = {
  readonly id: string;
  readonly name: string;
  /** The call's input, shortened. */
  readonly input: string;
  /** The tool's result, shortened; null when no result was logged. */
  readonly result: string | null;
  readonly isError: boolean;
  /** Sub-agent sessions this call started. */
  readonly subagents: SessionTimeline[];
};

export type TimelineTurn = {
  readonly at: string | null;
  /** Model time: from the entry before the response to the response's last
   *  logged block. Null without timestamps. */
  readonly ms: number | null;
  readonly tokens: number;
  readonly model: string;
  /** What the turn said, shortened. */
  readonly text: string;
  readonly calls: TimelineCall[];
};

export type SessionTimeline = {
  readonly sessionId: string;
  /** The raw file, relative to the run folder. */
  readonly file: string;
  /** The stage's own run; its extraction pass (the stage session resumed); a
   *  sub-agent; or some other resumed segment, which is all the log says. */
  readonly kind: "session" | "extraction" | "subagent" | "resumed";
  /** For a sub-agent: what Claude Code called it. */
  readonly description?: string;
  /** Why it couldn't be placed, when it couldn't: e.g. a corrupt meta file. */
  readonly problem?: string;
  readonly turns: TimelineTurn[];
  /** The model's time: its turns' time added up. Tool time is not in it. */
  readonly modelMs: number | null;
  /** From the segment's first entry to its last: model, tools and sub-agents. */
  readonly elapsedMs: number | null;
  readonly tokens: number;
};

export type CaseTimelines = {
  readonly sessions: SessionTimeline[];
  /** Sub-agents no call in the case's sessions started (their meta is missing). */
  readonly unattached: SessionTimeline[];
};

const SHORT_INPUT = 240;
const SHORT_RESULT = 400;

export const shorten = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

const toolUseSchema = z.looseObject({
  type: z.literal("tool_use"),
  id: z.string(),
  name: z.string(),
  input: z.unknown(),
});
const textSchema = z.looseObject({ type: z.literal("text"), text: z.string() });
const toolResultSchema = z.looseObject({
  type: z.literal("tool_result"),
  tool_use_id: z.string(),
  is_error: z.boolean().optional(),
  content: z.union([z.string(), z.array(z.looseObject({ type: z.string(), text: z.string().optional() }))]).optional(),
});
const metaSchema = z.looseObject({ toolUseId: z.string().optional(), description: z.string().optional() });

/** A call's input as a person reads it: a Bash command as itself, the rest as JSON. */
const showInput = (name: string, input: unknown): string => {
  const command = z.looseObject({ command: z.string() }).safeParse(input);
  if (name === "Bash" && command.success) return shorten(command.data.command, SHORT_INPUT);
  return shorten(JSON.stringify(input) ?? "", SHORT_INPUT);
};

const showResult = (content: z.infer<typeof toolResultSchema>["content"]): string => {
  if (content === undefined) return "";
  const text = typeof content === "string" ? content : content.map((c) => c.text ?? `[${c.type}]`).join("\n");
  return shorten(text, SHORT_RESULT);
};

type OpenTurn = {
  at: string | null;
  /** When the entry before the response was logged. */
  start: number | null;
  /** When the response's last block was logged. */
  end: number | null;
  tokens: number;
  model: string;
  text: string[];
  calls: { id: string; name: string; input: string }[];
};

/**
 * One session file, as timelines: its run, then each resumed segment (the
 * extraction pass) as a session of its own. Lines that aren't JSON are
 * skipped: the trace already reports them.
 */
export const readTimeline = (
  content: string,
  { sessionId, file, kind }: { sessionId: string; file: string; kind: "session" | "subagent" }
): SessionTimeline[] => {
  const segments: { turns: Map<string, OpenTurn>; first: number | null; last: number | null }[] = [];
  const results = new Map<string, { result: string; isError: boolean }>();
  let lastAt: number | null = null;
  const segment = () => {
    const last = segments.at(-1);
    if (last) return last;
    const fresh = { turns: new Map<string, OpenTurn>(), first: null, last: null };
    segments.push(fresh);
    return fresh;
  };

  for (const line of content.split("\n")) {
    if (line.trim() === "") continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const user = userSchema.safeParse(entry);
    if (user.success) {
      if (startsPrompt(user.data)) {
        const last = segments.at(-1);
        if (!last || last.turns.size > 0) segments.push({ turns: new Map(), first: null, last: null });
      } else if (typeof user.data.message.content !== "string") {
        for (const block of user.data.message.content) {
          const result = toolResultSchema.safeParse(block);
          if (result.success) {
            results.set(result.data.tool_use_id, {
              result: showResult(result.data.content),
              isError: result.data.is_error === true,
            });
          }
        }
      }
      const at = user.data.timestamp ? Date.parse(user.data.timestamp) : Number.NaN;
      if (Number.isFinite(at)) {
        lastAt = at;
        stamp(segment(), at);
      }
      continue;
    }
    const assistant = assistantSchema.safeParse(entry);
    if (!assistant.success) continue;
    const { message, timestamp } = assistant.data;
    const at = timestamp ? Date.parse(timestamp) : Number.NaN;
    const turns = segment().turns;
    if (Number.isFinite(at)) stamp(segment(), at);
    let turn = turns.get(message.id);
    if (!turn) {
      turn = {
        at: timestamp ?? null,
        start: lastAt,
        end: null,
        tokens: 0,
        model: message.model,
        text: [],
        calls: [],
      };
      turns.set(message.id, turn);
    }
    if (Number.isFinite(at)) turn.end = at;
    // Every entry of a response carries its usage; the last one logged counts.
    turn.tokens = totalTokens(tokensOf(message.usage));
    for (const block of message.content) {
      const use = toolUseSchema.safeParse(block);
      if (use.success) turn.calls.push({ id: use.data.id, name: use.data.name, input: showInput(use.data.name, use.data.input) });
      const text = textSchema.safeParse(block);
      if (text.success) turn.text.push(text.data.text);
    }
    if (Number.isFinite(at)) lastAt = at;
  }

  return segments
    .filter((s) => s.turns.size > 0)
    .map((s, i) => {
      const turns: TimelineTurn[] = [...s.turns.values()]
        // Claude Code's local notices have no usage: not a turn.
        .filter((t) => t.tokens > 0 || t.calls.length > 0)
        .map((t) => ({
          at: t.at,
          ms: t.start !== null && t.end !== null ? Math.max(0, t.end - t.start) : null,
          tokens: t.tokens,
          model: t.model,
          text: shorten(t.text.join("\n"), SHORT_RESULT),
          calls: t.calls.map((c) => ({
            ...c,
            result: results.get(c.id)?.result ?? null,
            isError: results.get(c.id)?.isError ?? false,
            subagents: [],
          })),
        }));
      const timed = turns.flatMap((t) => (t.ms === null ? [] : [t.ms]));
      return {
        sessionId,
        file,
        // The stage's session is resumed once, for the extraction pass. Any
        // other resumed segment is just that: the log doesn't say why.
        kind: i === 0 ? kind : kind === "session" && i === 1 ? "extraction" : "resumed",
        turns,
        modelMs: timed.length === 0 ? null : timed.reduce((a, b) => a + b, 0),
        elapsedMs: s.first !== null && s.last !== null ? s.last - s.first : null,
        tokens: turns.reduce((n, t) => n + t.tokens, 0),
      };
    });
};

const stamp = (segment: { first: number | null; last: number | null }, at: number) => {
  if (segment.first === null) segment.first = at;
  segment.last = at;
};

/**
 * Every session the case's stage (or its judge: folder "judge-sessions")
 * left, as timelines, sub-agents nested under the calls that started them.
 * `runDir` is where the report lives: file links are relative to it.
 */
export const readCaseTimelines = (caseDir: string, folder: string, runDir: string): CaseTimelines => {
  const dir = path.join(caseDir, folder);
  if (!fs.existsSync(dir)) return { sessions: [], unattached: [] };
  const rel = (file: string) => path.relative(runDir, file).split(path.sep).join("/");
  const sessions: SessionTimeline[] = [];
  const subagents: { toolUseId: string | undefined; timeline: SessionTimeline }[] = [];

  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort()) {
    const sessionId = name.replace(/\.jsonl$/, "");
    const file = path.join(dir, name);
    sessions.push(...readTimeline(fs.readFileSync(file, "utf8"), { sessionId, file: rel(file), kind: "session" }));
    const subDir = path.join(dir, sessionId, "subagents");
    if (!fs.existsSync(subDir)) continue;
    for (const sub of fs.readdirSync(subDir).filter((n) => n.endsWith(".jsonl")).sort()) {
      const subFile = path.join(subDir, sub);
      const metaFile = subFile.replace(/\.jsonl$/, ".meta.json");
      const meta = readMeta(metaFile);
      const id = sub.replace(/\.jsonl$/, "");
      for (const timeline of readTimeline(fs.readFileSync(subFile, "utf8"), { sessionId: id, file: rel(subFile), kind: "subagent" })) {
        subagents.push({
          toolUseId: "toolUseId" in meta ? meta.toolUseId : undefined,
          timeline: {
            ...timeline,
            ...("description" in meta && meta.description ? { description: meta.description } : {}),
            ...("problem" in meta ? { problem: meta.problem } : {}),
          },
        });
      }
    }
  }

  // Nest each sub-agent under its call, wherever that call is: a session or
  // another sub-agent.
  // `above`: the sub-agents already on this branch. A log can't start its
  // own ancestor, but colliding ids must not loop forever.
  const nest = (timeline: SessionTimeline, above: ReadonlySet<SessionTimeline> = new Set()): SessionTimeline => ({
    ...timeline,
    turns: timeline.turns.map((turn) => ({
      ...turn,
      calls: turn.calls.map((call) => ({
        ...call,
        subagents: subagents
          .filter((s) => s.toolUseId === call.id && s.timeline !== timeline && !above.has(s.timeline))
          .map((s) => nest(s.timeline, new Set([...above, timeline]))),
      })),
    })),
  });
  // Unattached: a sub-agent whose call is in no log we have. It still gets
  // its own sub-agents nested under it.
  const callIds = new Set(
    [...sessions, ...subagents.map((s) => s.timeline)].flatMap((t) => t.turns.flatMap((turn) => turn.calls.map((c) => c.id)))
  );
  const unattached = subagents.filter((s) => s.toolUseId === undefined || !callIds.has(s.toolUseId));
  return { sessions: sessions.map((s) => nest(s)), unattached: unattached.map((s) => nest(s.timeline)) };
};

/** A sub-agent's meta file: what started it, or why that can't be read. */
const readMeta = (
  file: string
): { readonly toolUseId?: string; readonly description?: string } | { readonly problem: string } => {
  const name = path.basename(file);
  if (!fs.existsSync(file)) return { problem: `no ${name}` };
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return { problem: `${name} is not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  const meta = metaSchema.safeParse(json);
  if (!meta.success) return { problem: `${name}: ${z.prettifyError(meta.error)}` };
  if (meta.data.toolUseId === undefined) return { problem: `${name} names no toolUseId` };
  return meta.data;
};
