import * as path from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod/v4";
import { claudeAgent, STAGE_MODEL } from "../shared/common";
import { difficultySchema, provenanceSchema } from "./cases";
import { JUDGE_MODEL, judgeAgent } from "./judge";
import { must } from "./proc";
import { runReviewSet } from "./review-run";
import { runImplementSet } from "./run";
import { type CaseFilter, NoCasesMatch, UnknownCase } from "./controls";
import { validateImplementSet } from "./validate";

// npm run eval -- run implement|review [filters] [--evals-dir <dir>] [--runs-dir <dir>]
//   Runs one factory stage, as it is in this working copy (uncommitted edits
//   included), on the cases in that eval set, four at a time, with the real
//   agent on CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token` makes one) and the
//   Sonnet judge. Nothing is written to GitHub. Filters, each repeatable and
//   all combined: --case <id>, --provenance <p>, --kind <k>, --difficulty
//   <easy|medium|hard>, and --smoke for the cases flagged smoke.
//
// npm run eval -- validate implement [--case <id>]... [--evals-dir <dir>]
//   Checks Implement cases before they enter the set: the hidden tests fail
//   at the base commit and pass, with the suite and ruff, with the reference
//   solution. No agent runs. Exits 1 if any case is invalid.
const USAGE = [
  "Usage: npm run eval -- run implement|review [--case <id>]... [--provenance <p>]... [--kind <k>]... [--difficulty <d>]... [--smoke]",
  "                                            [--evals-dir <dir>] [--runs-dir <dir>]",
  "       npm run eval -- validate implement [--case <id>]... [--evals-dir <dir>]",
].join("\n");

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    "evals-dir": { type: "string" },
    "runs-dir": { type: "string" },
    case: { type: "string", multiple: true },
    provenance: { type: "string", multiple: true },
    kind: { type: "string", multiple: true },
    difficulty: { type: "string", multiple: true },
    smoke: { type: "boolean" },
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

// A case that doesn't exist, or filters that match nothing, is a usage error.
const usageErrors = async (f: () => Promise<void> | void) => {
  try {
    await f();
  } catch (error) {
    if (!(error instanceof UnknownCase || error instanceof NoCasesMatch)) throw error;
    console.error(`${error.message}\n${USAGE}`);
    process.exit(2);
  }
};

if (validating) {
  await usageErrors(() => {
    const checks = validateImplementSet({ sourceRepo: repo, evalsDir, only: values.case });
    const valid = checks.filter((c) => c.status === "valid").length;
    console.log(`${valid}/${checks.length} valid.`);
    process.exit(valid === checks.length ? 0 : 1);
  });
} else {
  const provenance = z.array(provenanceSchema).optional().safeParse(values.provenance);
  if (!provenance.success) {
    console.error(`--provenance is one of ${provenanceSchema.options.join(", ")}\n${USAGE}`);
    process.exit(2);
  }
  const difficulty = z.array(difficultySchema).optional().safeParse(values.difficulty);
  if (!difficulty.success) {
    console.error(`--difficulty is one of ${difficultySchema.options.join(", ")}\n${USAGE}`);
    process.exit(2);
  }
  const filter: CaseFilter = {
    cases: values.case,
    provenance: provenance.data,
    kind: values.kind,
    difficulty: difficulty.data,
    smoke: values.smoke,
  };
  const options = {
    sourceRepo: repo,
    evalsDir,
    runsDir: path.resolve(values["runs-dir"] ?? path.join(evalsDir, "runs")),
    agent: claudeAgent(STAGE_MODEL),
    judge: judgeAgent(),
    models: { stage: STAGE_MODEL, judge: JUDGE_MODEL },
    filter,
  };
  await usageErrors(async () => {
    if (set === "implement") await runImplementSet(options);
    else await runReviewSet(options);
  });
}
