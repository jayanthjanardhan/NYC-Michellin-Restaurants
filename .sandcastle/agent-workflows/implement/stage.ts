import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import type { StageOptions } from "../shared/common";

// The implementer, callable. It reads {{IO_DIR}}/ticket.md, edits and commits
// in `cwd` through the repo's pre-commit hook, and writes
// {{IO_DIR}}/pr-body.md. It does not push or open the PR, and it holds no
// GitHub token to do either: whoever calls it does that afterwards.
export const implementStage = ({
  agent,
  ioDir,
  cwd,
  logging = { type: "stdout" },
  env,
}: StageOptions): Promise<sandcastle.RunResult> =>
  sandcastle.run({
    name: "implement",
    agent,
    sandbox: noSandbox({ env }),
    cwd,
    logging,
    promptFile: path.join(import.meta.dirname, "prompt.md"),
    promptArgs: { IO_DIR: ioDir },
  });
