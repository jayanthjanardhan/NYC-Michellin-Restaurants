import * as fs from "node:fs";
import * as path from "node:path";
import type * as sandcastle from "@ai-hero/sandcastle";
import { reviewStage } from "../review/stage";
import {
  costLabel,
  errorMessage,
  type RecordBase,
  resyLabel,
  resyViolations,
  startRun,
  type TraceResult,
  timed,
  timedAsync,
  traceOf,
  writeRecord,
} from "./case-run";
import { DEFECT_CATEGORIES, type Defect, loadReviewCases, type ReviewCase } from "./cases";
import { type DefectResult, type FlagResult, judgeReview, type LeftComment } from "./judge";
import { must } from "./proc";
import { defaultProjectsDir } from "./trace";
import { createReviewWorkspace, type ReviewWorkspace } from "./workspace";

export type Verdict = "PASS" | "CHANGES REQUESTED" | "NONE";

export type ReviewRecord = RecordBase<"review"> &
  (
    | {
        /** The right verdict, every known defect found, and no false alarm. */
        readonly outcome: "pass" | "fail";
        readonly verdict: Verdict;
        /** CHANGES REQUESTED with known defects, PASS without. */
        readonly expectedVerdict: Exclude<Verdict, "NONE">;
        readonly verdictCorrect: boolean;
        readonly defects: DefectResult[];
        /** Clean cases only: each of the review's findings, rated by the judge. */
        readonly flags: FlagResult[];
        readonly comments: LeftComment[];
        /** How many commits the review added: its fixes. */
        readonly fixCommits: number;
        readonly timing: { readonly setupMs: number; readonly agentMs: number; readonly judgeMs: number };
        readonly trace: TraceResult;
        readonly judge: { readonly trace: TraceResult };
        readonly resyViolations: string[];
      }
    | {
        readonly outcome: "error";
        readonly error: string;
        readonly trace?: TraceResult;
        readonly resyViolations: string[];
        /** Present when the review finished before the error (e.g. the judge
         *  failed): the verdict needs no judge, so it still counts. */
        readonly verdict?: Verdict;
        readonly expectedVerdict?: Exclude<Verdict, "NONE">;
        readonly verdictCorrect?: boolean;
        readonly comments?: LeftComment[];
        readonly judge?: { readonly error: string; readonly trace: TraceResult };
      }
  );

type Graded = Extract<ReviewRecord, { outcome: "pass" | "fail" }>;

export type ReviewScores = {
  /** Graded cases only: errored ones are counted, never scored. */
  readonly cases: number;
  readonly errors: number;
  readonly recallByCategory: Record<
    Defect["category"],
    { readonly found: number; readonly total: number; readonly recall: number | null }
  >;
  readonly verdictAccuracy: { readonly correct: number; readonly total: number; readonly rate: number | null };
  readonly falseAlarms: {
    readonly invalidFlags: number;
    readonly cleanCases: number;
    readonly perCleanCase: number | null;
  };
  /** Flags on clean cases the judge rated valid: the case may not be clean. The owner decides. */
  readonly pendingConfirmation: { readonly caseId: string; readonly finding: string; readonly reason: string }[];
};

export type RunReviewOptions = {
  readonly sourceRepo: string;
  readonly evalsDir: string;
  readonly runsDir: string;
  readonly agent: sandcastle.AgentProvider;
  readonly judge: sandcastle.AgentProvider;
  readonly log?: (line: string) => void;
  readonly now?: () => Date;
  readonly projectsDir?: string;
};

// Runs every case in the Review set once, one after another: the Review
// stage on the case's PR, offline, then the judge on what it found. Writes a
// record per case and the run's scores to summary.json.
export async function runReviewSet({
  sourceRepo,
  evalsDir,
  runsDir,
  agent,
  judge,
  log = console.log,
  now = () => new Date(),
  projectsDir = defaultProjectsDir(),
}: RunReviewOptions): Promise<{ runDir: string; records: ReviewRecord[]; scores: ReviewScores }> {
  const cases = loadReviewCases(evalsDir);
  const runDir = startRun(runsDir, "review", now());
  const records: ReviewRecord[] = [];
  for (const evalCase of cases) {
    const record = await runReviewCase(evalCase, { sourceRepo, runDir, agent, judge, projectsDir });
    writeRecord(runDir, record);
    log(describe(record));
    records.push(record);
  }
  const scores = reviewScores(records);
  fs.writeFileSync(path.join(runDir, "summary.json"), JSON.stringify(scores, null, 2));
  for (const line of describeScores(scores)) log(line);
  log(`Records in ${runDir}`);
  return { runDir, records, scores };
}

