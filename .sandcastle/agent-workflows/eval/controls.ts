import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { must } from "./proc";

// What makes a run practical to start and trustworthy to read: which cases
// run, how many at once, which failures are the harness's rather than the
// agent's, and which factory the numbers belong to.

/** Cases run this many at a time. */
export const CONCURRENCY = 4;

/** Every filter given must match; within one, any value may. */
export type CaseFilter = {
  readonly cases?: readonly string[];
  readonly provenance?: readonly string[];
  readonly kind?: readonly string[];
  /** Only the cases flagged `smoke` in their case.json. */
  readonly smoke?: boolean;
};

type Filterable = {
  readonly id: string;
  readonly provenance: string;
  readonly kind: string;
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
  const within = (values: readonly string[] | undefined, value: string) =>
    values === undefined || values.length === 0 || values.includes(value);
  const picked = cases.filter(
    (c) =>
      within(filter.cases, c.id) &&
      within(filter.provenance, c.provenance) &&
      within(filter.kind, c.kind) &&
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
 * usage limits, or the harness itself (setup, a crash, the judge). Infra
 * errors are counted apart and never enter a rate as a failure.
 */
export type InfraError = "rate-limit" | "harness";

const RATE_LIMIT = /rate.?limit|\b429\b|overloaded|usage limit|too many requests/i;

export const classifyError = (message: string): InfraError =>
  RATE_LIMIT.test(message) ? "rate-limit" : "harness";

export type InfraCounts = { readonly rateLimit: number; readonly harness: number };

export const countInfra = (records: readonly { readonly infra?: InfraError }[]): InfraCounts => ({
  rateLimit: records.filter((r) => r.infra === "rate-limit").length,
  harness: records.filter((r) => r.infra === "harness").length,
});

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
  const tracked = git("diff", "HEAD", "--binary", "--", ...FACTORY_PATHS);
  const untracked = git("ls-files", "--others", "--exclude-standard", "-z", "--", ...FACTORY_PATHS)
    .split("\0")
    .filter((f) => f !== "")
    .sort();
  if (tracked === "" && untracked.length === 0) {
    return { commit: git("rev-parse", "HEAD").trim(), dirtyHash: null, models };
  }
  const hash = createHash("sha256").update(tracked);
  for (const file of untracked) {
    hash.update(`\0${file}\0`);
    hash.update(fs.readFileSync(path.join(sourceRepo, file)));
  }
  return { commit: git("rev-parse", "HEAD").trim(), dirtyHash: hash.digest("hex"), models };
};
