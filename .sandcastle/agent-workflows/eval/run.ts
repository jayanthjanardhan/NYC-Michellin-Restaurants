import * as fs from "node:fs";
import * as path from "node:path";
import type * as sandcastle from "@ai-hero/sandcastle";
import { implementStage } from "../implement/stage";
import {
  costLabel,
  errorMessage,
  resyLabel,
  resyViolations,
  startRun,
  type TraceResult,
  timed,
  traceOf,
  writeRecord,
} from "./case-run";
import { type ImplementCase, loadImplementCases } from "./cases";
import { gradeImplement, type ImplementGrade } from "./grade";
import { type ChecklistResult, judgeImplement } from "./judge";
import { must } from "./proc";
import { defaultProjectsDir } from "./trace";
import { createWorkspace, type Workspace } from "./workspace";

type RecordBase = {
  readonly caseId: string;
  readonly set: "implement";
  readonly provenance: ImplementCase["provenance"];
  readonly kind: string;
  readonly baseCommit: string;
  /** The case's folder in the run: clone, io folder, agent log. */
  readonly workspace: string;
};

// A graded case carries its grade; an errored one carries only why it errored
// (the harness or the agent run failed before grading). Nothing else exists.
export type ImplementRecord = RecordBase &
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
        /** Whatever the case got to: a failed case keeps its evidence. */
        readonly trace?: TraceResult;
        readonly resyViolations: string[];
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
};

// Runs every case in the Implement set once, one after another, and grades
// each. Writes one JSON record per case into the run folder and prints one
// line per case.
export async function runImplementSet({
  sourceRepo,
  evalsDir,
  runsDir,
  agent,
  judge,
  log = console.log,
  now = () => new Date(),
  projectsDir = defaultProjectsDir(),
}: RunImplementOptions): Promise<{ runDir: string; records: ImplementRecord[] }> {
  const cases = loadImplementCases(evalsDir);
  const runDir = startRun(runsDir, "implement", now());

  const records: ImplementRecord[] = [];
  for (const evalCase of cases) {
    const record = await runImplementCase(evalCase, { sourceRepo, runDir, agent, judge, projectsDir });
    writeRecord(runDir, record);
    log(describe(record));
    records.push(record);
  }

  const passed = records.filter((r) => r.outcome === "pass").length;
  log(`${passed}/${records.length} passed. Records in ${runDir}`);
  return { runDir, records };
}

async function runImplementCase(
  evalCase: ImplementCase,
  {
    sourceRepo,
    runDir,
    agent,
    judge,
    projectsDir,
  }: {
    readonly sourceRepo: string;
    readonly runDir: string;
    readonly agent: sandcastle.AgentProvider;
    readonly judge: sandcastle.AgentProvider;
    readonly projectsDir: string;
  }
): Promise<ImplementRecord> {
  const base = {
    caseId: evalCase.id,
    set: "implement" as const,
    provenance: evalCase.provenance,
    kind: evalCase.kind,
    baseCommit: evalCase.baseCommit,
    workspace: path.join(runDir, "cases", evalCase.id),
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
    const agentStart = Date.now();
    const run = await implementStage({
      agent,
      ioDir: ws.ioDir,
      cwd: ws.clone,
      logging: { type: "file", path: path.join(ws.root, "agent.log") },
      env: ws.env,
    });
    const agentMs = Date.now() - agentStart;
    // The change as the agent left it, before the hidden tests go in.
    const diff = changeOf(ws);
    const grading = timed(() =>
      gradeImplement({ clone: ws.clone, hiddenDir: evalCase.hiddenDir, env: ws.env })
    );
    const judgeDir = path.join(ws.root, "judge");
    const judgeStart = Date.now();
    const checklist = await judgeImplement({
      agent: judge,
      judgeDir,
      clone: ws.clone,
      ticketFile: evalCase.ticketFile,
      diff,
      prBodyFile: path.join(ws.ioDir, "pr-body.md"),
      checklist: evalCase.checklist,
      env: ws.env,
    });
    const judgeMs = Date.now() - judgeStart;
    const correct = grading.value.pass;
    const meetsSpec = checklist.every((c) => c.met);
    return {
      ...base,
      outcome: correct && meetsSpec ? "pass" : "fail",
      correct,
      meetsSpec,
      grade: grading.value,
      judge: { checklist, trace: traceOf(judgeDir, ws.root, projectsDir, "judge-sessions") },
      agentCommits: run.commits.map((c) => c.sha),
      timing: { setupMs: setup.ms, agentMs, gradingMs: grading.ms, judgeMs },
      trace: traceOf(ws.clone, ws.root, projectsDir, "sessions"),
      resyViolations: resyViolations(ws),
    };
  } catch (error) {
    return {
      ...base,
      outcome: "error",
      error: errorMessage(error),
      trace: opened ? traceOf(opened.clone, opened.root, projectsDir, "sessions") : undefined,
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
  if (record.outcome === "error") return `ERROR ${record.caseId}: ${record.error}`;
  const mark = (ok: boolean) => (ok ? "✓" : "✗");
  const { hiddenTests, suite, lint } = record.grade;
  const spec = `spec ${record.judge.checklist.filter((c) => c.met).length}/${record.judge.checklist.length}`;
  const cost = costLabel(record.trace);
  const resy = resyLabel(record.resyViolations);
  const secs = (record.timing.agentMs / 1000).toFixed(0);
  return `${record.outcome.toUpperCase().padEnd(5)} ${record.caseId}  hidden ${mark(hiddenTests.passed)}  suite ${mark(suite.passed)}  ruff ${mark(lint.passed)}  ${spec}  ${cost}  ${secs}s${resy}`;
};
