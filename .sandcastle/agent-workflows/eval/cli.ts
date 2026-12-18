import * as path from "node:path";
import { parseArgs } from "node:util";
import { claudeAgent } from "../shared/common";
import { JUDGE_MODEL } from "./judge";
import { must } from "./proc";
import { runReviewSet } from "./review-run";
import { runImplementSet } from "./run";

// npm run eval -- run implement|review [--evals-dir <dir>] [--runs-dir <dir>]
//
// Runs one factory stage, as it is in this working copy, on every case in
// that eval set, with the real agent on CLAUDE_CODE_OAUTH_TOKEN (`claude
// setup-token` makes one) and the Sonnet judge. Nothing is written to GitHub.
const USAGE = "Usage: npm run eval -- run implement|review [--evals-dir <dir>] [--runs-dir <dir>]";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    "evals-dir": { type: "string" },
    "runs-dir": { type: "string" },
  },
});

const [command, set] = positionals;
if (command !== "run" || (set !== "implement" && set !== "review")) {
  console.error(USAGE);
  process.exit(2);
}

const repo = must("git", ["rev-parse", "--show-toplevel"], { cwd: process.cwd() }).trim();
const evalsDir = path.resolve(values["evals-dir"] ?? path.join(repo, "evals"));
const options = {
  sourceRepo: repo,
  evalsDir,
  runsDir: path.resolve(values["runs-dir"] ?? path.join(evalsDir, "runs")),
  agent: claudeAgent(),
  judge: claudeAgent(JUDGE_MODEL),
};
if (set === "implement") await runImplementSet(options);
else await runReviewSet(options);
