import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { encodeProjectPath } from "@ai-hero/sandcastle";
import { z } from "zod/v4";
import { addTokens, dollars, fourWay, NO_TOKENS, priceOf, type Tokens } from "./prices";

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
  /** The file's path in the case's `sessions/` folder. */
  readonly file: string;
  readonly kind: "session" | "subagent";
  /** For a sub-agent: the session that started it. */
  readonly parent?: string;
  readonly models: string[];
  readonly segments: Segment[];
};

export type CaseTrace = Usage & { readonly sessions: SessionTrace[] };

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
const blockSchema = z.looseObject({ type: z.string(), is_error: z.boolean().optional() });
const assistantSchema = z.object({
  type: z.literal("assistant"),
  timestamp: z.string().optional(),
  message: z.object({
    id: z.string(),
    model: z.string(),
    usage: usageSchema,
    content: z.array(blockSchema).default([]),
  }),
});
const userSchema = z.object({
  type: z.literal("user"),
  timestamp: z.string().optional(),
  isMeta: z.boolean().optional(),
  message: z.object({ content: z.union([z.string(), z.array(blockSchema)]) }),
});

const tokensOf = (u: z.infer<typeof usageSchema>): Tokens => {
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

type Turn = { readonly model: string; readonly tokens: Tokens; toolCalls: number };

type Builder = {
  turns: Map<string, Turn>;
  toolErrors: number;
  first?: string;
  last?: string;
};

const usageOf = (turns: Iterable<Turn>, toolErrors: number): Usage => {
  let tokens = NO_TOKENS;
  let cost = 0;
  let toolCalls = 0;
  let count = 0;
  const unpriced = new Set<string>();
  for (const turn of turns) {
    const used = Object.values(turn.tokens).some((n) => n > 0);
    // Claude Code logs local notices as "<synthetic>" messages with no usage.
    if (!used) continue;
    count += 1;
    toolCalls += turn.toolCalls;
    tokens = addTokens(tokens, turn.tokens);
    const price = priceOf(turn.model);
    if (price) cost += dollars(price, turn.tokens);
    else unpriced.add(turn.model);
  }
  return {
    tokens,
    split: fourWay(tokens),
    dollars: cost,
    unpricedModels: [...unpriced],
    turns: count,
    toolCalls,
    toolErrors,
  };
};

export const sumUsage = (parts: readonly Usage[]): Usage => {
  const tokens = parts.reduce((t, p) => addTokens(t, p.tokens), NO_TOKENS);
  return {
    tokens,
    split: fourWay(tokens),
    dollars: parts.reduce((d, p) => d + p.dollars, 0),
    unpricedModels: [...new Set(parts.flatMap((p) => p.unpricedModels))],
    turns: parts.reduce((n, p) => n + p.turns, 0),
    toolCalls: parts.reduce((n, p) => n + p.toolCalls, 0),
    toolErrors: parts.reduce((n, p) => n + p.toolErrors, 0),
  };
};

/** Reads one session file. Throws, naming the file and line, on a line that is not JSON. */
export const readSession = (
  content: string,
  where: string
): Omit<SessionTrace, "sessionId" | "file" | "kind" | "parent"> => {
  const segments: Builder[] = [];
  const current = (): Builder => {
    const last = segments.at(-1);
    if (last) return last;
    const fresh: Builder = { turns: new Map(), toolErrors: 0 };
    segments.push(fresh);
    return fresh;
  };
  const models = new Set<string>();

  content.split("\n").forEach((line, i) => {
    if (line.trim() === "") return;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${where}:${i + 1}: not JSON: ${message}`);
    }

    const user = userSchema.safeParse(entry);
    if (user.success) {
      const { content: body } = user.data.message;
      if (typeof body === "string") {
        // A new prompt starts a segment: the stage's run, or a later resume.
        const last = segments.at(-1);
        if (!user.data.isMeta && (!last || last.turns.size > 0)) {
          segments.push({ turns: new Map(), toolErrors: 0 });
        }
      } else {
        current().toolErrors += body.filter((b) => b.type === "tool_result" && b.is_error === true).length;
      }
      stamp(current(), user.data.timestamp);
      return;
    }

    const assistant = assistantSchema.safeParse(entry);
    if (assistant.success) {
      const { message, timestamp } = assistant.data;
      const segment = current();
      stamp(segment, timestamp);
      // One API response is logged as one entry per content block, each with
      // the same id and usage: count the response once.
      const turn = segment.turns.get(message.id) ?? {
        model: message.model,
        tokens: tokensOf(message.usage),
        toolCalls: 0,
      };
      turn.toolCalls += message.content.filter((b) => b.type === "tool_use").length;
      segment.turns.set(message.id, turn);
      if (Object.values(turn.tokens).some((n) => n > 0)) models.add(message.model);
    }
  });

  const built: Segment[] = segments.map((s, i) => ({
    role: i === 0 ? "run" : "resume",
    ...usageOf(s.turns.values(), s.toolErrors),
    startedAt: s.first,
    endedAt: s.last,
    durationMs: s.first && s.last ? Date.parse(s.last) - Date.parse(s.first) : 0,
  }));
  return { ...sumUsage(built), models: [...models], segments: built };
};

const stamp = (b: Builder, timestamp: string | undefined) => {
  if (!timestamp) return;
  b.first ??= timestamp;
  b.last = timestamp;
};

// Copies every session file started in `cwd` into `<caseDir>/<folder>/`,
// keeping Claude Code's layout, and reads each one.
export const collectTrace = ({
  projectsDir,
  cwd,
  caseDir,
  folder = "sessions",
}: {
  readonly projectsDir: string;
  readonly cwd: string;
  readonly caseDir: string;
  readonly folder?: string;
}): CaseTrace => {
  const source = sessionDirFor(projectsDir, cwd);
  const dest = path.join(caseDir, folder);
  const sessions: SessionTrace[] = [];
  if (fs.existsSync(source)) {
    fs.cpSync(source, dest, { recursive: true, filter: (from) => !from.endsWith(`${path.sep}memory`) });
    for (const rel of listJsonl(dest)) {
      const parts = rel.split(path.sep);
      const isSubagent = parts.length === 3 && parts[1] === "subagents";
      const file = path.join(folder, rel);
      sessions.push({
        sessionId: path.basename(rel, ".jsonl"),
        file,
        kind: isSubagent ? "subagent" : "session",
        parent: isSubagent ? parts[0] : undefined,
        ...readSession(fs.readFileSync(path.join(dest, rel), "utf8"), file),
      });
    }
  }
  return { ...sumUsage(sessions), sessions };
};

const listJsonl = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((rel) => rel.endsWith(".jsonl"))
    .sort();
