import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { errorMessage } from "./case-run";
import { caseDirs, type ImplementCase, InvalidCase, loadImplementCase } from "./cases";
import { gradeImplement, runHiddenTests } from "./grade";
import { proc } from "./proc";
import { createWorkspace } from "./workspace";

export type CaseCheck = {
  readonly caseId: string;
  /**
   * valid: the case may enter the set. invalid: the case is wrong, and the
   * reasons say how. error: the check itself couldn't run (git, uv, disk),
   * which says nothing about the case.
   */
  readonly status: "valid" | "invalid" | "error";
  readonly reasons: string[];
};

/** Thrown for a failure of the check, not of the case. */
class CheckFailed extends Error {}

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
    const workspace = (name: string) => {
      try {
        return createWorkspace({ sourceRepo, baseCommit: evalCase.baseCommit, root: path.join(workDir, name) });
      } catch (error) {
        throw new CheckFailed(`Couldn't build a clone at ${evalCase.baseCommit}: ${errorMessage(error)}`);
      }
    };

    const before = workspace("base");
    const atBase = runHiddenTests({ clone: before.clone, hiddenDir: evalCase.hiddenDir, env: before.env });
    if (atBase.result.passed) {
      reasons.push("The hidden tests already pass at the base commit, so they test nothing.");
    }

    const after = workspace("reference");
    const applied = proc("git", ["apply", evalCase.referencePatch], { cwd: after.clone });
    if (applied.code !== 0) {
      reasons.push(`reference.patch does not apply at the base commit: ${applied.output.trim()}`);
    } else {
      const fixed = gradeImplement({ clone: after.clone, hiddenDir: evalCase.hiddenDir, env: after.env });
      if (!fixed.hiddenTests.passed) reasons.push(`The hidden tests fail even with reference.patch:\n${fixed.hiddenTests.output}`);
      if (!fixed.suite.passed) reasons.push(`The whole suite fails with reference.patch:\n${fixed.suite.output}`);
      if (!fixed.lint.passed) reasons.push(`ruff fails with reference.patch:\n${fixed.lint.output}`);
    }
  } catch (error) {
    return { caseId: evalCase.id, status: "error", reasons: [errorMessage(error)] };
  }
  return { caseId: evalCase.id, status: reasons.length === 0 ? "valid" : "invalid", reasons };
};

/**
 * Checks every Implement case, or only those named in `only`, one folder at a
 * time: a malformed case is reported and the next one is checked. Prints a
 * line per case.
 */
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
  const dirs = caseDirs(evalsDir, "implement").filter((dir) => !only || only.includes(path.basename(dir)));
  const missing = (only ?? []).filter((id) => !dirs.some((dir) => path.basename(dir) === id));
  if (missing.length > 0) throw new UnknownCase(missing);

  return dirs.map((dir) => {
    const check = checkFolder(dir, sourceRepo);
    const label = { valid: "VALID  ", invalid: "INVALID", error: "ERROR  " }[check.status];
    log([`${label} ${check.caseId}`, ...check.reasons.map((r) => indent(r))].join("\n"));
    return check;
  });
};

const checkFolder = (dir: string, sourceRepo: string): CaseCheck => {
  let evalCase: ImplementCase;
  try {
    evalCase = loadImplementCase(dir);
  } catch (error) {
    if (!(error instanceof InvalidCase)) throw error;
    return { caseId: path.basename(dir), status: "invalid", reasons: [error.message] };
  }
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `eval-validate-${evalCase.id}-`));
  try {
    return validateImplementCase(evalCase, { sourceRepo, workDir });
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
};

/** `--case` named a case the set doesn't have: a usage error. */
export class UnknownCase extends Error {
  constructor(readonly ids: readonly string[]) {
    super(`No Implement case named ${ids.join(", ")}`);
  }
}

const indent = (text: string) =>
  text
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
