import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { encodeProjectPath } from "@ai-hero/sandcastle";
import { z } from "zod/v4";
import { addTokens, dollars, fourWay, NO_TOKENS, PRICES_AS_OF, priceOf, type Tokens } from "./prices";

// Reads what a case's agent sessions cost and how they went, from the session
// files Claude Code wrote. Claude Code keeps them per working directory:
//
//   <projects>/<encoded cwd>/<session id>.jsonl                      a session
//   <projects>/<encoded cwd>/<session id>/subagents/agent-<id>.jsonl  its sub-agents
//
// Each case's clone has its own path, so that folder holds exactly the
// sessions the case started. A resumed session (the extraction pass) appends
// to its file; every print-mode invocation starts with its own prompt entry,
// so the file splits into one segment per invocation.

export const defaultProjectsDir = (): string =>
  path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude"), "projects");

/** Where Claude Code keeps the sessions it starts in `cwd`. */
export const sessionDirFor = (projectsDir: string, cwd: string): string =>
  path.join(projectsDir, encodeProjectPath(fs.realpathSync(cwd)));

export type Usage = {
  readonly tokens: Tokens;
  /** input, cache writes (5 m + 1 h), cache reads, output */
  readonly split: ReturnType<typeof fourWay>;
  readonly dollars: number;
  /** Models that used tokens but have no row in the price table. */
  readonly unpricedModels: string[];
  readonly turns: number;
  readonly toolCalls: number;
  readonly toolErrors: number;
};

export type Segment = Usage & {
  /** The stage's own run, or a later invocation resuming it. */
  readonly role: "run" | "resume";
  readonly startedAt?: string;
  readonly endedAt?: string;
  readonly durationMs: number;
};

export type SessionTrace = Usage & {
  readonly sessionId: string;
  /** The file's path in the case's folder, e.g. `sessions/<id>.jsonl` or `judge-sessions/<id>.jsonl`. */
  readonly file: string;
  readonly kind: "session" | "subagent";
  /** For a sub-agent: the session that started it. */
  readonly parent?: string;
  readonly models: string[];
  readonly segments: Segment[];
};

export type CaseTrace = Usage & {
  /** The price table's date: dollars from different tables don't compare. */
  readonly pricesAsOf: string;
  readonly sessions: SessionTrace[];
};

// Only the parts of an entry the trace reads. Every other entry type and
// field is ignored, so a newer Claude Code adding fields changes nothing.
const usageSchema = z.object({
  input_tokens: z.number().default(0),
  cache_creation_input_tokens: z.number().default(0),
  cache_read_input_tokens: z.number().default(0),
  output_tokens: z.number().default(0),
  cache_creation: z
    .object({
      ephemeral_5m_input_tokens: z.number().default(0),
      ephemeral_1h_input_tokens: z.number().default(0),
    })
    .optional(),
});
export const blockSchema = z.looseObject({ type: z.string(), is_error: z.boolean().optional() });
export const assistantSchema = z.object({
  type: z.literal("assistant"),
  timestamp: z.string().optional(),
  message: z.object({
    id: z.string(),
    model: z.string(),
    usage: usageSchema,
    content: z.array(blockSchema).default([]),
  }),
});
export const userSchema = z.object({
  type: z.literal("user"),
  timestamp: z.string().optional(),
  isMeta: z.boolean().optional(),
  message: z.object({ content: z.union([z.string(), z.array(blockSchema)]) }),
});

/** A user entry that is a new prompt: the stage's run, or a later resume
 *  (the extraction pass). Tool results and meta notices are not. */
export const startsPrompt = (user: z.infer<typeof userSchema>): boolean =>
  typeof user.message.content === "string" && user.isMeta !== true;

export const tokensOf = (u: z.infer<typeof usageSchema>): Tokens => {
  const oneHour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return {
    input: u.input_tokens,
    // Older entries have no split; count their writes as 5-minute ones.
    cacheWrite5m: u.cache_creation ? u.cache_creation.ephemeral_5m_input_tokens : u.cache_creation_input_tokens,
    cacheWrite1h: oneHour,
    cacheRead: u.cache_read_input_tokens,
    output: u.output_tokens,
  };
};

type Turn = { readonly model: string; tokens: Tokens; toolCalls: number };

/** A segment while its entries are still being read. */
type OpenSegment = {
  turns: Map<string, Turn>;
  toolErrors: number;
  first?: number;
  last?: number;
};

// Claude Code logs local notices as "<synthetic>" messages with no usage.
const usedTokens = (t: Tokens): boolean => Object.values(t).some((n) => n > 0);

const usage = (fields: Omit<Usage, "split">): Usage => ({ ...fields, split: fourWay(fields.tokens) });

const usageOf = (turns: Iterable<Turn>, toolErrors: number): Usage => {
  let tokens = NO_TOKENS;
  let cost = 0;
  let toolCalls = 0;
  let count = 0;
  const unpriced = new Set<string>();
  for (const turn of turns) {
    if (!usedTokens(turn.tokens)) continue;
    count += 1;
    toolCalls += turn.toolCalls;
    tokens = addTokens(tokens, turn.tokens);
    const price = priceOf(turn.model);
    if (price) cost += dollars(price, turn.tokens);
    else unpriced.add(turn.model);
  }
  return usage({ tokens, dollars: cost, unpricedModels: [...unpriced], turns: count, toolCalls, toolErrors });
};

