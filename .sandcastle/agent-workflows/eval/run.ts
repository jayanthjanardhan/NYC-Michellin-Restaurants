import * as fs from "node:fs";
import * as path from "node:path";
import type * as sandcastle from "@ai-hero/sandcastle";
import { implementStage } from "../implement/stage";
import { STAGE_MODEL } from "../shared/common";
import {
  costLabel,
  errorMessage,
  type RecordBase,
  resyLabel,
  resyViolations,
  runCases,
  startRun,
  type TraceResult,
  timed,
  timedAsync,
  traceOf,
  writeJson,
} from "./case-run";
import {
  applyFilter,
  type CaseFilter,
  classifyError,
  countInfra,
  type FactoryVersion,
  factoryVersion,
  type InfraCounts,
  type InfraError,
} from "./controls";
import { type ImplementCase, loadImplementCases } from "./cases";
import { costMetrics, describeFilter, recordRun } from "./scoreboard";
import { gradeImplement, type ImplementGrade } from "./grade";
import { type ChecklistResult, JUDGE_MODEL, judgeImplement } from "./judge";
import { must } from "./proc";
import { defaultProjectsDir } from "./trace";
import { createWorkspace, type Workspace } from "./workspace";

// A graded case carries its grade; an errored one carries only why it errored
// (the harness or the agent run failed before grading). Nothing else exists.
export type ImplementRecord = RecordBase<"implement"> &
  (
    | {
        /** Strict: `correct` and `meetsSpec` both. */
        readonly outcome: "pass" | "fail";
        /** Hidden tests, the whole suite and ruff all pass. */
        readonly correct: boolean;
        /** The judge said yes to every checklist item. */
        readonly meetsSpec: boolean;
        readonly grade: ImplementGrade;
        readonly judge: JudgeRecord;
        readonly agentCommits: string[];
        readonly timing: Timing;
        /** What the agent's sessions cost and did, or why they couldn't be read. */
        readonly trace: TraceResult;
        /** Every Resy host something in the case tried to reach. Empty is good. */
        readonly resyViolations: string[];
      }
    | {
        readonly outcome: "error";
        readonly error: string;
        /** Not the agent's failure: never a failed case in any rate. */
        readonly infra: InfraError;
        /** Whatever the case got to: a failed case keeps its evidence. */
        readonly trace?: TraceResult;
        readonly resyViolations: string[];
        /** Present when grading finished before the error (e.g. the judge failed). */
        readonly correct?: boolean;
        readonly grade?: ImplementGrade;
        readonly judge?: { readonly error: string; readonly trace: TraceResult };
      }
  );

/** Wall-clock milliseconds. `agentMs` is the latency the scoreboard reports. */
export type Timing = {
  readonly setupMs: number;
  readonly agentMs: number;
  readonly gradingMs: number;
  readonly judgeMs: number;
};

export type JudgeRecord = {
  readonly checklist: ChecklistResult[];
  /** The judge's own cost, kept apart from the stage's. */
  readonly trace: TraceResult;
};

export type RunImplementOptions = {
  /** The repo the cases' base commits come from. */
  readonly sourceRepo: string;
  readonly evalsDir: string;
  /** Each run gets a timestamped folder in here. */
  readonly runsDir: string;
  readonly agent: sandcastle.AgentProvider;
  /** Answers each case's spec checklist. The CLI uses Sonnet 5.5. */
  readonly judge: sandcastle.AgentProvider;
  readonly log?: (line: string) => void;
  readonly now?: () => Date;
  /** Where Claude Code writes session files. Default: ~/.claude/projects. */
  readonly projectsDir?: string;
  /** Which cases run. Default: all of them. */
  readonly filter?: CaseFilter;
  /** The models the agent and the judge run on, for the factory stamp. */
  readonly models?: FactoryVersion["models"];
  /** The committed CSV each run appends a row to. Default: <evalsDir>/scoreboard.csv. */
  readonly scoreboard?: string;
};

export type Rate = { readonly n: number; readonly total: number; readonly rate: number | null };

