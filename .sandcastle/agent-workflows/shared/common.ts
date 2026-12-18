import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";

export const outputDir = (): string => process.env.OUTPUT_DIR ?? "/tmp";

export const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
  return value;
};

export const writeJson = (filename: string, value: unknown): void => {
  fs.mkdirSync(outputDir(), { recursive: true });
  fs.writeFileSync(
    path.join(outputDir(), filename),
    JSON.stringify(value, null, 2)
  );
};

// The model every factory stage runs on. The eval judge passes its own.
export const STAGE_MODEL = "claude-opus-5-5";

// The one agent every factory workflow runs. It authenticates with a Claude
// subscription. To bill the API instead, pass ANTHROPIC_API_KEY here and in
// the workflow's env in place of CLAUDE_CODE_OAUTH_TOKEN.
//
// Sandcastle runs every agent with its permission checks skipped, so it can
// use any tool. Claude Code also accepts `permissionMode: "auto"` here for
// AI-mediated approvals instead (Claude only; other agents don't offer it).
export const claudeAgent = (model: string = STAGE_MODEL) =>
  sandcastle.claudeCode(model, {
    env: {
      CLAUDE_CODE_OAUTH_TOKEN: required("CLAUDE_CODE_OAUTH_TOKEN"),
    },
  });

// What every stage function takes. The workflows pass the real agent and
// /tmp; the eval harness passes its own agent and a folder per case.
export type StageOptions = {
  /** Who does the work: the real Claude agent, or a test's scripted fake. */
  readonly agent: sandcastle.AgentProvider;
  /** Where the stage reads its inputs and writes its outputs (prompt `{{IO_DIR}}`). */
  readonly ioDir: string;
  /** The repo checkout the agent works in. Defaults to the current directory. */
  readonly cwd?: string;
  /** Defaults to stdout, which is what the workflows' logs show. */
  readonly logging?: sandcastle.LoggingOption;
  /** Extra environment for the agent and every command it runs. */
  readonly env?: Record<string, string>;
};
