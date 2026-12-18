import { execFileSync } from "node:child_process";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import type { z } from "zod/v4";
import type { StageOptions } from "../shared/common";
import { extractionPrompt } from "../shared/extraction-prompt";
import {
  runWithExtraction,
  type RunWithExtractionResult,
} from "../shared/run-with-extraction";
import { diffLines } from "./diff-lines";
import { reviewSchema } from "./review-schema";

export type ReviewComment = z.infer<typeof reviewSchema>["comments"][number];

export type ReviewStageOptions = StageOptions & {
  readonly prNumber: string;
  /** The PR's branch, checked out in `cwd`. The agent commits its fixes here. */
  readonly branch: string;
  /** The PR's base branch. The diff is taken against `origin/<baseRef>`. */
  readonly baseRef: string;
};

// Unlike implementStage, which returns Sandcastle's RunResult as it is, review
// returns that result under `run` next to two things only it produces: the
// comments it left and the commit they land on. Sessions and token usage are
// in `run` here, and in the returned result itself for implementStage.
export type ReviewStageResult = {
  /** Both passes: the review itself, and `extraction` for the comments. */
  readonly run: RunWithExtractionResult<z.infer<typeof reviewSchema>>;
  /** The findings left unfixed, kept only where they land on a diff line. */
  readonly comments: ReviewComment[];
  /** The branch head after the agent's fixes: the commit the comments are on. */
  readonly headSha: string;
};

// The reviewer, callable. It reads {{IO_DIR}}/review-spec.md, fixes and
// commits on `branch` in `cwd`, writes {{IO_DIR}}/review-verdict.md (and any
// screenshots under {{IO_DIR}}/evidence/), and hands back the findings it
// left. Whoever calls it pushes the commits and posts the verdict and comments.
export async function reviewStage({
  agent,
  ioDir,
  cwd,
  logging = { type: "stdout" },
  env,
  prNumber,
  branch,
  baseRef,
}: ReviewStageOptions): Promise<ReviewStageResult> {
  const run = await runWithExtraction({
    name: "review",
    agent,
    sandbox: noSandbox({ env }),
    cwd,
    logging,
    promptFile: path.join(import.meta.dirname, "prompt.md"),
    promptArgs: {
      PR_NUMBER: prNumber,
      BRANCH: branch,
      BASE_REF: baseRef,
      IO_DIR: ioDir,
    },
    output: sandcastle.Output.object({ tag: "comments", schema: reviewSchema }),
    extractionPrompt: extractionPrompt("comments", reviewSchema),
  });

  const git = (...args: string[]): string =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });

  // The diff after the agent's commits: the comments land on that.
  const hunks = diffLines(git("diff", `origin/${baseRef}...HEAD`));
  const comments = run.output.comments.filter(({ path: file, line }) => {
    if (hunks.get(file)?.has(line)) return true;
    console.error(`Dropping the comment on ${file}:${line}: not in the diff.`);
    return false;
  });

  return { run, comments, headSha: git("rev-parse", "HEAD").trim() };
}
