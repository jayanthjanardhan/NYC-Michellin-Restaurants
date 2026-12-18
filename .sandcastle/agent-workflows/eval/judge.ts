import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import { z } from "zod/v4";
import { claudeAgent } from "../shared/common";
import { extractionPrompt } from "../shared/extraction-prompt";
import { runWithExtraction } from "../shared/run-with-extraction";
import type { Defect } from "./cases";
import { must } from "./proc";

/** The judge's model. Cheaper than the stages', and not the one being judged. */
export const JUDGE_MODEL = "claude-sonnet-5-5";

/** The real judge: Claude Code on the judge's model, on the subscription token. */
export const judgeAgent = (): sandcastle.AgentProvider => claudeAgent(JUDGE_MODEL);

// One judge run: its inputs are written into its own folder (a one-commit
// repo, as Sandcastle runs agents in a git repo), and it runs there, so its
// session files are kept apart from the stage's.
async function runJudge<T>({
  agent,
  judgeDir,
  inputs,
  promptFile,
  promptArgs,
  tag,
  schema,
  env,
}: {
  readonly agent: sandcastle.AgentProvider;
  readonly judgeDir: string;
  /** File name → content, written into the judge's folder. */
  readonly inputs: Readonly<Record<string, string>>;
  readonly promptFile: string;
  readonly promptArgs: Readonly<Record<string, string>>;
  readonly tag: string;
  readonly schema: z.ZodType<T>;
  readonly env: Record<string, string>;
}): Promise<T> {
  fs.mkdirSync(judgeDir, { recursive: true });
  for (const [name, content] of Object.entries(inputs)) {
    fs.writeFileSync(path.join(judgeDir, name), content);
  }
  for (const args of [
    ["init", "--quiet", "--initial-branch=main"],
    ["add", "--all"],
    ["-c", "user.name=eval", "-c", "user.email=eval@localhost", "commit", "--quiet", "--no-verify", "-m", "Judge inputs"],
  ]) {
    must("git", args, { cwd: judgeDir });
  }
  const run = await runWithExtraction({
    name: "judge",
    agent,
    sandbox: noSandbox({ env }),
    cwd: judgeDir,
    logging: { type: "file", path: path.join(judgeDir, "judge.log") },
    promptFile,
    promptArgs: { JUDGE_DIR: judgeDir, ...promptArgs },
    output: sandcastle.Output.object({ tag, schema }),
    extractionPrompt: extractionPrompt(tag, schema),
  });
  return run.output;
}

const numbered = (items: readonly string[]) => items.map((item, i) => `${i + 1}. ${item}`).join("\n");

/** Each answer by its number, 1..count, exactly once each, or a throw. */
const byNumber = <A extends { readonly n: number }>(answers: readonly A[], count: number, what: string): A[] => {
  const seen = new Map(answers.map((a) => [a.n, a]));
  if (seen.size !== answers.length || seen.size !== count) {
    throw new Error(`The judge answered ${what} ${answers.map((a) => a.n).join(", ")}; the case has ${count}.`);
  }
  return Array.from({ length: count }, (_, i) => {
    const answer = seen.get(i + 1);
    if (!answer) throw new Error(`The judge gave no answer for ${what} ${i + 1}.`);
    return answer;
  });
};

// ---- Implement: the spec checklist

const checklistSchema = z
  .strictObject({
    items: z
      .array(
        z.strictObject({
          n: z.number().int().positive().describe("The checklist item's number."),
          met: z.boolean().describe("true only if the change clearly does what the item says."),
          reason: z.string().min(1).describe("One or two sentences, pointing at the file or line that decided it."),
        })
      )
      .describe("One entry per checklist item, in order."),
  })
  .describe("The judge's answer for each checklist item.");

export type ChecklistResult = {
  readonly item: string;
  readonly met: boolean;
  readonly reason: string;
};

// Asks the judge, item by item, whether the agent's change meets the case's
// spec checklist. Throws if the answer doesn't cover every item exactly once.
export async function judgeImplement({
  agent,
  judgeDir,
  clone,
  ticketFile,
  diff,
  prBodyFile,
  checklist,
  env,
}: {
  readonly agent: sandcastle.AgentProvider;
  readonly judgeDir: string;
  /** The clone as the agent left it, for the judge to read. */
  readonly clone: string;
  readonly ticketFile: string;
  readonly diff: string;
  /** The PR description the stage wrote, if it wrote one. */
  readonly prBodyFile?: string;
  readonly checklist: readonly string[];
  readonly env: Record<string, string>;
}): Promise<ChecklistResult[]> {
  const prBody = prBodyFile && fs.existsSync(prBodyFile) ? fs.readFileSync(prBodyFile, "utf8") : "(none)";
  const answer = await runJudge({
    agent,
    judgeDir,
    inputs: { "ticket.md": fs.readFileSync(ticketFile, "utf8"), "diff.patch": diff, "pr-body.md": prBody },
    promptFile: path.join(import.meta.dirname, "judge-implement.md"),
    promptArgs: { CLONE: clone, CHECKLIST: numbered(checklist) },
    tag: "verdict",
    schema: checklistSchema,
    env,
  });
  return byNumber(answer.items, checklist.length, "checklist items").map((a, i) => {
    const item = checklist[i];
    if (item === undefined) throw new Error(`No checklist item ${i + 1}`);
    return { item, met: a.met, reason: a.reason };
  });
}

