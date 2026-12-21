import * as fs from "node:fs";
import * as path from "node:path";
import { implementStage } from "../implement/stage";
import {
  type CaseContext,
  costLabel,
  errorMessage,
  type RecordBase,
  type RunOptions,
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
  agentStage,
  applyFilter,
  classifyError,
  countInfra,
  describeInfra,
  flagJudgeFailures,
  infraTotal,
  judgeFailures,
  type FactoryVersion,
  factoryVersion,
  type InfraCounts,
  type InfraError,
} from "./controls";
import { type ImplementCase, loadImplementCases } from "./cases";
import { type JudgeAgreement, labelRun, outputHash, readLabels } from "./labels";
import { writeReport } from "./report";
import { costMetrics, describeFilter, type Metrics, readScoreboard, scoreRun } from "./scoreboard";
import { gradeImplement, type ImplementGrade } from "./grade";
import { type ChecklistResult, judgeImplement } from "./judge";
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
        /** A hash of what the judge was shown (the diff, the PR body): what a label pins. */
        readonly judgedOutput: string;
        readonly agentCommits: string[];
        readonly timing: Timing;
        /** What the agent's sessions cost and did, or why they couldn't be read. */
        readonly trace: TraceResult;
        /** Every Resy host something in the case tried to reach. Empty is good. */
        readonly resyViolations: string[];
        /** The agent's own failure (crash, non-zero exit, timeout), when it
         *  failed: the case is graded as the agent left the clone. */
        readonly agentError?: string;
      }
    | {
        readonly outcome: "error";
        readonly error: string;
        /** Not the agent's failure: never a failed case in any rate. */
        readonly infra: InfraError;
        /** Whatever the case got to: a failed case keeps its evidence. */
        readonly trace?: TraceResult;
        readonly resyViolations: string[];
        /** Present when grading finished before the error (e.g. the judge failed). Never scored. */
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

export type RunImplementOptions = RunOptions;

export type Rate = { readonly n: number; readonly total: number; readonly rate: number | null };

export type ImplementSummary = {
  readonly cases: number;
  /** Cases with a grade and a spec verdict. */
  readonly graded: number;
  readonly infra: InfraCounts;
  /** The cases whose judge failed: out of every rate, flagged to rerun. */
  readonly judgeFailed: string[];
  readonly rates: {
    /** Correct and meets the spec, over graded cases. */
    readonly strictPass: Rate;
    /** Over graded cases: a case whose judge failed is out, though its tests ran. */
    readonly correct: Rate;
    readonly meetsSpec: Rate;
  };
  readonly factory: FactoryVersion;
  /** How often the judge agreed with the owner's confirmed labels. */
  readonly judgeAgreement: JudgeAgreement;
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
  models,
  scoreboard = path.join(evalsDir, "scoreboard.csv"),
  labels = path.join(evalsDir, "labels.json"),
}: RunImplementOptions): Promise<{
  runDir: string;
  records: ImplementRecord[];
  summary: ImplementSummary;
}> {
  const cases = applyFilter(loadImplementCases(evalsDir), filter);
  // A scoreboard this run can't append to fails now, before any case runs.
  readScoreboard(scoreboard);
  readLabels(labels);
  const factory = factoryVersion(sourceRepo, models);
  const started = now();
  const runDir = startRun(runsDir, "implement", started);

  const records = await runCases(
    cases,
    (evalCase) => runImplementCase(evalCase, { sourceRepo, runDir, agent, judge, projectsDir, factory }),
    { runDir, log, describe }
  );
  const judgeAgreement = labelRun(labels, { set: "implement", records, id: path.basename(runDir), judgeModel: models.judge }, log);
  const summary = implementSummary(records, factory, judgeAgreement);
  writeJson(runDir, "summary.json", summary);
  const { strictPass } = summary.rates;
  const infra = infraTotal(summary.infra);
  log(`${strictPass.n}/${strictPass.total} passed${infra > 0 ? `, ${describeInfra(summary.infra)}` : ""}. Records in ${runDir}`);
  const row = {
    date: started.toISOString(),
    set: "implement" as const,
    filters: describeFilter(filter),
    factory,
    cases: summary.cases,
    graded: summary.graded,
    infra: summary.infra,
    metrics: implementMetrics(records),
  };
  const { current, previous } = scoreRun(scoreboard, row, log);
  log(`Report: ${writeReport({ runDir, row, current, previous, records, metricsOf: implementMetrics })}`);
  for (const line of flagJudgeFailures(summary.judgeFailed)) log(line);
  return { runDir, records, summary };
}

const rateOf = (n: number, total: number): Rate => ({ n, total, rate: total === 0 ? null : n / total });

