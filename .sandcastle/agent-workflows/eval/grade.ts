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

// Grades the clone as the agent left it. The hidden bundle goes in first, at
// its relative paths, replacing any file of the same name: the case's test
// harness wins over whatever the agent wrote there.
export const gradeImplement = ({
  clone,
  hiddenDir,
  env,
}: {
  readonly clone: string;
  readonly hiddenDir: string;
  readonly env: Record<string, string>;
}): ImplementGrade => {
  for (const [from, to] of hiddenFiles(hiddenDir)) {
    const dest = path.join(clone, to);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(from, dest);
  }

  const check = (command: string, args: string[]): Check => {
    const { code, output } = proc(command, args, { cwd: clone, env });
    return { passed: code === 0, output: output.slice(-OUTPUT_TAIL) };
  };
  const pytestArgs = ["run", "--quiet", "pytest", "-q", "-p", "no:cacheprovider"];

  const tests = hiddenTestFiles(hiddenDir);
  const hiddenTests = check("uv", [...pytestArgs, ...tests]);
  const suite = check("uv", pytestArgs);
  const lint = check("uv", ["run", "--quiet", "ruff", "check", "."]);
  return {
    pass: hiddenTests.passed && suite.passed && lint.passed,
    hiddenTestFiles: tests,
    hiddenTests,
    suite,
    lint,
  };
};