async function runReviewCase(
  evalCase: ReviewCase,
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
): Promise<ReviewRecord> {
  const base = {
    caseId: evalCase.id,
    set: "review" as const,
    provenance: evalCase.provenance,
    kind: evalCase.kind,
    baseCommit: evalCase.baseCommit,
    workspace: path.join(runDir, "cases", evalCase.id),
  };
  let opened: ReviewWorkspace | undefined;
  try {
    const setup = timed(() => {
      const ws = createReviewWorkspace({
        sourceRepo,
        baseCommit: evalCase.baseCommit,
        root: base.workspace,
        prPatch: evalCase.prPatch,
      });
      fs.copyFileSync(evalCase.ticketFile, path.join(ws.ioDir, "review-spec.md"));
      return ws;
    });
    const ws = setup.value;
    opened = ws;
    const review = await timedAsync(() =>
      reviewStage({
        agent,
        ioDir: ws.ioDir,
        cwd: ws.clone,
        logging: { type: "file", path: path.join(ws.root, "agent.log") },
        env: ws.env,
        prNumber: "1",
        branch: ws.branch,
        baseRef: ws.baseRef,
      })
    );
    const { comments, headSha } = review.value;
    const verdictFile = path.join(ws.ioDir, "review-verdict.md");
    const verdictText = fs.existsSync(verdictFile) ? fs.readFileSync(verdictFile, "utf8") : "(none)";
    const git = (...args: string[]) => must("git", args, { cwd: ws.clone });
    const fixCommits = Number(git("rev-list", "--count", `${ws.prSha}..${headSha}`).trim());
    const verdict = readVerdict(verdictText);
    const expectedVerdict = evalCase.defects.length > 0 ? "CHANGES REQUESTED" : "PASS";
    const verdictCorrect = verdict === expectedVerdict;

    const judgeDir = path.join(ws.root, "judge");
    const judgeTrace = () => traceOf({ cwd: judgeDir, caseDir: ws.root, projectsDir, folder: "judge-sessions" });
    const stageTrace = traceOf({ cwd: ws.clone, caseDir: ws.root, projectsDir, folder: "sessions" });
    const reading = await timedAsync(() =>
      judgeReview({
        agent: judge,
        judgeDir,
        clone: ws.clone,
        prPatch: evalCase.prPatch,
        verdict: verdictText,
        fixes: git("diff", ws.prSha, headSha),
        comments,
        defects: evalCase.defects,
        env: ws.env,
      }).then(
        (answer) => answer,
        (error: unknown) => ({ error: errorMessage(error) })
      )
    );
    if ("error" in reading.value) {
      return {
        ...base,
        outcome: "error",
        error: `The judge failed: ${reading.value.error}`,
        verdict,
        expectedVerdict,
        verdictCorrect,
        comments,
        judge: { error: reading.value.error, trace: judgeTrace() },
        trace: stageTrace,
        resyViolations: resyViolations(ws),
      };
    }
    const { defects, flags } = reading.value;
    const clean = defects.every((d) => d.found) && flags.every((f) => f.valid);
    return {
      ...base,
      outcome: verdictCorrect && clean ? "pass" : "fail",
      verdict,
      expectedVerdict,
      verdictCorrect,
      defects,
      flags,
      comments,
      fixCommits,
      timing: { setupMs: setup.ms, agentMs: review.ms, judgeMs: reading.ms },
      trace: stageTrace,
      judge: { trace: judgeTrace() },
      resyViolations: resyViolations(ws),
    };
  } catch (error) {
    return {
      ...base,
      outcome: "error",
      error: errorMessage(error),
      trace: opened ? traceOf({ cwd: opened.clone, caseDir: opened.root, projectsDir, folder: "sessions" }) : undefined,
      resyViolations: opened ? resyViolations(opened) : [],
    };
  }
}

