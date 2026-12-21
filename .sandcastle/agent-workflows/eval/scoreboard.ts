import * as fs from "node:fs";
import { z } from "zod/v4";
import type { TraceResult } from "./case-run";
import { totalTokens } from "./prices";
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
  readonly metrics: Metrics;
};

/** A run's metrics, or a group of its cases': null when it couldn't be measured. */
export type Metrics = Partial<Record<Metric, number | null>>;

export type Metric = Exclude<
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

export type Headline = { readonly metric: Metric; readonly label: string; readonly kind: "rate" | "dollars" | "count" | "ms" };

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
    ...(filter.difficulty?.length ? [`difficulty=${filter.difficulty.join("|")}`] : []),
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
export const costMetrics = (records: readonly Costed[]): Metrics => {
  const graded = records.flatMap((r) => (r.outcome === "error" ? [] : [{ trace: r.trace, agentMs: r.timing.agentMs }]));
  const traced = graded.flatMap((g) => ("error" in g.trace ? [] : [g.trace]));
  const dollars = traced.map((t) => t.dollars);
  const tokens = traced.map((t) => totalTokens(t.tokens));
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
export const recordRun = (
  file: string,
  row: ScoreRow
): { lines: string[]; current: Cells; previous: Cells | undefined } => {
  const previous = readScoreboard(file)
    .filter((r) => r.set === row.set)
    .at(-1);
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") === "") fs.writeFileSync(file, csvLine(COLUMNS));
  const cells = cellsOf(row);
  fs.appendFileSync(file, csvLine(COLUMNS.map((c) => cells[c])));
  return { lines: summaryLines(row.set, cells, previous), current: cells, previous };
};

/** Records the run on the scoreboard and logs its summary. */
export const scoreRun = (file: string, row: ScoreRow, log: (line: string) => void) => {
  const recorded = recordRun(file, row);
  for (const line of recorded.lines) log(line);
  return recorded;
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
  // A rate's change is in percentage points, not a percentage.
  const size = kind === "rate" ? `${Math.round(Math.abs(d) * 100)} pts` : show(kind, Math.abs(d));
  const zero = kind === "rate" ? "0 pts" : show(kind, 0);
  // A change too small to show is no change, whatever its sign.
  const sign = size === zero ? "±" : d > 0 ? "+" : "−";
  return `${sign}${size}`;
};

const parsed = (cell: string | undefined): number | null =>
  cell === undefined || cell === "" ? null : Number(cell);

/** A metric as shown: "n/a" when it wasn't measured. */
export const showValue = (kind: Headline["kind"], n: number | null | undefined): string =>
  n === null || n === undefined ? "n/a" : show(kind, n);

/** Which run the comparison is against, in a few words. */
export const describeRun = (cells: Cells): string =>
  `${cells.date}, ${cells.filters}, ${cells.commit.slice(0, 7)}${cells.dirtyHash ? "+dirty" : ""}`;

/**
 * Each headline metric of a run, shown, with its change since the previous
 * run of the set: null when there is no previous run.
 */
export const headlines = (
  set: EvalSet,
  current: Cells,
  previous: Cells | undefined
): { readonly label: string; readonly value: string; readonly change: string | null }[] =>
  HEADLINES[set].map(({ metric, label, kind }) => {
    const now = parsed(current[metric]);
    const before = parsed(previous?.[metric]);
    const change =
      previous === undefined ? null : now === null || before === null ? "no change to show" : showChange(kind, now - before);
    return { label, value: showValue(kind, now), change };
  });

export const summaryLines = (set: EvalSet, current: Cells, previous: Cells | undefined): string[] => {
  const head = previous
    ? `Since the last ${set} run (${describeRun(previous)}):`
    : `The first ${set} run on the scoreboard: nothing to compare with.`;
  const shown = headlines(set, current, previous);
  const width = Math.max(...shown.map((h) => h.label.length));
  const lines = shown.map(
    ({ label, value, change }) => `  ${label.padEnd(width)}  ${value}${change === null ? "" : `  (${change})`}`
  );
  return [head, ...lines];
};
