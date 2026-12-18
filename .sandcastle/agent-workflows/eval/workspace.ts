import * as fs from "node:fs";
import * as path from "node:path";
import { must } from "./proc";

export type Workspace = {
  /** The case's folder in the run: the clone, its io folder and its logs. */
  readonly root: string;
  /** The throwaway repo the agent works in. */
  readonly clone: string;
  /** The stage's ioDir: the ticket goes in, the PR body comes out. */
  readonly ioDir: string;
  /** Environment for the agent and for grading: the Resy guard. */
  readonly env: Record<string, string>;
  /** Every blocked Resy lookup is appended here, one host per line. */
  readonly resyLog: string;
  /** The clone's one commit: what the agent started from. */
  readonly baseSha: string;
};

const RESY_GUARD = path.join(import.meta.dirname, "resy-guard");

// A clone of `sourceRepo` at `baseCommit` that cannot give the answer away:
// the tree only, committed once, so there is no later history to read, and
// with the evals folder removed, so the hidden tests and reference solutions
// are not there either. The repo's pre-commit hook stays on, as in the real
// factory.
export const createWorkspace = ({
  sourceRepo,
  baseCommit,
  root,
}: {
  readonly sourceRepo: string;
  readonly baseCommit: string;
  readonly root: string;
}): Workspace => {
  const clone = path.join(root, "repo");
  const ioDir = path.join(root, "io");
  fs.mkdirSync(clone, { recursive: true });
  fs.mkdirSync(ioDir, { recursive: true });

  must(
    "bash",
    ["-c", 'set -o pipefail; git -C "$1" archive --format=tar "$2" | tar -x -C "$3"', "_", sourceRepo, baseCommit, clone],
    { cwd: root }
  );
  fs.rmSync(path.join(clone, "evals"), { recursive: true, force: true });

  const git = (...args: string[]) => must("git", args, { cwd: clone });
  git("init", "--quiet", "--initial-branch=main");
  git("config", "user.name", "eval");
  git("config", "user.email", "eval@localhost");
  if (fs.existsSync(path.join(clone, ".githooks"))) {
    git("config", "core.hooksPath", ".githooks");
  }
  git("add", "--all");
  git("commit", "--quiet", "--no-verify", "-m", `Base: ${baseCommit}`);

  const resyLog = path.join(root, "resy-violations.log");
  return {
    baseSha: git("rev-parse", "HEAD").trim(),
    root,
    clone,
    ioDir,
    resyLog,
    env: {
      // Sandcastle sets up git "inside the sandbox" with `git config --global`
      // (safe.directory, and the clone's user.name/email). With noSandbox that
      // would be the host's own ~/.gitconfig: give the case a global config
      // of its own instead.
      GIT_CONFIG_GLOBAL: path.join(root, "gitconfig"),
      // In front of any PYTHONPATH already set, not instead of it.
      PYTHONPATH: [RESY_GUARD, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
      EVAL_RESY_LOG: resyLog,
    },
  };
};