const ratesOf = (records: readonly ImplementRecord[]): ImplementSummary["rates"] => {
  const graded = records.filter((r) => r.outcome !== "error");
  return {
    strictPass: rateOf(graded.filter((r) => r.outcome === "pass").length, graded.length),
    correct: rateOf(graded.filter((r) => r.correct).length, graded.length),
    meetsSpec: rateOf(graded.filter((r) => r.meetsSpec).length, graded.length),
  };
};

export const implementSummary = (
  records: readonly ImplementRecord[],
  factory: FactoryVersion,
  judgeAgreement: JudgeAgreement
): ImplementSummary => ({
  cases: records.length,
  graded: records.filter((r) => r.outcome !== "error").length,
  infra: countInfra(records),
  judgeFailed: judgeFailures(records),
  rates: ratesOf(records),
  factory,
  judgeAgreement,
});

/** The headline metrics of these cases: the whole run's, or a group's. */
export const implementMetrics = (records: readonly ImplementRecord[]): Metrics => {
  const rates = ratesOf(records);
  return {
    strictPass: rates.strictPass.rate,
    correct: rates.correct.rate,
    meetsSpec: rates.meetsSpec.rate,
    ...costMetrics(records),
  };
};

async function runImplementCase(
  evalCase: ImplementCase,
  { sourceRepo, runDir, agent, judge, projectsDir, factory }: CaseContext
): Promise<ImplementRecord> {
  const base = {
    caseId: evalCase.id,
    set: "implement" as const,
    provenance: evalCase.provenance,
    kind: evalCase.kind,
    difficulty: evalCase.difficulty,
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
      agentStage(() =>
        implementStage({
          agent,
          ioDir: ws.ioDir,
          cwd: ws.clone,
          logging: { type: "file", path: path.join(ws.root, "agent.log") },
          env: ws.env,
        })
      )
    );
    const agentCommits = stage.value.ok
      ? stage.value.ok.commits.map((c) => c.sha)
      : must("git", ["rev-list", "--reverse", `${ws.baseSha}..HEAD`], { cwd: ws.clone }).split("\n").filter(Boolean);
    // The judge goes first, while the clone is as the agent left it: grading
    // installs the hidden tests, and the judge must not read them.
    const judgeDir = path.join(ws.root, "judge");
    const judgeTrace = () => traceOf({ cwd: judgeDir, caseDir: ws.root, projectsDir, folder: "judge-sessions" });
    const change = changeOf(ws);
    fs.writeFileSync(path.join(ws.root, CHANGE_FILE), change);
    const prBodyFile = path.join(ws.ioDir, "pr-body.md");
    const judgedOutput = outputHash(change, fs.existsSync(prBodyFile) ? fs.readFileSync(prBodyFile, "utf8") : "");
    const judged = await timedAsync(() =>
      judgeImplement({
        agent: judge,
        judgeDir,
        clone: ws.clone,
        ticketFile: evalCase.ticketFile,
        diff: change,
        prBodyFile,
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
        infra: "judge",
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
      // A crashed stage opens no PR in the factory: never a pass.
      outcome: correct && meetsSpec && stage.value.agentError === undefined ? "pass" : "fail",
      correct,
      meetsSpec,
      grade: grading.value,
      judge: { checklist, trace: judgeTrace() },
      judgedOutput,
      agentCommits,
      ...(stage.value.agentError === undefined ? {} : { agentError: stage.value.agentError }),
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

/** The agent's change, kept in the case folder for the report. */
export const CHANGE_FILE = "change.diff";

// The agent's change against the base, new files included.
const changeOf = (ws: Workspace): string => {
  must("git", ["add", "--intent-to-add", "--all"], { cwd: ws.clone });
  return must("git", ["diff", ws.baseSha], { cwd: ws.clone });
};

const describe = (record: ImplementRecord): string => {
  if (record.outcome === "error") return `ERROR ${record.caseId} (${record.infra}): ${record.error}`;
  const crashed = record.agentError === undefined ? "" : `  agent failed: ${record.agentError.split("\n")[0]}`;
  const mark = (ok: boolean) => (ok ? "✓" : "✗");
  const { hiddenTests, suite, lint } = record.grade;
  const spec = `spec ${record.judge.checklist.filter((c) => c.met).length}/${record.judge.checklist.length}`;
  const cost = costLabel(record.trace);
  const resy = resyLabel(record.resyViolations);
  const secs = (record.timing.agentMs / 1000).toFixed(0);
  return `${record.outcome.toUpperCase().padEnd(5)} ${record.caseId}  hidden ${mark(hiddenTests.passed)}  suite ${mark(suite.passed)}  ruff ${mark(lint.passed)}  ${spec}  ${cost}  ${secs}s${resy}${crashed}`;
};
