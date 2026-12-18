import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { errorMessage } from "./case-run";
import { type ImplementCase, loadImplementCases } from "./cases";
import { gradeImplement } from "./grade";
import { proc } from "./proc";
import { createWorkspace } from "./workspace";

export type CaseCheck = {
  readonly caseId: string;
  readonly valid: boolean;
  /** Why the case is not valid. Empty when it is. */
  readonly reasons: string[];
};

// Checks an Implement case before it enters the set. In throwaway clones of
// its base commit:
// - without a fix, the hidden tests must fail: otherwise they test nothing;
// - with reference.patch applied, the hidden tests, the whole suite and ruff
//   must pass: otherwise no agent can pass the case.
export const validateImplementCase = (
  evalCase: ImplementCase,
  { sourceRepo, workDir }: { readonly sourceRepo: string; readonly workDir: string }
): CaseCheck => {
  const reasons: string[] = [];
  try {
    const before = createWorkspace({ sourceRepo, baseCommit: evalCase.baseCommit, root: path.join(workDir, "base") });
    const atBase = gradeImplement({ clone: before.clone, hiddenDir: evalCase.hiddenDir, env: before.env });
    if (atBase.hiddenTests.passed) {
      reasons.push("The hidden tests already pass at the base commit, so they test nothing.");
    }

    const after = createWorkspace({ sourceRepo, baseCommit: evalCase.baseCommit, root: path.join(workDir, "reference") });
    const applied = proc("git", ["apply", evalCase.referencePatch], { cwd: after.clone });
    if (applied.code !== 0) {
      reasons.push(`reference.patch does not apply at the base commit: ${applied.output.trim()}`);
    } else {
      const fixed = gradeImplement({ clone: after.clone, hiddenDir: evalCase.hiddenDir, env: after.env });
      if (!fixed.hiddenTests.passed) {
        reasons.push(`The hidden tests fail even with reference.patch:\n${lastLines(fixed.hiddenTests.output)}`);
      }
      if (!fixed.suite.passed) {
        reasons.push(`The whole suite fails with reference.patch:\n${lastLines(fixed.suite.output)}`);
      }
      if (!fixed.lint.passed) {
        reasons.push(`ruff fails with reference.patch:\n${lastLines(fixed.lint.output)}`);
      }
    }
  } catch (error) {
    reasons.push(`The check itself failed: ${errorMessage(error)}`);
  }
  return { caseId: evalCase.id, valid: reasons.length === 0, reasons };
};

const lastLines = (output: string, n = 15) => output.trim().split("\n").slice(-n).join("\n");

/** Checks every Implement case, or only `only`; prints a line per case. */
export const validateImplementSet = ({
  sourceRepo,
  evalsDir,
  only,
  log = console.log,
}: {
  readonly sourceRepo: string;
  readonly evalsDir: string;
  readonly only?: readonly string[];
  readonly log?: (line: string) => void;
}): CaseCheck[] => {
  const cases = loadImplementCases(evalsDir).filter((c) => !only || only.includes(c.id));
  const missing = (only ?? []).filter((id) => !cases.some((c) => c.id === id));
  if (missing.length > 0) throw new Error(`No Implement case named ${missing.join(", ")}`);

  return cases.map((evalCase) => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `eval-validate-${evalCase.id}-`));
    try {
      const check = validateImplementCase(evalCase, { sourceRepo, workDir });
      log(check.valid ? `VALID   ${check.caseId}` : `INVALID ${check.caseId}\n${indent(check.reasons.join("\n"))}`);
      return check;
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
};

const indent = (text: string) =>
  text
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