export type ImplementSummary = {
  readonly cases: number;
  /** Cases with a grade and a spec verdict. */
  readonly graded: number;
  readonly infra: InfraCounts;
  readonly rates: {
    /** Correct and meets the spec, over graded cases. */
    readonly strictPass: Rate;
    /** Over every case whose tests ran, including those whose judge then failed. */
    readonly correct: Rate;
    readonly meetsSpec: Rate;
  };
  readonly factory: FactoryVersion;
};

// Runs the Implement set's cases (all, or those the filter picks) once each,
// four at a time, and grades each. Writes one JSON record per case and
// summary.json into the run folder, and prints one line per case.
export async function runImplementSet({
  sourceRepo,
  evalsDir,
  runsDir,
  agent,
  judge,
  log = console.log,
  now = () => new Date(),
  projectsDir = defaultProjectsDir(),
  filter,
  models = { stage: STAGE_MODEL, judge: JUDGE_MODEL },
  scoreboard = path.join(evalsDir, "scoreboard.csv"),
}: RunImplementOptions): Promise<{ runDir: string; records: ImplementRecord[]; summary: ImplementSummary }> {
  const cases = applyFilter(loadImplementCases(evalsDir), filter);
  const factory = factoryVersion(sourceRepo, models);
  const started = now();
  const runDir = startRun(runsDir, "implement", started);

  const records = await runCases(
    cases,
    (evalCase) => runImplementCase(evalCase, { sourceRepo, runDir, agent, judge, projectsDir, factory }),
    { runDir, log, describe }
  );
  const summary = implementSummary(records, factory);
  writeJson(runDir, "summary.json", summary);
  const { strictPass } = summary.rates;
  const infra = summary.infra.rateLimit + summary.infra.harness;
  log(
    `${strictPass.n}/${strictPass.total} passed` +
      (infra > 0 ? `, ${infra} infra errors (${summary.infra.rateLimit} rate limit, ${summary.infra.harness} harness)` : "") +
      `. Records in ${runDir}`
  );
  const graded = records.flatMap((r) => (r.outcome === "error" ? [] : [{ trace: r.trace, agentMs: r.timing.agentMs }]));
  const lines = recordRun(scoreboard, {
    date: started.toISOString(),
    set: "implement",
    filters: describeFilter(filter),
    factory,
    cases: summary.cases,
    graded: summary.graded,
    infra: summary.infra,
    metrics: {
      strictPass: summary.rates.strictPass.rate,
      correct: summary.rates.correct.rate,
      meetsSpec: summary.rates.meetsSpec.rate,
      ...costMetrics(graded),
    },
  });
  for (const line of lines) log(line);
  return { runDir, records, summary };
}

const rateOf = (n: number, total: number): Rate => ({ n, total, rate: total === 0 ? null : n / total });

export const implementSummary = (records: readonly ImplementRecord[], factory: FactoryVersion): ImplementSummary => {
  const graded = records.filter((r) => r.outcome !== "error");
  const tested = records.flatMap((r) => (r.correct === undefined ? [] : [r.correct]));
  return {
    cases: records.length,
    graded: graded.length,
    infra: countInfra(records.map((r) => (r.outcome === "error" ? { infra: r.infra } : {}))),
    rates: {
      strictPass: rateOf(graded.filter((r) => r.outcome === "pass").length, graded.length),
      correct: rateOf(tested.filter((ok) => ok).length, tested.length),
      meetsSpec: rateOf(graded.filter((r) => r.meetsSpec).length, graded.length),
    },
    factory,
  };
};