export const sumUsage = (parts: readonly Usage[]): Usage =>
  usage({
    tokens: parts.reduce((t, p) => addTokens(t, p.tokens), NO_TOKENS),
    dollars: parts.reduce((d, p) => d + p.dollars, 0),
    unpricedModels: [...new Set(parts.flatMap((p) => p.unpricedModels))],
    turns: parts.reduce((n, p) => n + p.turns, 0),
    toolCalls: parts.reduce((n, p) => n + p.toolCalls, 0),
    toolErrors: parts.reduce((n, p) => n + p.toolErrors, 0),
  });

/** Reads one session file. Throws, naming the file and line, on a line that
 *  is not JSON or a timestamp that is not a date. */
export const readSession = (
  content: string,
  where: string
): Omit<SessionTrace, "sessionId" | "file" | "kind" | "parent"> => {
  const segments: OpenSegment[] = [];
  const current = (): OpenSegment => {
    const last = segments.at(-1);
    if (last) return last;
    const fresh: OpenSegment = { turns: new Map(), toolErrors: 0 };
    segments.push(fresh);
    return fresh;
  };
  const models = new Set<string>();

  content.split("\n").forEach((line, i) => {
    if (line.trim() === "") return;
    const at = `${where}:${i + 1}`;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${at}: not JSON: ${message}`);
    }

    const user = userSchema.safeParse(entry);
    if (user.success) {
      const { content: body } = user.data.message;
      if (startsPrompt(user.data)) {
        // A new prompt starts a segment: the stage's run, or a later resume.
        const last = segments.at(-1);
        if (!last || last.turns.size > 0) {
          segments.push({ turns: new Map(), toolErrors: 0 });
        }
      } else if (typeof body !== "string") {
        current().toolErrors += body.filter((b) => b.type === "tool_result" && b.is_error === true).length;
      }
      stamp(current(), user.data.timestamp, at);
      return;
    }

    const assistant = assistantSchema.safeParse(entry);
    if (assistant.success) {
      const { message, timestamp } = assistant.data;
      const segment = current();
      stamp(segment, timestamp, at);
      // One API response is logged as one entry per content block, all with
      // the same id: count the response once, with the last usage logged.
      const turn = segment.turns.get(message.id) ?? { model: message.model, tokens: NO_TOKENS, toolCalls: 0 };
      turn.tokens = tokensOf(message.usage);
      turn.toolCalls += message.content.filter((b) => b.type === "tool_use").length;
      segment.turns.set(message.id, turn);
      if (usedTokens(turn.tokens)) models.add(message.model);
    }
  });

  const built: Segment[] = segments.map((s, i) => ({
    role: i === 0 ? "run" : "resume",
    ...usageOf(s.turns.values(), s.toolErrors),
    startedAt: s.first === undefined ? undefined : new Date(s.first).toISOString(),
    endedAt: s.last === undefined ? undefined : new Date(s.last).toISOString(),
    durationMs: s.first !== undefined && s.last !== undefined ? s.last - s.first : 0,
  }));
  return { ...sumUsage(built), models: [...models], segments: built };
};

const stamp = (segment: OpenSegment, timestamp: string | undefined, at: string) => {
  if (timestamp === undefined) return;
  const ms = Date.parse(timestamp);
  if (Number.isNaN(ms)) throw new Error(`${at}: timestamp "${timestamp}" is not a date`);
  segment.first ??= ms;
  segment.last = ms;
};

// Copies every session file started in `cwd` into `<caseDir>/<folder>/`,
// keeping Claude Code's layout, and reads each one. An agent that ran always
// leaves a session, so finding none throws rather than reporting a free run.
export const collectTrace = ({
  projectsDir,
  cwd,
  caseDir,
  folder,
}: {
  readonly projectsDir: string;
  readonly cwd: string;
  readonly caseDir: string;
  /** The folder in `caseDir` the files go to: the stage's and the judge's are kept apart. */
  readonly folder: string;
}): CaseTrace => {
  const source = sessionDirFor(projectsDir, cwd);
  if (!fs.existsSync(source)) throw new Error(`No session folder at ${source}`);
  const dest = path.join(caseDir, folder);
  fs.cpSync(source, dest, { recursive: true, filter: (from) => !from.endsWith(`${path.sep}memory`) });
  const files = listJsonl(dest);
  if (files.length === 0) throw new Error(`No session files in ${source}`);
  const sessions: SessionTrace[] = files.map((rel) => {
    const parts = rel.split(path.sep);
    const isSubagent = parts.length === 3 && parts[1] === "subagents";
    const file = path.join(folder, rel);
    return {
      sessionId: path.basename(rel, ".jsonl"),
      file,
      kind: isSubagent ? "subagent" : "session",
      parent: isSubagent ? parts[0] : undefined,
      ...readSession(fs.readFileSync(path.join(dest, rel), "utf8"), file),
    };
  });
  return { ...sumUsage(sessions), pricesAsOf: PRICES_AS_OF, sessions };
};

const listJsonl = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((rel) => rel.endsWith(".jsonl"))
    .sort();