// ---- Review: defects found, and flags on clean cases

/** A comment the review left: on a file and line, with its text. */
export type LeftComment = { readonly path: string; readonly line: number; readonly body: string };

/** How near a comment must land to a defect to count as pointing at it. */
export const NEAR_LINES = 5;

const reviewJudgeSchema = z
  .strictObject({
    defects: z
      .array(
        z.strictObject({
          n: z.number().int().positive().describe("The defect's number."),
          found: z.boolean().describe("true if a nearby comment or the verdict names this defect."),
          comment: z
            .number()
            .int()
            .positive()
            .nullable()
            .describe("The number of the comment that names it, or null if only the verdict does (or nothing does)."),
          reason: z.string().min(1).describe("One or two sentences."),
        })
      )
      .describe("One entry per known defect, in order. Empty when there are none."),
    flags: z
      .array(
        z.strictObject({
          finding: z.string().min(1).describe("The review's finding, in a few words."),
          valid: z.boolean().describe("true if it is a real problem in the change."),
          reason: z.string().min(1).describe("One or two sentences."),
        })
      )
      .describe("Only when there are no known defects: every finding the review made, fixed or left."),
  })
  .describe("The judge's reading of the review.");

export type DefectResult = Defect & {
  readonly found: boolean;
  /** The comment that names it, when one does. */
  readonly matchedComment?: LeftComment;
  readonly reason: string;
};

export type FlagResult = { readonly finding: string; readonly valid: boolean; readonly reason: string };

// Asks the judge which known defects the review found (a comment near it, or
// the verdict naming it, fixed or left) and, on a clean case, whether each
// of the review's findings is a real problem.
export async function judgeReview({
  agent,
  judgeDir,
  clone,
  prPatch,
  verdict,
  fixes,
  comments,
  defects,
  env,
}: {
  readonly agent: sandcastle.AgentProvider;
  readonly judgeDir: string;
  readonly clone: string;
  readonly prPatch: string;
  /** The verdict the review wrote, or "(none)". */
  readonly verdict: string;
  /** The review's own commits, as a diff: what it fixed. */
  readonly fixes: string;
  readonly comments: readonly LeftComment[];
  readonly defects: readonly Defect[];
  readonly env: Record<string, string>;
}): Promise<{ defects: DefectResult[]; flags: FlagResult[] }> {
  const near = (d: Defect) =>
    comments
      .map((c, i) => ({ c, n: i + 1 }))
      .filter(({ c }) => c.path === d.file && Math.abs(c.line - d.line) <= NEAR_LINES);
  const defectList = defects.map((d) => {
    const candidates = near(d).map(({ n }) => n);
    return `${d.file}:${d.line} (${d.category}, ${d.severity}): ${d.description} — comments near it: ${candidates.length ? candidates.join(", ") : "none"}`;
  });
  const commentList = comments.map((c) => `${c.path}:${c.line}: ${c.body.replaceAll("\n", " ")}`);

  const answer = await runJudge({
    agent,
    judgeDir,
    inputs: { "pr.patch": fs.readFileSync(prPatch, "utf8"), "review-verdict.md": verdict, "fixes.patch": fixes },
    promptFile: path.join(import.meta.dirname, "judge-review.md"),
    promptArgs: {
      CLONE: clone,
      DEFECTS: defects.length ? numbered(defectList) : "(none: this is a clean pull request)",
      COMMENTS: comments.length ? numbered(commentList) : "(none)",
      NEAR_LINES: String(NEAR_LINES),
    },
    tag: "reading",
    schema: reviewJudgeSchema,
    env,
  });

  const results = byNumber(answer.defects, defects.length, "defects").map((a, i): DefectResult => {
    const defect = defects[i];
    if (!defect) throw new Error(`No defect ${i + 1}`);
    if (a.comment === null) return { ...defect, found: a.found, reason: a.reason };
    if (!near(defect).some(({ n }) => n === a.comment)) {
      throw new Error(`The judge matched defect ${i + 1} to comment ${a.comment}, which is not within ${NEAR_LINES} lines of it.`);
    }
    return { ...defect, found: a.found, matchedComment: comments[a.comment - 1], reason: a.reason };
  });
  if (defects.length > 0 && answer.flags.length > 0) {
    throw new Error("The judge rated flags on a case with known defects; flags are for clean cases only.");
  }
  return { defects: results, flags: answer.flags };
}
