import * as path from "node:path";
import { parseArgs } from "node:util";
import { claudeAgent } from "../shared/common";
import { judgeAgent } from "./judge";
import { must } from "./proc";
import { runReviewSet } from "./review-run";
import { runImplementSet } from "./run";
import { UnknownCase, validateImplementSet } from "./validate";

// npm run eval -- run implement|review [--evals-dir <dir>] [--runs-dir <dir>]
//   Runs one factory stage, as it is in this working copy, on every case in
//   that eval set, with the real agent on CLAUDE_CODE_OAUTH_TOKEN (`claude
//   setup-token` makes one) and the Sonnet judge. Nothing is written to GitHub.
//
// npm run eval -- validate implement [--case <id>]... [--evals-dir <dir>]
//   Checks Implement cases before they enter the set: the hidden tests fail
//   at the base commit and pass, with the suite and ruff, with the reference
//   solution. No agent runs. Exits 1 if any case is invalid.
const USAGE = [
  "Usage: npm run eval -- run implement|review [--evals-dir <dir>] [--runs-dir <dir>]",
  "       npm run eval -- validate implement [--case <id>]... [--evals-dir <dir>]",
].join("\n");

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    "evals-dir": { type: "string" },
    "runs-dir": { type: "string" },
    case: { type: "string", multiple: true },
  },
});

const [command, set] = positionals;
const validating = command === "validate" && set === "implement";
const running = command === "run" && (set === "implement" || set === "review");
if (!validating && !running) {
  console.error(USAGE);
  process.exit(2);
}

const repo = must("git", ["rev-parse", "--show-toplevel"], { cwd: process.cwd() }).trim();
const evalsDir = path.resolve(values["evals-dir"] ?? path.join(repo, "evals"));

if (validating) {
  try {
    const checks = validateImplementSet({ sourceRepo: repo, evalsDir, only: values.case });
    const valid = checks.filter((c) => c.status === "valid").length;
    console.log(`${valid}/${checks.length} valid.`);
    process.exit(valid === checks.length ? 0 : 1);
  } catch (error) {
    if (!(error instanceof UnknownCase)) throw error;
    console.error(`${error.message}\n${USAGE}`);
    process.exit(2);
  }
} else {
  const options = {
    sourceRepo: repo,
    evalsDir,
    runsDir: path.resolve(values["runs-dir"] ?? path.join(evalsDir, "runs")),
    agent: claudeAgent(),
    judge: judgeAgent(),
  };
  if (set === "implement") await runImplementSet(options);
  else await runReviewSet(options);
}
