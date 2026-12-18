import * as fs from "node:fs";
import { z } from "zod/v4";
import type { TraceResult } from "./case-run";
import type { EvalSet } from "./cases";
import type { CaseFilter, FactoryVersion, InfraCounts } from "./controls";

// The scoreboard: one committed CSV row per run, the factory's trend line.
// At the end of a run, each headline metric is printed next to its change
// since the previous run of the same set.

/** The columns, in order. Metrics a set doesn't have are left blank. */
export const COLUMNS = [
  "date",
  "set",
  "filters",
  "commit",
  "dirtyHash",
  "stageModel",
  "judgeModel",
  "cases",
  "graded",
  "infraRateLimit",
  "infraHarness",
  "infraJudge",
  "strictPass",
  "correct",
  "meetsSpec",
  "recallLogic",
  "recallStandards",
  "recallSpec",
  "recallDocs",
  "verdictAccuracy",
  "falseAlarmsPerCleanCase",
  "totalDollars",
  "medianDollars",
  "totalTokens",
  "medianTokens",
  "totalLatencyMs",
  "medianLatencyMs",
] as const;
export type Column = (typeof COLUMNS)[number];

/** The columns that hold a number, or nothing when it wasn't measured. */
const NUMERIC: ReadonlySet<Column> = new Set(COLUMNS.slice(COLUMNS.indexOf("cases")));

/** A scoreboard row as it is in the CSV: a cell per column; a number column's
 *  cell is blank or a finite number. */
const cellsSchema = z.record(z.enum(COLUMNS), z.string()).superRefine((cells, ctx) => {
  for (const column of NUMERIC) {
    const cell = cells[column];
    if (cell !== "" && !Number.isFinite(Number(cell))) {
      ctx.addIssue({ code: "custom", message: `${column} is not a number: ${JSON.stringify(cell)}` });
    }
  }
});
export type Cells = z.infer<typeof cellsSchema>;

/** A metric is a number, or null when the run couldn't measure it. */
export type ScoreRow = {
  readonly date: string;
  readonly set: EvalSet;
  readonly filters: string;
  readonly factory: FactoryVersion;
  readonly cases: number;
  readonly graded: number;
  readonly infra: InfraCounts;
  readonly metrics: Partial<Record<Metric, number | null>>;
};

type Metric = Exclude<
  Column,
  | "date"
  | "set"
  | "filters"
  | "commit"
  | "dirtyHash"
  | "stageModel"
  | "judgeModel"
  | "cases"
  | "graded"
  | "infraRateLimit"
  | "infraHarness"
  | "infraJudge"
>;

type Headline = { readonly metric: Metric; readonly label: string; readonly kind: "rate" | "dollars" | "count" | "ms" };

const COST: Headline[] = [
  { metric: "totalDollars", label: "total $", kind: "dollars" },
  { metric: "medianDollars", label: "median $ per case", kind: "dollars" },
  { metric: "totalTokens", label: "total tokens", kind: "count" },
  { metric: "medianTokens", label: "median tokens per case", kind: "count" },
  { metric: "totalLatencyMs", label: "total agent time", kind: "ms" },
  { metric: "medianLatencyMs", label: "median agent time", kind: "ms" },
];

/** Each set's headline metrics, in the order the summary prints them. */
export const HEADLINES: Record<EvalSet, Headline[]> = {
  implement: [
    { metric: "strictPass", label: "strict pass", kind: "rate" },
    { metric: "correct", label: "correct", kind: "rate" },
    { metric: "meetsSpec", label: "meets spec", kind: "rate" },
    ...COST,
  ],
  review: [
    { metric: "recallLogic", label: "recall: logic", kind: "rate" },
    { metric: "recallStandards", label: "recall: standards", kind: "rate" },
    { metric: "recallSpec", label: "recall: spec", kind: "rate" },
    { metric: "recallDocs", label: "recall: docs", kind: "rate" },
    { metric: "verdictAccuracy", label: "verdict accuracy", kind: "rate" },
    { metric: "falseAlarmsPerCleanCase", label: "false alarms per clean case", kind: "count" },
    ...COST,
  ],
};

/** How the filters read in the scoreboard: "all", or e.g. "smoke kind=board-ui". */
export const describeFilter = (filter: CaseFilter = {}): string => {
  const parts = [
    ...(filter.smoke ? ["smoke"] : []),
    ...(filter.cases?.length ? [`case=${filter.cases.join("|")}`] : []),
    ...(filter.provenance?.length ? [`provenance=${filter.provenance.join("|")}`] : []),
    ...(filter.kind?.length ? [`kind=${filter.kind.join("|")}`] : []),
  ];
  return parts.length === 0 ? "all" : parts.join(" ");
};

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? hi : ((sorted[mid - 1] ?? 0) + hi) / 2;
};

const sum = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((a, b) => a + b, 0);

type Costed =
  | { readonly outcome: "error" }
  | { readonly outcome: "pass" | "fail"; readonly trace: TraceResult; readonly timing: { readonly agentMs: number } };

/**
 * The stage's cost and latency over the graded cases (infra errors are out).
 * Dollars and tokens count the cases whose trace could be read; agent time
 * counts every graded case, since it doesn't need a trace. The judge's cost
 * is not the factory's and is left out.
 */
