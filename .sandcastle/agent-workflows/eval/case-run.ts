import * as fs from "node:fs";
import * as path from "node:path";
import type { Difficulty, EvalSet } from "./cases";
import type * as sandcastle from "@ai-hero/sandcastle";
import { type CaseFilter, CONCURRENCY, type FactoryVersion, mapLimit } from "./controls";
import { type CaseTrace, collectTrace } from "./trace";
import type { Workspace } from "./workspace";

// What every set's run loop shares: the run folder, timing, traces, the Resy
// log and the error message.

/** What every record says about its case. */
export type RecordBase<S extends EvalSet> = {
  readonly caseId: string;
  readonly set: S;
  readonly provenance: "history" | "history+planted" | "synthetic";
  readonly kind: string;
  /** Absent on a Review case that has none, and on records from before it existed. */
  readonly difficulty?: Difficulty;
  readonly baseCommit: string;
  /** The case's folder in the run: clone, io folder, logs, sessions. */
  readonly workspace: string;
  /** The factory this case measured. */
  readonly factory: FactoryVersion;
};

/** What a run of either set takes. */
export type RunOptions = {
  /** The repo the cases' base commits come from. */
  readonly sourceRepo: string;
  readonly evalsDir: string;
  /** Each run gets a timestamped folder in here. */
  readonly runsDir: string;
  /** The stage's agent. */
  readonly agent: sandcastle.AgentProvider;
  /** Grades what the agent did. The CLI uses Sonnet 5.5. */
  readonly judge: sandcastle.AgentProvider;
  /** The models `agent` and `judge` run on, for the factory stamp: the caller
   *  who built them names them. */
  readonly models: FactoryVersion["models"];
  readonly log?: (line: string) => void;
  readonly now?: () => Date;
  /** Where Claude Code writes session files. Default: ~/.claude/projects. */
  readonly projectsDir?: string;
  /** Which cases run. Default: all of them. */
  readonly filter?: CaseFilter;
  /** The committed CSV each run appends a row to. Default: <evalsDir>/scoreboard.csv. */
  readonly scoreboard?: string;
  /** The owner's labels of the judge's answers. Default: <evalsDir>/labels.json. */
  readonly labels?: string;
};

/** What running one case needs, in either set. */
export type CaseContext = {
  readonly sourceRepo: string;
  readonly runDir: string;
  readonly agent: sandcastle.AgentProvider;
  readonly judge: sandcastle.AgentProvider;
  readonly projectsDir: string;
  readonly factory: FactoryVersion;
};

/** A trace, or why it couldn't be read. A failed read never undoes a grade. */
export type TraceResult = CaseTrace | { readonly error: string };

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A new, timestamped folder for one run of one set. */
export const startRun = (runsDir: string, set: EvalSet, now: Date): string => {
  const runDir = path.join(runsDir, `${now.toISOString().replace(/[:.]/g, "-")}-${set}`);
  fs.mkdirSync(runDir, { recursive: true });
  return runDir;
};

export const writeRecord = (runDir: string, record: { readonly caseId: string }) =>
  fs.writeFileSync(path.join(runDir, `${record.caseId}.json`), JSON.stringify(record, null, 2));

export const writeJson = (runDir: string, name: string, value: unknown) =>
  fs.writeFileSync(path.join(runDir, name), JSON.stringify(value, null, 2));

/**
 * Runs the cases, CONCURRENCY at a time. Each record is written and logged as
 * its case finishes; the records come back in the cases' order.
 */
export const runCases = <C, R extends { readonly caseId: string }>(
  cases: readonly C[],
  runOne: (evalCase: C) => Promise<R>,
  { runDir, log, describe }: { runDir: string; log: (line: string) => void; describe: (record: R) => string }
): Promise<R[]> =>
  mapLimit(cases, CONCURRENCY, async (evalCase) => {
    const record = await runOne(evalCase);
    writeRecord(runDir, record);
    log(describe(record));
    return record;
  });

export const timed = <T>(f: () => T): { value: T; ms: number } => {
  const start = Date.now();
  const value = f();
  return { value, ms: Date.now() - start };
};

export const timedAsync = async <T>(f: () => Promise<T>): Promise<{ value: T; ms: number }> => {
  const start = Date.now();
  const value = await f();
  return { value, ms: Date.now() - start };
};

export const traceOf = (options: Parameters<typeof collectTrace>[0]): TraceResult => {
  try {
    return collectTrace(options);
  } catch (error) {
    return { error: errorMessage(error) };
  }
};

export const resyViolations = (ws: Workspace): string[] =>
  fs.existsSync(ws.resyLog)
    ? fs.readFileSync(ws.resyLog, "utf8").split("\n").filter((line) => line !== "")
    : [];

export const costLabel = (trace: TraceResult): string =>
  "error" in trace ? "trace ✗" : `$${trace.dollars.toFixed(2)}`;

export const resyLabel = (violations: readonly string[]): string =>
  violations.length > 0 ? `  RESY ×${violations.length}` : "";
