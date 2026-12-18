import * as fs from "node:fs";
import * as path from "node:path";
import { touchedPaths } from "./cases";
import { must, proc } from "./proc";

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

/**
 * What the stage prompts tell the agent to read, beyond the app: the skills
 * and the coding standards. They are part of the factory being measured, so
 * every clone gets them as they are in the working copy, whatever its base
 * commit (most history cases predate them).
 */
export const FACTORY_CONTEXT = [".claude/skills", "codingstandards.md"];

// A clone of `sourceRepo` at `baseCommit` that cannot give the answer away:
// the tree only, committed once, so there is no later history to read, and
// with the evals folder removed, so the hidden tests and reference solutions
// are not there either. The factory's context is laid over it before that
// commit. The repo's pre-commit hook stays on, as in the real factory.
export const createWorkspace = ({
  sourceRepo,
  baseCommit,
  root,
  keepFromBase = [],
}: {
  readonly sourceRepo: string;
  readonly baseCommit: string;
  readonly root: string;
  /** Paths that stay as they are at the base commit even inside the factory's
   *  context: the files a Review case's PR changes, so its patch applies. */
  readonly keepFromBase?: readonly string[];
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
  for (const rel of FACTORY_CONTEXT) {
    const from = path.join(sourceRepo, rel);
    if (!fs.existsSync(from)) throw new Error(`The factory's ${rel} is missing from ${sourceRepo}`);
    fs.rmSync(path.join(clone, rel), { recursive: true, force: true });
    fs.cpSync(from, path.join(clone, rel), { recursive: true });
  }
  for (const kept of keepFromBase.filter((p) => FACTORY_CONTEXT.some((c) => p === c || p.startsWith(`${c}/`)))) {
    const dest = path.join(clone, kept);
    fs.rmSync(dest, { force: true });
    const atBase = proc("git", ["-C", sourceRepo, "show", `${baseCommit}:${kept}`], { cwd: root });
    if (atBase.code === 0) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, atBase.output);
    }
  }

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

export type ReviewWorkspace = Workspace & {
  /** The base branch, as `origin/<baseRef>` in the clone. */
  readonly baseRef: string;
  /** The PR's branch, checked out, with the PR's diff as one commit. */
  readonly branch: string;
  /** That commit: the PR as the reviewer finds it. */
  readonly prSha: string;
};

// A workspace for reviewing a PR offline. A local bare repo stands in for
// GitHub as `origin`, holding the base branch, so the review's diff against
// `origin/<baseRef>` works with no network. The PR's diff is applied on its
// own branch and committed once.
export const createReviewWorkspace = ({
  sourceRepo,
  baseCommit,
  root,
  prPatch,
}: {
  readonly sourceRepo: string;
  readonly baseCommit: string;
  readonly root: string;
  readonly prPatch: string;
}): ReviewWorkspace => {
  const ws = createWorkspace({
    sourceRepo,
    baseCommit,
    root,
    keepFromBase: touchedPaths(fs.readFileSync(prPatch, "utf8")),
  });
  const baseRef = "main";
  const branch = "pr";
  const origin = path.join(root, "origin.git");
  const git = (...args: string[]) => must("git", args, { cwd: ws.clone });
  must("git", ["init", "--quiet", "--bare", origin], { cwd: root });
  git("remote", "add", "origin", origin);
  git("push", "--quiet", "origin", baseRef);
  git("fetch", "--quiet", "origin");
  git("switch", "--quiet", "-c", branch);
  git("apply", "--index", prPatch);
  git("commit", "--quiet", "--no-verify", "-m", "The pull request under review");
  return { ...ws, baseRef, branch, prSha: git("rev-parse", "HEAD").trim() };
};
