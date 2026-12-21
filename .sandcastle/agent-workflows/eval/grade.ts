import * as fs from "node:fs";
import * as path from "node:path";
import { hiddenFiles, hiddenTestFiles } from "./cases";
import { proc } from "./proc";

export type Check = {
  readonly passed: boolean;
  /** The command's output, cut to its last part: enough to see why. */
  readonly output: string;
};

export type ImplementGrade = {
  /** Strict pass for this ticket: hidden tests, the whole suite and ruff. */
  readonly pass: boolean;
  readonly hiddenTestFiles: string[];
  readonly hiddenTests: Check;
  readonly suite: Check;
  readonly lint: Check;
};

const OUTPUT_TAIL = 20_000;

type GradeInputs = {
  readonly clone: string;
  readonly hiddenDir: string;
  readonly env: Record<string, string>;
};

const PYTEST = ["run", "--quiet", "pytest", "-q", "-p", "no:cacheprovider"];

const check = (clone: string, env: Record<string, string>, command: string, args: string[]): Check => {
  const { code, output } = proc(command, args, { cwd: clone, env });
  return { passed: code === 0, output: output.slice(-OUTPUT_TAIL) };
};

// The hidden bundle goes in at its relative paths, replacing any file of the
// same name: the case's test harness wins over whatever the agent wrote there.
// Then only the hidden tests run. Any non-zero pytest exit is a failure,
// including a test that can't import the code it tests yet.
export const runHiddenTests = ({ clone, hiddenDir, env }: GradeInputs): { files: string[]; result: Check } => {
  for (const [from, to] of hiddenFiles(hiddenDir)) {
    const dest = path.join(clone, to);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(from, dest);
  }
  const files = hiddenTestFiles(hiddenDir);
  return { files, result: check(clone, env, "uv", [...PYTEST, ...files]) };
};

// ruff, when the project at the clone's commit uses it. Cases from before the
// project adopted ruff aren't held to it: their code never was.
export const lintCheck = (clone: string, env: Record<string, string>): Check => {
  const pyproject = path.join(clone, "pyproject.toml");
  const usesRuff = fs.existsSync(pyproject) && /\bruff\b/.test(fs.readFileSync(pyproject, "utf8"));
  if (!usesRuff) return { passed: true, output: "ruff isn't set up at this commit: not checked." };
  return check(clone, env, "uv", ["run", "--quiet", "ruff", "check", "."]);
};

// Grades the clone as the agent left it: the hidden tests, then the whole
// suite and ruff.
export const gradeImplement = (inputs: GradeInputs): ImplementGrade => {
  const { clone, env } = inputs;
  const { files: tests, result: hiddenTests } = runHiddenTests(inputs);
  const suite = check(clone, env, "uv", PYTEST);
  const lint = lintCheck(clone, env);
  return {
    pass: hiddenTests.passed && suite.passed && lint.passed,
    hiddenTestFiles: tests,
    hiddenTests,
    suite,
    lint,
  };
};
