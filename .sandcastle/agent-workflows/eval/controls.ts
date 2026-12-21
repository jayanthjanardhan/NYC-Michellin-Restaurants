import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Difficulty, Provenance } from "./cases";
import { must } from "./proc";

// What makes a run practical to start and trustworthy to read: which cases
// run, how many at once, which failures are the harness's rather than the
// agent's, and which factory the numbers belong to.

/** Cases run this many at a time. */
export const CONCURRENCY = 4;

/** Every filter given must match; within one, any value may. */
export type CaseFilter = {
  readonly cases?: readonly string[];
  readonly provenance?: readonly Provenance[];
  readonly kind?: readonly string[];
  readonly difficulty?: readonly Difficulty[];
  /** Only the cases flagged `smoke` in their case.json. */
  readonly smoke?: boolean;
};

type Filterable = {
  readonly id: string;
  readonly provenance: string;
  readonly kind: string;
  readonly difficulty?: Difficulty;
  readonly smoke: boolean;
};

/** `--case` named a case the set doesn't have: a usage error. */
export class UnknownCase extends Error {
  constructor(readonly ids: readonly string[]) {
    super(`No case named ${ids.join(", ")}`);
  }
}

/** Nothing in the set matches the filters: a usage error. */
export class NoCasesMatch extends Error {}

export const applyFilter = <C extends Filterable>(cases: readonly C[], filter: CaseFilter = {}): C[] => {
  const unknown = (filter.cases ?? []).filter((id) => !cases.some((c) => c.id === id));
  if (unknown.length > 0) throw new UnknownCase(unknown);
  // A value no case has is a typo or a stale name: say so, don't drop it.
  for (const by of ["provenance", "kind", "difficulty"] as const) {
    const missing = (filter[by] ?? []).filter((v) => !cases.some((c) => c[by] === v));
    if (missing.length > 0) throw new NoCasesMatch(`No case has ${by} ${missing.join(", ")}`);
  }
  const within = (values: readonly string[] | undefined, value: string | undefined) =>
    values === undefined || values.length === 0 || (value !== undefined && values.includes(value));
  const picked = cases.filter(
    (c) =>
      within(filter.cases, c.id) &&
      within(filter.provenance, c.provenance) &&
      within(filter.kind, c.kind) &&
      within(filter.difficulty, c.difficulty) &&
      (!filter.smoke || c.smoke)
  );
  if (picked.length === 0) throw new NoCasesMatch(`No case matches ${JSON.stringify(filter)}`);
  return picked;
};

/** `fn` over every item, at most `limit` at once; results in the items' order. */
export const mapLimit = async <T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const item = items[i];
      if (item === undefined) continue;
      results[i] = await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

/**
 * Why a case errored, when the agent's work isn't to blame: the API's rate or
 * usage limits, the harness itself (setup, grading), or the judge. Infra
 * errors are counted apart and the case is left out of every score, even a
 * part the judge isn't needed for. The agent's own failure (a crash, a
 * non-zero exit, a timeout) is not one: that case is graded as the agent left
 * it, and fails.
 */
export type InfraError = "rate-limit" | "harness" | "judge";

const RATE_LIMIT = /rate.?limit|\b429\b|overloaded|usage limit|too many requests/i;

export const classifyError = (message: string): InfraError =>
  RATE_LIMIT.test(message) ? "rate-limit" : "harness";

export type InfraCounts = { readonly rateLimit: number; readonly harness: number; readonly judge: number };

type MaybeInfra = { readonly caseId: string; readonly outcome: string; readonly infra?: InfraError };

export const countInfra = (records: readonly MaybeInfra[]): InfraCounts => ({
  rateLimit: records.filter((r) => r.outcome === "error" && r.infra === "rate-limit").length,
  harness: records.filter((r) => r.outcome === "error" && r.infra === "harness").length,
  judge: records.filter((r) => r.outcome === "error" && r.infra === "judge").length,
});

export const infraTotal = (c: InfraCounts): number => c.rateLimit + c.harness + c.judge;

export const describeInfra = (c: InfraCounts): string =>
  `${infraTotal(c)} infra errors (${c.rateLimit} rate limit, ${c.harness} harness, ${c.judge} judge)`;

/** The cases whose judge failed: out of every score, to be rerun. */
export const judgeFailures = (records: readonly MaybeInfra[]): string[] =>
  records.filter((r) => r.outcome === "error" && r.infra === "judge").map((r) => r.caseId);

/** A warning naming the cases whose judge failed, with the flags to rerun them; none if there are none. */
export const flagJudgeFailures = (caseIds: readonly string[]): string[] =>
  caseIds.length === 0
    ? []
    : [
        `⚠ The judge failed on ${caseIds.length} case${caseIds.length === 1 ? "" : "s"}, left out of every score: ${caseIds.join(", ")}. ` +
          `Rerun with ${caseIds.map((id) => `--case ${id}`).join(" ")}`,
      ];

/**
 * Runs the agent's stage. Its own failure is returned, for the case to be
 * graded as the agent left it; a rate limit is rethrown, as an infra error.
 */
export const agentStage = async <T>(
  run: () => Promise<T>
): Promise<{ readonly ok: T; readonly agentError?: undefined } | { readonly ok?: undefined; readonly agentError: string }> => {
  try {
    return { ok: await run() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (classifyError(message) === "rate-limit") throw error;
    return { agentError: message };
  }
};

/** The factory a run measured: the working copy, uncommitted edits included. */
export type FactoryVersion = {
  /** HEAD of the source repo. */
  readonly commit: string;
  /** sha256 of the uncommitted changes to the factory's files; null when there are none. */
  readonly dirtyHash: string | null;
  readonly models: { readonly stage: string; readonly judge: string };
};

/** What the factory is made of: its workflows and prompts, and the context laid into every clone. */
export const FACTORY_PATHS = [".sandcastle/agent-workflows", ".claude/skills", "codingstandards.md"];

export const factoryVersion = (
  sourceRepo: string,
  models: FactoryVersion["models"]
): FactoryVersion => {
  const git = (...args: string[]) => must("git", args, { cwd: sourceRepo });
  const commit = git("rev-parse", "HEAD").trim();
  const tracked = git("diff", "HEAD", "--binary", "--", ...FACTORY_PATHS);
  const untracked = git("ls-files", "--others", "--exclude-standard", "-z", "--", ...FACTORY_PATHS)
    .split("\0")
    .filter((f) => f !== "")
    .sort();
  if (tracked === "" && untracked.length === 0) {
    return { commit, dirtyHash: null, models };
  }
  const hash = createHash("sha256").update(tracked);
  for (const file of untracked) {
    hash.update(`\0${file}\0`);
    hash.update(fs.readFileSync(path.join(sourceRepo, file)));
  }
  return { commit, dirtyHash: hash.digest("hex"), models };
};
