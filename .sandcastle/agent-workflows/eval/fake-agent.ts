import type * as sandcastle from "@ai-hero/sandcastle";

// The eval harness's one test seam: a Sandcastle agent provider whose "agent"
// is a shell script. Sandcastle runs it in the case's clone, exactly where the
// real agent would run, so everything around it is the real code. `script`
// gets the rendered prompt (the stage tells the agent where its ioDir is) and
// returns the shell commands to run, e.g. apply a canned diff and commit.
export const fakeAgent = (
  script: (prompt: string) => string
): sandcastle.AgentProvider => ({
  name: "fake",
  env: {},
  captureSessions: false,
  buildPrintCommand: ({ prompt }) => ({
    command: `set -e\n${script(prompt)}\necho '{"type":"result","result":"done"}'`,
  }),
  parseStreamLine: (line) => {
    if (!line.startsWith("{")) return [];
    const event: unknown = JSON.parse(line);
    if (
      typeof event === "object" &&
      event !== null &&
      "type" in event &&
      event.type === "result" &&
      "result" in event &&
      typeof event.result === "string"
    ) {
      return [
        { type: "text", text: event.result },
        { type: "result", result: event.result },
      ];
    }
    return [];
  },
});

// The ioDir a stage's prompt names, so a script can read and write there.
export const ioDirFromPrompt = (prompt: string): string => {
  const match = /Your ticket is (\S+)\/ticket\.md/.exec(prompt);
  if (!match?.[1]) throw new Error("The prompt names no ticket file");
  return match[1];
};