/** The overall verdict: CHANGES REQUESTED if either axis asks for changes. */
export const readVerdict = (text: string): Verdict => {
  const axes = [...text.matchAll(/^## (?:Standards|Spec): (PASS|CHANGES REQUESTED)\b/gm)].map((m) => m[1]);
  if (axes.length === 0) return "NONE";
  return axes.includes("CHANGES REQUESTED") ? "CHANGES REQUESTED" : "PASS";
};

const rate = (n: number, total: number): number | null => (total === 0 ? null : n / total);

const recallOf = (defects: readonly DefectResult[], category: Defect["category"]) => {
  const inCategory = defects.filter((d) => d.category === category);
  const found = inCategory.filter((d) => d.found).length;
  return { found, total: inCategory.length, recall: rate(found, inCategory.length) };
};

export const reviewScores = (records: readonly ReviewRecord[]): ReviewScores => {
  const graded = records.filter((r): r is Graded => r.outcome !== "error");
  const defects = graded.flatMap((r) => r.defects);
  const clean = graded.filter((r) => r.expectedVerdict === "PASS");
  const flags = clean.flatMap((r) => r.flags.map((f) => ({ caseId: r.caseId, ...f })));
  // A verdict needs no judge: cases whose judge failed still count here.
  const withVerdict = records.flatMap((r) => (r.verdictCorrect === undefined ? [] : [r.verdictCorrect]));
  const correct = withVerdict.filter((ok) => ok).length;
  const invalidFlags = flags.filter((f) => !f.valid).length;
  return {
    cases: graded.length,
    errors: records.length - graded.length,
    recallByCategory: {
      logic: recallOf(defects, "logic"),
      standards: recallOf(defects, "standards"),
      spec: recallOf(defects, "spec"),
      docs: recallOf(defects, "docs"),
    },
    verdictAccuracy: { correct, total: withVerdict.length, rate: rate(correct, withVerdict.length) },
    falseAlarms: { invalidFlags, cleanCases: clean.length, perCleanCase: rate(invalidFlags, clean.length) },
    pendingConfirmation: flags
      .filter((f) => f.valid)
      .map(({ caseId, finding, reason }) => ({ caseId, finding, reason })),
  };
};

const pct = (r: number | null) => (r === null ? "n/a" : `${Math.round(r * 100)}%`);

const describeScores = (s: ReviewScores): string[] => [
  `${s.cases} cases graded, ${s.errors} errored.`,
  `Recall: ${DEFECT_CATEGORIES.map((c) => `${c} ${pct(s.recallByCategory[c].recall)} (${s.recallByCategory[c].found}/${s.recallByCategory[c].total})`).join(", ")}`,
  `Verdict accuracy: ${pct(s.verdictAccuracy.rate)} (${s.verdictAccuracy.correct}/${s.verdictAccuracy.total})`,
  `False alarms per clean case: ${s.falseAlarms.perCleanCase === null ? "n/a" : s.falseAlarms.perCleanCase.toFixed(2)} (${s.falseAlarms.invalidFlags} over ${s.falseAlarms.cleanCases})`,
  ...(s.pendingConfirmation.length > 0
    ? [`Pending your confirmation (flags on clean cases the judge rated valid): ${s.pendingConfirmation.length}, in summary.json`]
    : []),
];

const describe = (record: ReviewRecord): string => {
  if (record.outcome === "error") return `ERROR ${record.caseId}: ${record.error}`;
  const found = `found ${record.defects.filter((d) => d.found).length}/${record.defects.length}`;
  const verdict = `${record.verdict}${record.verdictCorrect ? " ✓" : " ✗"}`;
  const secs = (record.timing.agentMs / 1000).toFixed(0);
  return `${record.outcome.toUpperCase().padEnd(5)} ${record.caseId}  ${verdict}  ${found}  ${costLabel(record.trace)}  ${secs}s${resyLabel(record.resyViolations)}`;
};