async function runImplementCase(
  evalCase: ImplementCase,
  {
    sourceRepo,
    runDir,
    agent,
    judge,
    projectsDir,
    factory,
  }: {
    readonly sourceRepo: string;
    readonly runDir: string;
    readonly agent: sandcastle.AgentProvider;
    readonly judge: sandcastle.AgentProvider;
    readonly projectsDir: string;
    readonly factory: FactoryVersion;
  }
): Promise<ImplementRecord> {
  const base = {
    caseId: evalCase.id,
    set: "implement" as const,
    provenance: evalCase.provenance,
    kind: evalCase.kind,
    baseCommit: evalCase.baseCommit,
    workspace: path.join(runDir, "cases", evalCase.id),
    factory,
  };
  // Set once the workspace exists, so a failure after that keeps its evidence.
  let opened: Workspace | undefined;
  try {
    const setup = timed(() => {
      const ws = createWorkspace({
        sourceRepo,
        baseCommit: evalCase.baseCommit,
        root: base.workspace,
      });
      fs.copyFileSync(evalCase.ticketFile, path.join(ws.ioDir, "ticket.md"));
      return ws;
    });
    const ws = setup.value;
    opened = ws;
    const stage = await timedAsync(() =>
      implementStage({
        agent,
        ioDir: ws.ioDir,
        cwd: ws.clone,
        logging: { type: "file", path: path.join(ws.root, "agent.log") },
        env: ws.env,
      })
    );
    // The judge goes first, while the clone is as the agent left it: grading
    // installs the hidden tests, and the judge must not read them.
    const judgeDir = path.join(ws.root, "judge");
    const judgeTrace = () => traceOf({ cwd: judgeDir, caseDir: ws.root, projectsDir, folder: "judge-sessions" });
    const judged = await timedAsync(() =>
      judgeImplement({
        agent: judge,
        judgeDir,
        clone: ws.clone,
        ticketFile: evalCase.ticketFile,
        diff: changeOf(ws),
        prBodyFile: path.join(ws.ioDir, "pr-body.md"),
        checklist: evalCase.checklist,
        env: ws.env,
      }).then(
        (checklist) => ({ checklist }),
        (error: unknown) => ({ error: errorMessage(error) })
      )
    );
    const grading = timed(() =>
      gradeImplement({ clone: ws.clone, hiddenDir: evalCase.hiddenDir, env: ws.env })
    );
    const correct = grading.value.pass;
    const stageTrace = traceOf({ cwd: ws.clone, caseDir: ws.root, projectsDir, folder: "sessions" });
    if ("error" in judged.value) {
      // The tests' result stands; only the spec half is missing.
      return {
        ...base,
        outcome: "error",
        error: `The judge failed: ${judged.value.error}`,
        infra: classifyError(judged.value.error),
        correct,
        grade: grading.value,
        judge: { error: judged.value.error, trace: judgeTrace() },
        trace: stageTrace,
        resyViolations: resyViolations(ws),
      };
    }
    const { checklist } = judged.value;
    const meetsSpec = checklist.every((c) => c.met);
    return {
      ...base,
      outcome: correct && meetsSpec ? "pass" : "fail",
      correct,
      meetsSpec,
      grade: grading.value,
      judge: { checklist, trace: judgeTrace() },
      agentCommits: stage.value.commits.map((c) => c.sha),
      timing: { setupMs: setup.ms, agentMs: stage.ms, gradingMs: grading.ms, judgeMs: judged.ms },
      trace: stageTrace,
      resyViolations: resyViolations(ws),
    };
  } catch (error) {
    return {
      ...base,
      outcome: "error",
      error: errorMessage(error),
      infra: classifyError(errorMessage(error)),
      trace: opened ? traceOf({ cwd: opened.clone, caseDir: opened.root, projectsDir, folder: "sessions" }) : undefined,
      resyViolations: opened ? resyViolations(opened) : [],
    };
  }
}

// The agent's change against the base, new files included.
const changeOf = (ws: Workspace): string => {
  must("git", ["add", "--intent-to-add", "--all"], { cwd: ws.clone });
  return must("git", ["diff", ws.baseSha], { cwd: ws.clone });
};

const describe = (record: ImplementRecord): string => {
  if (record.outcome === "error") return `ERROR ${record.caseId} (${record.infra}): ${record.error}`;
  const mark = (ok: boolean) => (ok ? "✓" : "✗");
  const { hiddenTests, suite, lint } = record.grade;
  const spec = `spec ${record.judge.checklist.filter((c) => c.met).length}/${record.judge.checklist.length}`;
  const cost = costLabel(record.trace);
  const resy = resyLabel(record.resyViolations);
  const secs = (record.timing.agentMs / 1000).toFixed(0);
  return `${record.outcome.toUpperCase().padEnd(5)} ${record.caseId}  hidden ${mark(hiddenTests.passed)}  suite ${mark(suite.passed)}  ruff ${mark(lint.passed)}  ${spec}  ${cost}  ${secs}s${resy}`;
};
