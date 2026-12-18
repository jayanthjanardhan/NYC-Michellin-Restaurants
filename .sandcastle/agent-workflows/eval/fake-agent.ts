import * as fs from "node:fs";
import * as path from "node:path";
import type * as sandcastle from "@ai-hero/sandcastle";
import { z } from "zod/v4";
import type { Tokens } from "./prices";

// The eval harness's one test seam: a Sandcastle agent provider whose "agent"
// is a shell script. Sandcastle runs it in the case's clone, exactly where the
// real agent would run, so everything around it is the real code.
//
// For each invocation, `script` gets the rendered prompt (the stage tells the
// agent where its ioDir is) and says what the agent does:
// - `commands`: shell to run in the clone, e.g. apply a canned diff and commit;
// - `stream`: canned stream events, printed before the final result;
// - `files`: files to write first, by absolute path, e.g. canned session files
//   where Claude Code would have written them;
// - `result`: the final result text (default "done").
// A plain string is shorthand for `{ commands }`.

const streamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("result"), result: z.string() }),
  z.object({ type: z.literal("tool_call"), name: z.string(), args: z.string() }),
  z.object({ type: z.literal("session_id"), sessionId: z.string() }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type FakeStreamEvent = z.infer<typeof streamEventSchema>;

export type FakeTurn = {
  readonly commands?: string;
  readonly stream?: readonly FakeStreamEvent[];
  readonly files?: Readonly<Record<string, string>>;
  readonly result?: string;
};

export const fakeAgent = (
  script: (prompt: string) => string | FakeTurn,
  { name = "fake" }: { readonly name?: string } = {}
): sandcastle.AgentProvider => ({
  name,
  env: {},
  // Off: the harness reads Claude Code's session folder for the clone itself
  // (trace.ts), not Sandcastle's capture, so tests put canned session files
  // there with `files`. That is what covers sub-agents and resumed sessions.
  captureSessions: false,
  buildPrintCommand: ({ prompt }) => {
    const answer = script(prompt);
    const turn: FakeTurn = typeof answer === "string" ? { commands: answer } : answer;
    for (const [file, content] of Object.entries(turn.files ?? {})) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    const events = [...(turn.stream ?? []), { type: "result", result: turn.result ?? "done" }];
    const echo = events.map((e) => `printf '%s\\n' ${shellQuote(JSON.stringify(e))}`);
    return { command: ["set -e", turn.commands ?? "", ...echo].join("\n") };
  },
  parseStreamLine: (line) => {
    if (!line.startsWith("{")) return [];
    const parsed = streamEventSchema.safeParse(JSON.parse(line));
    if (!parsed.success) return [];
    const event = parsed.data;
    // Sandcastle shows the final result as text too.
    return event.type === "result" ? [{ type: "text", text: event.result }, event] : [event];
  },
});

const shellQuote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

// The ioDir a stage's prompt names, so a script can read and write there.
export const ioDirFromPrompt = (prompt: string): string => {
  const match = /Your ticket is (\S+)\/ticket\.md/.exec(prompt);
  if (!match?.[1]) throw new Error("The prompt names no ticket file");
  return match[1];
};

// Canned Claude Code session lines, for tests of the trace.
export const sessionLines = {
  prompt: (text: string, timestamp: string): string =>
    JSON.stringify({ type: "user", timestamp, message: { role: "user", content: text } }),
  /** One API response, logged once per content block as Claude Code does. */
  response: ({
    id,
    model,
    timestamp,
    usage,
    toolCalls = 0,
  }: {
    readonly id: string;
    readonly model: string;
    readonly timestamp: string;
    readonly usage: Tokens;
    readonly toolCalls?: number;
  }): string[] => {
    const blocks = [
      { type: "text", text: "working" },
      ...Array.from({ length: toolCalls }, (_, i) => ({ type: "tool_use", id: `${id}-t${i}`, name: "Bash", input: {} })),
    ];
    return blocks.map((block) =>
      JSON.stringify({
        type: "assistant",
        timestamp,
        message: {
          id,
          model,
          content: [block],
          usage: {
            input_tokens: usage.input,
            cache_creation_input_tokens: usage.cacheWrite5m + usage.cacheWrite1h,
            cache_read_input_tokens: usage.cacheRead,
            output_tokens: usage.output,
            cache_creation: {
              ephemeral_5m_input_tokens: usage.cacheWrite5m,
              ephemeral_1h_input_tokens: usage.cacheWrite1h,
            },
          },
        },
      })
    );
  },
  toolResults: (timestamp: string, errors: readonly boolean[]): string =>
    JSON.stringify({
      type: "user",
      timestamp,
      message: {
        role: "user",
        content: errors.map((isError, i) => ({ type: "tool_result", tool_use_id: `t${i}`, is_error: isError, content: "x" })),
      },
    }),
};
