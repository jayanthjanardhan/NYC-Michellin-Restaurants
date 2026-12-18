import * as path from "node:path";
import { parseArgs } from "node:util";
import { claudeAgent } from "../shared/common";
import { JUDGE_MODEL } from "./judge";
import { must } from "./proc";
import { runImplementSet } from "./run";

// npm run eval -- run implement [--evals-dir <dir>] [--runs-dir <dir>]
//
// Runs the factory's Implement stage, as it is in this working copy, on every
// case in the eval set, with the real agent on CLAUDE_CODE_OAUTH_TOKEN
// (`claude setup-token` makes one). Nothing is written to GitHub.
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    "evals-dir": { type: "string" },
    "runs-dir": { type: "string" },
  },
});

const [command, set] = positionals;
if (command !== "run" || set !== "implement") {
  console.error("Usage: npm run eval -- run implement [--evals-dir <dir>] [--runs-dir <dir>]");
  process.exit(2);
}

const repo = must("git", ["rev-parse", "--show-toplevel"], { cwd: process.cwd() }).trim();
const evalsDir = path.resolve(values["evals-dir"] ?? path.join(repo, "evals"));
await runImplementSet({
  sourceRepo: repo,
  evalsDir,
  runsDir: path.resolve(values["runs-dir"] ?? path.join(evalsDir, "runs")),
  agent: claudeAgent(),
  judge: claudeAgent(JUDGE_MODEL),
});
