import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import { z } from "zod/v4";
import { claudeAgent } from "../shared/common";
import { extractionPrompt } from "../shared/extraction-prompt";
import { runWithExtraction } from "../shared/run-with-extraction";
import { must } from "./proc";

/** The judge's model. Cheaper than the stages', and not the one being judged. */
export const JUDGE_MODEL = "claude-sonnet-5-5";

/** The real judge: Claude Code on the judge's model, on the subscription token. */
export const judgeAgent = (): sandcastle.AgentProvider => claudeAgent(JUDGE_MODEL);

const verdictSchema = z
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

export type JudgeInputs = {
  readonly agent: sandcastle.AgentProvider;
  /** The judge's own folder: its inputs go here, and it runs here, so its
   *  sessions are kept apart from the stage's. */
  readonly judgeDir: string;
  /** The clone as the agent left it, for the judge to read. */
  readonly clone: string;
  readonly ticketFile: string;
  readonly diff: string;
  /** The PR description the stage wrote, if it wrote one. */
  readonly prBodyFile?: string;
  readonly checklist: readonly string[];
  readonly env: Record<string, string>;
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
}: JudgeInputs): Promise<ChecklistResult[]> {
  fs.mkdirSync(judgeDir, { recursive: true });
  fs.copyFileSync(ticketFile, path.join(judgeDir, "ticket.md"));
  fs.writeFileSync(path.join(judgeDir, "diff.patch"), diff);
  const prBody = prBodyFile && fs.existsSync(prBodyFile) ? fs.readFileSync(prBodyFile, "utf8") : "(none)";
  fs.writeFileSync(path.join(judgeDir, "pr-body.md"), prBody);
  // Sandcastle runs agents in a git repo: the judge's folder is one, holding
  // only its inputs.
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
    promptFile: path.join(import.meta.dirname, "judge-implement.md"),
    promptArgs: {
      JUDGE_DIR: judgeDir,
      CLONE: clone,
      CHECKLIST: checklist.map((item, i) => `${i + 1}. ${item}`).join("\n"),
    },
    output: sandcastle.Output.object({ tag: "verdict", schema: verdictSchema }),
    extractionPrompt: extractionPrompt("verdict", verdictSchema),
  });

  const answered = new Map(run.output.items.map((a) => [a.n, a]));
  if (answered.size !== run.output.items.length || answered.size !== checklist.length) {
    throw new Error(
      `The judge answered items ${run.output.items.map((a) => a.n).join(", ")}; the checklist has ${checklist.length}.`
    );
  }
  return checklist.map((item, i) => {
    const answer = answered.get(i + 1);
    if (!answer) throw new Error(`The judge gave no answer for checklist item ${i + 1}.`);
    return { item, met: answer.met, reason: answer.reason };
  });
}
