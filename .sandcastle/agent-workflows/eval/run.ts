import * as fs from "node:fs";
import * as path from "node:path";
import type * as sandcastle from "@ai-hero/sandcastle";
import { implementStage } from "../implement/stage";
import { type ImplementCase, loadImplementCases } from "./cases";
import { gradeImplement, type ImplementGrade } from "./grade";
import { createWorkspace } from "./workspace";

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
        readonly outcome: "pass" | "fail";
        readonly grade: ImplementGrade;
        readonly agentCommits: string[];
      }
    | { readonly outcome: "error"; readonly error: string }
  );

export type RunImplementOptions = {
  /** The repo the cases' base commits come from. */
  readonly sourceRepo: string;
  readonly evalsDir: string;
  /** Each run gets a timestamped folder in here. */
  readonly runsDir: string;
  readonly agent: sandcastle.AgentProvider;
  readonly log?: (line: string) => void;
  readonly now?: () => Date;
};

// Runs every case in the Implement set once, one after another, and grades
// each. Writes one JSON record per case into the run folder and prints one
// line per case.
export async function runImplementSet({
  sourceRepo,
  evalsDir,
  runsDir,
  agent,
  log = console.log,
  now = () => new Date(),
}: RunImplementOptions): Promise<{ runDir: string; records: ImplementRecord[] }> {
  const cases = loadImplementCases(evalsDir);
  const stamp = now().toISOString().replace(/[:.]/g, "-");
  const runDir = path.join(runsDir, `${stamp}-implement`);
  fs.mkdirSync(runDir, { recursive: true });

  const records: ImplementRecord[] = [];
  for (const evalCase of cases) {
    const record = await runImplementCase(evalCase, sourceRepo, runDir, agent);
    fs.writeFileSync(
      path.join(runDir, `${evalCase.id}.json`),
      JSON.stringify(record, null, 2)
    );
    log(describe(record));
    records.push(record);
  }

  const passed = records.filter((r) => r.outcome === "pass").length;
  log(`${passed}/${records.length} passed. Records in ${runDir}`);
  return { runDir, records };
}

async function runImplementCase(
  evalCase: ImplementCase,
  sourceRepo: string,
  runDir: string,
  agent: sandcastle.AgentProvider
): Promise<ImplementRecord> {
  const base = {
    caseId: evalCase.id,
    set: "implement" as const,
    provenance: evalCase.provenance,
    kind: evalCase.kind,
    baseCommit: evalCase.baseCommit,
    workspace: path.join(runDir, "cases", evalCase.id),
  };
  try {
    const ws = createWorkspace({
      sourceRepo,
      baseCommit: evalCase.baseCommit,
      root: base.workspace,
    });
    fs.copyFileSync(evalCase.ticketFile, path.join(ws.ioDir, "ticket.md"));
    const run = await implementStage({
      agent,
      ioDir: ws.ioDir,
      cwd: ws.clone,
      logging: { type: "file", path: path.join(ws.root, "agent.log") },
      env: ws.env,
    });
    const grade = gradeImplement({
      clone: ws.clone,
      hiddenDir: evalCase.hiddenDir,
      env: ws.env,
    });
    return {
      ...base,
      outcome: grade.pass ? "pass" : "fail",
      grade,
      agentCommits: run.commits.map((c) => c.sha),
    };
  } catch (error) {
    return {
      ...base,
      outcome: "error",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

const describe = (record: ImplementRecord): string => {
  if (record.outcome === "error") return `ERROR ${record.caseId}: ${record.error}`;
  const mark = (ok: boolean) => (ok ? "✓" : "✗");
  const { hiddenTests, suite, lint } = record.grade;
  return `${record.outcome.toUpperCase().padEnd(5)} ${record.caseId}  hidden ${mark(hiddenTests.passed)}  suite ${mark(suite.passed)}  ruff ${mark(lint.passed)}`;
};