export const costMetrics = (records: readonly Costed[]): Partial<Record<Metric, number | null>> => {
  const graded = records.flatMap((r) => (r.outcome === "error" ? [] : [{ trace: r.trace, agentMs: r.timing.agentMs }]));
  const traced = graded.flatMap((g) => ("error" in g.trace ? [] : [g.trace]));
  const dollars = traced.map((t) => t.dollars);
  const tokens = traced.map((t) => t.tokens.input + t.tokens.cacheWrite5m + t.tokens.cacheWrite1h + t.tokens.cacheRead + t.tokens.output);
  const latency = graded.map((g) => g.agentMs);
  return {
    totalDollars: sum(dollars),
    medianDollars: median(dollars),
    totalTokens: sum(tokens),
    medianTokens: median(tokens),
    totalLatencyMs: sum(latency),
    medianLatencyMs: median(latency),
  };
};

const cellsOf = (row: ScoreRow): Cells => {
  const num = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(Number(n.toFixed(6))));
  const m = row.metrics;
  return {
    date: row.date,
    set: row.set,
    filters: row.filters,
    commit: row.factory.commit,
    dirtyHash: row.factory.dirtyHash ?? "",
    stageModel: row.factory.models.stage,
    judgeModel: row.factory.models.judge,
    cases: String(row.cases),
    graded: String(row.graded),
    infraRateLimit: String(row.infra.rateLimit),
    infraHarness: String(row.infra.harness),
    infraJudge: String(row.infra.judge),
    strictPass: num(m.strictPass),
    correct: num(m.correct),
    meetsSpec: num(m.meetsSpec),
    recallLogic: num(m.recallLogic),
    recallStandards: num(m.recallStandards),
    recallSpec: num(m.recallSpec),
    recallDocs: num(m.recallDocs),
    verdictAccuracy: num(m.verdictAccuracy),
    falseAlarmsPerCleanCase: num(m.falseAlarmsPerCleanCase),
    totalDollars: num(m.totalDollars),
    medianDollars: num(m.medianDollars),
    totalTokens: num(m.totalTokens),
    medianTokens: num(m.medianTokens),
    totalLatencyMs: num(m.totalLatencyMs),
    medianLatencyMs: num(m.medianLatencyMs),
  };
};

const quote = (cell: string) => (/[",\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
const csvLine = (cells: readonly string[]) => `${cells.map(quote).join(",")}\n`;

/** RFC 4180 rows: quoted fields may hold commas, quotes ("") and newlines. */
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
};

/** The scoreboard's rows, as cells by column. A missing file has none. */
export const readScoreboard = (file: string): Cells[] => {
  if (!fs.existsSync(file)) return [];
  const [header, ...rows] = parseCsv(fs.readFileSync(file, "utf8"));
  if (header === undefined) return [];
  if (header.join(",") !== COLUMNS.join(",")) {
    throw new Error(`${file}: its header is not the scoreboard's columns (${COLUMNS.join(",")})`);
  }
  return rows.map((cells, i) => {
    if (cells.length !== COLUMNS.length) {
      throw new Error(`${file}:${i + 2}: ${cells.length} cells, expected ${COLUMNS.length}`);
    }
    return cellsSchema.parse(Object.fromEntries(COLUMNS.map((c, j) => [c, cells[j] ?? ""])));
  });
};

/**
 * Appends the run's row to the scoreboard and returns the summary lines: each
 * headline metric, and its change since the last row of the same set.
 */
export const recordRun = (file: string, row: ScoreRow): string[] => {
  const previous = readScoreboard(file)
    .filter((r) => r.set === row.set)
    .at(-1);
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") === "") fs.writeFileSync(file, csvLine(COLUMNS));
  const cells = cellsOf(row);
  fs.appendFileSync(file, csvLine(COLUMNS.map((c) => cells[c])));
  return summaryLines(row.set, cells, previous);
};

/** Records the run on the scoreboard and logs its summary. */
export const scoreRun = (file: string, row: ScoreRow, log: (line: string) => void) => {
  for (const line of recordRun(file, row)) log(line);
};

const show = (kind: Headline["kind"], n: number): string => {
  switch (kind) {
    case "rate":
      return `${Math.round(n * 100)}%`;
    case "dollars":
      return `$${n.toFixed(2)}`;
    case "count":
      return Number.isInteger(n) ? n.toLocaleString("en-US") : n.toFixed(2);
    case "ms":
      return `${(n / 1000).toFixed(0)}s`;
  }
};

const showChange = (kind: Headline["kind"], d: number): string => {
  const sign = d > 0 ? "+" : d < 0 ? "−" : "±";
  // A rate's change is in percentage points, not a percentage.
  return kind === "rate" ? `${sign}${Math.round(Math.abs(d) * 100)} pts` : `${sign}${show(kind, Math.abs(d))}`;
};

const parsed = (cell: string | undefined): number | null =>
  cell === undefined || cell === "" ? null : Number(cell);

export const summaryLines = (
  set: EvalSet,
  current: Cells,
  previous: Cells | undefined
): string[] => {
  const head = previous
    ? `Since the last ${set} run (${previous.date}, ${previous.filters}, ${previous.commit.slice(0, 7)}${previous.dirtyHash ? "+dirty" : ""}):`
    : `The first ${set} run on the scoreboard: nothing to compare with.`;
  const width = Math.max(...HEADLINES[set].map((h) => h.label.length));
  const lines = HEADLINES[set].map(({ metric, label, kind }) => {
    const now = parsed(current[metric]);
    const before = parsed(previous?.[metric]);
    const value = now === null ? "n/a" : show(kind, now);
    const change = previous === undefined ? "" : now === null || before === null ? "  (no change to show)" : `  (${showChange(kind, now - before)})`;
    return `  ${label.padEnd(width)}  ${value}${change}`;
  });
  return [head, ...lines];
};
