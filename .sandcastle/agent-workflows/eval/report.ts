import * as fs from "node:fs";
import * as path from "node:path";
import type { TraceResult } from "./case-run";
import { flagJudgeFailures, infraTotal, judgeFailures } from "./controls";
import { totalTokens } from "./prices";
import type { ReviewRecord } from "./review-run";
import type { ImplementRecord } from "./run";
import { readCaseTimelines, type SessionTimeline } from "./timeline";
import { type Cells, HEADLINES, headlines, type Metrics, type ScoreRow, describeRun, showValue } from "./scoreboard";

// One report.html per run: the owner opens it in a browser, offline. Every
// part is rendered here, into static HTML; the small inline script only sorts
// and filters the case table. The run's records are embedded as JSON too, so
// the report carries its own data.

export const REPORT_FILE = "report.html";

type AnyRecord = ImplementRecord | ReviewRecord;

export type ReportInput<R extends AnyRecord> = {
  readonly runDir: string;
  readonly row: ScoreRow;
  /** The run's scoreboard row, and the previous one of its set. */
  readonly current: Cells;
  readonly previous: Cells | undefined;
  readonly records: readonly R[];
  /** The set's headline metrics over any group of its records. */
  readonly metricsOf: (records: readonly R[]) => Metrics;
};

/** Writes report.html into the run folder and returns its path. */
export const writeReport = <R extends AnyRecord>(input: ReportInput<R>): string => {
  const file = path.join(input.runDir, REPORT_FILE);
  fs.writeFileSync(file, renderReport(input));
  return file;
};

/** The records a report embeds, as it embeds them. */
export const embeddedRecords = (html: string): unknown => {
  const match = /<script type="application\/json" id="eval-records">([\s\S]*?)<\/script>/.exec(html);
  if (!match?.[1]) throw new Error("The report embeds no records");
  return JSON.parse(match[1]);
};

const esc = (s: string): string =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** JSON that can sit inside a <script> element. */
const scriptJson = (value: unknown): string =>
  JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");

const readIf = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

const traced = (trace: TraceResult | undefined) => (trace === undefined || "error" in trace ? undefined : trace);

const text = (sort: string, shown: string, className = "") =>
  `<td data-sort="${esc(sort)}"${className ? ` class="${esc(className)}"` : ""}>${shown}</td>`;

const num = (n: number | undefined, shown: (n: number) => string) =>
  n === undefined ? `<td data-sort="">–</td>` : `<td data-sort="${n}">${esc(shown(n))}</td>`;

const tokensOf = (r: AnyRecord): number | undefined => {
  const t = traced(r.trace);
  return t ? totalTokens(t.tokens) : undefined;
};

const resultOf = (r: AnyRecord): string => (r.outcome === "error" ? `error (${r.infra})` : r.outcome);

export const renderReport = <R extends AnyRecord>({ row, current, previous, records, metricsOf }: ReportInput<R>): string => {
  const { set, factory } = row;
  const tiles = headlines(set, current, previous)
    .map(
      (h) => `<div class="tile"><div class="label">${esc(h.label)}</div><div class="value">${esc(h.value)}</div>` +
        `<div class="change">${h.change === null ? "first run" : esc(h.change)}</div></div>`
    )
    .join("");

  const breakdown = (by: "provenance" | "kind" | "difficulty") => {
    // Easiest first for difficulty; a record without one (an older run, or a
    // Review case with none) is grouped as "unrated".
    const groupOf = (r: R) => r[by] ?? "unrated";
    const order = ["easy", "medium", "hard", "unrated"];
    const groups = [...new Set(records.map(groupOf))].sort((a, b) =>
      by === "difficulty" ? order.indexOf(a) - order.indexOf(b) : a < b ? -1 : a > b ? 1 : 0
    );
    const head = HEADLINES[set].map((h) => `<th>${esc(h.label)}</th>`).join("");
    const rows = groups
      .map((group) => {
        const inGroup = records.filter((r) => groupOf(r) === group);
        const metrics = metricsOf(inGroup);
        const cells = HEADLINES[set].map((h) => `<td>${esc(showValue(h.kind, metrics[h.metric]))}</td>`).join("");
        return `<tr><th scope="row">${esc(group)}</th><td>${inGroup.length}</td>${cells}</tr>`;
      })
      .join("");
    return `<h3>By ${by}</h3><div class="scroll"><table class="breakdown"><thead><tr><th>${by}</th><th>cases</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  };

  const options = (values: readonly string[]) =>
    [...new Set(values)].sort().map((v) => `<option>${esc(v)}</option>`).join("");

  // The case table's columns: each one's header, whether it sorts as a
  // number, and its cell. One list, so a column can't come out of step.
  const columns: { label: string; numeric: boolean; cell: (r: R) => string }[] = [
    { label: "case", numeric: false, cell: (r) => text(r.caseId, `<a href="#case-${esc(r.caseId)}">${esc(r.caseId)}</a>`) },
    { label: "result", numeric: false, cell: (r) => text(resultOf(r), esc(resultOf(r)), r.outcome) },
    { label: "provenance", numeric: false, cell: (r) => text(r.provenance, esc(r.provenance)) },
    { label: "kind", numeric: false, cell: (r) => text(r.kind, esc(r.kind)) },
    { label: "dollars", numeric: true, cell: (r) => num(traced(r.trace)?.dollars, (n) => `$${n.toFixed(2)}`) },
    { label: "tokens", numeric: true, cell: (r) => num(tokensOf(r), (n) => n.toLocaleString("en-US")) },
    { label: "latency", numeric: true, cell: (r) => num(r.outcome === "error" ? undefined : r.timing.agentMs, (n) => `${(n / 1000).toFixed(0)}s`) },
    { label: "turns", numeric: true, cell: (r) => num(traced(r.trace)?.turns, String) },
    { label: "tool errors", numeric: true, cell: (r) => num(traced(r.trace)?.toolErrors, String) },
    {
      label: "Resy",
      numeric: true,
      cell: (r) => {
        const n = r.resyViolations.length;
        return `<td data-sort="${n}" class="${n > 0 ? "error" : ""}">${n > 0 ? `✗ ${n}` : "✓"}</td>`;
      },
    },
  ];
  const caseRows = records
    .map(
      (r) =>
        `<tr data-provenance="${esc(r.provenance)}" data-kind="${esc(r.kind)}" data-result="${esc(r.outcome)}">` +
        columns.map((c) => c.cell(r)).join("") +
        `</tr>`
    )
    .join("");
  const header = columns
    .map((c, i) => `<th><button type="button" data-col="${i}" data-numeric="${c.numeric}">${esc(c.label)}</button></th>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`${set} eval · ${row.date}`)}</title>
<style>${CSS}</style>
</head>
<body>
<header>
  <h1>${esc(set === "implement" ? "Implement" : "Review")} eval</h1>
  <dl class="meta">
    <div><dt>date</dt><dd>${esc(row.date)}</dd></div>
    <div><dt>commit</dt><dd><code>${esc(factory.commit.slice(0, 12))}</code></dd></div>
    <div><dt>uncommitted</dt><dd>${factory.dirtyHash ? `<code>${esc(factory.dirtyHash.slice(0, 12))}</code>` : "none"}</dd></div>
    <div><dt>models</dt><dd>${esc(factory.models.stage)} · judge ${esc(factory.models.judge)}</dd></div>
    <div><dt>filters</dt><dd>${esc(row.filters)}</dd></div>
    <div><dt>cases</dt><dd>${row.cases} run, ${row.graded} graded</dd></div>
    <div><dt>infra errors</dt><dd>${infraTotal(row.infra)} (${row.infra.rateLimit} rate limit, ${row.infra.harness} harness, ${row.infra.judge} judge)</dd></div>
  </dl>
  ${flagJudgeFailures(judgeFailures(records)).map((line) => `<p class="warning error">${esc(line)}</p>`).join("")}
  <p class="compared">${previous ? `Changes are since the last ${esc(set)} run: ${esc(describeRun(previous))}.` : `The first ${esc(set)} run on the scoreboard: nothing to compare with.`}</p>
</header>
<main>
<section><h2>Headlines</h2><div class="tiles">${tiles}</div></section>
<section><h2>Breakdowns</h2>${breakdown("difficulty")}${breakdown("provenance")}${breakdown("kind")}</section>
<section>
  <h2>Cases</h2>
  <div class="filters">
    <label>provenance <select data-filter="provenance"><option value="">all</option>${options(records.map((r) => r.provenance))}</select></label>
    <label>kind <select data-filter="kind"><option value="">all</option>${options(records.map((r) => r.kind))}</select></label>
    <label>result <select data-filter="result"><option value="">all</option>${options(records.map((r) => r.outcome))}</select></label>
  </div>
  <div class="scroll"><table id="cases"><thead><tr>${header}</tr></thead><tbody>${caseRows}</tbody></table></div>
</section>
<section><h2>Each case</h2>${records.map(drillDown).join("")}</section>
</main>
<script type="application/json" id="eval-records">${scriptJson(records)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
};

const block = (title: string, text: string | null, open = false): string =>
  text === null || text === ""
    ? ""
    : `<details${open ? " open" : ""}><summary>${esc(title)}</summary><pre>${esc(text)}</pre></details>`;

const mark = (ok: boolean) => (ok ? `<span class="pass">✓</span>` : `<span class="fail">✗</span>`);

const drillDown = (r: AnyRecord): string => {
  const io = path.join(r.workspace, "io");
  const parts: string[] = [];
  if (r.outcome === "error") parts.push(`<p class="error">${esc(r.error)}</p>`);
  if (r.set === "implement") {
    parts.push(block("ticket", readIf(path.join(io, "ticket.md"))));
    const diff = readIf(path.join(r.workspace, "change.diff"));
    parts.push(
      diff === null
        ? `<p class="sub">No diff: the case stopped before the agent's change was taken.</p>`
        : diff === ""
          ? `<p class="sub">The agent changed nothing.</p>`
          : block("the agent's diff", diff)
    );
    if (r.grade) {
      parts.push(
        `<p>hidden tests ${mark(r.grade.hiddenTests.passed)} · suite ${mark(r.grade.suite.passed)} · ruff ${mark(r.grade.lint.passed)}</p>`
      );
      parts.push(block("hidden-test output", r.grade.hiddenTests.output));
    }
    if (r.outcome !== "error") {
      const items = r.judge.checklist
        .map((c) => `<li>${mark(c.met)} <strong>${esc(c.item)}</strong><br><span class="reason">${esc(c.reason)}</span></li>`)
        .join("");
      parts.push(`<h4>Spec checklist</h4><ul class="checklist">${items}</ul>`);
    }
  } else {
    parts.push(block("the PR's spec", readIf(path.join(io, "review-spec.md"))));
    parts.push(block("the PR", readIf(path.join(r.workspace, "pr.patch"))));
    parts.push(block("the review's verdict", readIf(path.join(io, "review-verdict.md"))));
    if (r.verdict !== undefined) {
      const expected = r.expectedVerdict === undefined ? "" : `, expected ${esc(r.expectedVerdict)} ${mark(r.verdictCorrect === true)}`;
      parts.push(`<p>verdict <strong>${esc(r.verdict)}</strong>${expected}</p>`);
    }
    if (r.outcome !== "error") {
      const defects = r.defects
        .map(
          (d) =>
            `<li>${d.found ? `<span class="pass">found</span>` : `<span class="fail">missed</span>`} ` +
            `<code>${esc(d.file)}:${d.line}</code> ${esc(d.category)}, ${esc(d.severity)}: ${esc(d.description)}` +
            (d.matchedComment
              ? `<blockquote><code>${esc(d.matchedComment.path)}:${d.matchedComment.line}</code> ${esc(d.matchedComment.body)}</blockquote>`
              : "") +
            `<br><span class="reason">${esc(d.reason)}</span></li>`
        )
        .join("");
      if (defects !== "") parts.push(`<h4>Known defects</h4><ul class="checklist">${defects}</ul>`);
      const flags = r.flags
        .map((f) => `<li>${f.valid ? `<span class="fail">valid</span>` : `<span class="pass">false alarm</span>`} ${esc(f.finding)}<br><span class="reason">${esc(f.reason)}</span></li>`)
        .join("");
      if (flags !== "") parts.push(`<h4>The review's findings on a clean case</h4><ul class="checklist">${flags}</ul>`);
    }
  }
  parts.push(sessionsOf(r));
  return `<article id="case-${esc(r.caseId)}"><h3>${esc(r.caseId)} <span class="${esc(r.outcome)}">${esc(resultOf(r))}</span></h3>` +
    `<p class="sub">${esc(r.provenance)} · ${esc(r.kind)} · base <code>${esc(r.baseCommit.slice(0, 7))}</code></p>${parts.join("")}</article>`;
};

const showSeconds = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)}s`);
const showCount = (n: number) => n.toLocaleString("en-US");

const KIND_LABEL: Record<SessionTimeline["kind"], string> = {
  session: "session",
  extraction: "extraction pass",
  subagent: "sub-agent",
  resumed: "resumed",
};

/** One session, expandable into its turns; sub-agents nest under their calls. */
const renderSession = (s: SessionTimeline): string => {
  const turns = s.turns
    .map((t) => {
      const calls = t.calls
        .map(
          (c) =>
            `<div class="call${c.isError ? " error" : ""}"><code class="tool">${esc(c.name)}</code> <code>${esc(c.input)}</code>` +
            (c.result === null ? "" : `<pre class="result">${esc(c.result)}</pre>`) +
            c.subagents.map(renderSession).join("") +
            `</div>`
        )
        .join("");
      const said = t.text === "" ? "" : `<div class="said">${esc(t.text)}</div>`;
      return `<li><span class="turn-meta">model ${showSeconds(t.ms)} · ${showCount(t.tokens)} tokens</span>${said}${calls}</li>`;
    })
    .join("");
  const label = `${KIND_LABEL[s.kind]}${s.description ? `: ${s.description}` : ""}`;
  return (
    `<details class="session"><summary>${esc(label)} <code>${esc(s.sessionId.slice(0, 12))}</code> · ` +
    `${s.turns.length} turns · ${showCount(s.tokens)} tokens · model ${showSeconds(s.modelMs)} of ${showSeconds(s.elapsedMs)} elapsed · ` +
    `<a href="${esc(s.file)}">raw file</a>${s.problem ? ` · <span class="error">${esc(s.problem)}</span>` : ""}</summary>` +
    `<ol class="timeline">${turns}</ol></details>`
  );
};

/** The case's sessions: the stage's, then the judge's. */
const sessionsOf = (r: AnyRecord): string => {
  const runDir = path.dirname(path.dirname(r.workspace));
  const part = (title: string, folder: string) => {
    const { sessions, unattached } = readCaseTimelines(r.workspace, folder, runDir);
    if (sessions.length === 0 && unattached.length === 0) return "";
    return `<h4>${esc(title)}</h4>${sessions.map(renderSession).join("")}` +
      (unattached.length > 0 ? `<p class="sub">Sub-agents with no call to nest under:</p>${unattached.map(renderSession).join("")}` : "");
  };
  return part("The stage's sessions", "sessions") + part("The judge's sessions", "judge-sessions");
};

const CSS = `
:root { color-scheme: light dark; --fg: #1d1d1f; --muted: #6e6e73; --bg: #fff; --panel: #f5f5f7; --line: #d2d2d7; --pass: #1a7f37; --fail: #c62828; --accent: #0b57d0; }
@media (prefers-color-scheme: dark) { :root { --fg: #f5f5f7; --muted: #a1a1a6; --bg: #161617; --panel: #222224; --line: #3a3a3c; --pass: #4ac26b; --fail: #ff6b6b; --accent: #7cacf8; } }
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); background: var(--bg); }
header, main { max-width: 1200px; margin: 0 auto; padding: 0 24px; }
header { padding-top: 24px; }
h1 { margin: 0 0 12px; font-size: 24px; }
h2 { margin: 32px 0 12px; font-size: 18px; }
h3 { font-size: 15px; margin: 20px 0 8px; }
h4 { font-size: 13px; margin: 16px 0 6px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.meta { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 0; }
.meta div { display: flex; gap: 6px; }
.meta dt { color: var(--muted); }
.meta dd { margin: 0; }
.compared, .sub, .reason { color: var(--muted); }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
.tile { background: var(--panel); border-radius: 10px; padding: 12px 14px; }
.tile .label { color: var(--muted); font-size: 12px; }
.tile .value { font-size: 24px; font-weight: 600; font-variant-numeric: tabular-nums; }
.tile .change { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
thead th { font-weight: 600; font-size: 12px; color: var(--muted); }
th button { all: unset; cursor: pointer; }
th button:hover, th button:focus-visible { color: var(--fg); text-decoration: underline; }
th button[aria-sort="ascending"]::after { content: " ▲"; }
th button[aria-sort="descending"]::after { content: " ▼"; }
.filters { display: flex; gap: 16px; margin-bottom: 8px; color: var(--muted); }
select { font: inherit; }
a { color: var(--accent); }
.pass { color: var(--pass); }
.fail, .error { color: var(--fail); }
article { border-top: 1px solid var(--line); padding-bottom: 8px; }
details { margin: 6px 0; }
summary { cursor: pointer; color: var(--accent); }
pre { background: var(--panel); padding: 10px 12px; border-radius: 8px; overflow: auto; max-height: 420px; font-size: 12px; }
ul.checklist { list-style: none; padding: 0; }
ul.checklist li { margin: 6px 0; }
details.session { margin: 6px 0; padding-left: 10px; border-left: 2px solid var(--line); }
ol.timeline { margin: 4px 0; padding-left: 20px; }
ol.timeline li { margin: 6px 0; }
.turn-meta { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.said { white-space: pre-wrap; }
.call { margin: 2px 0 2px 8px; }
.call code.tool { font-weight: 600; }
pre.result { max-height: 160px; margin: 2px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
blockquote { margin: 4px 0 4px 16px; padding-left: 10px; border-left: 3px solid var(--line); }
`;

// Sorts the case table by any column (click again to reverse) and filters it
// by provenance, kind and result. It uses only plain DOM calls, so a test can
// run it against a stand-in document.
export const SCRIPT = `
(() => {
  const body = document.querySelector("#cases tbody");
  const rows = () => [...body.querySelectorAll("tr")];
  const buttons = [...document.querySelectorAll("#cases th button")];
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const col = Number(button.getAttribute("data-col"));
      const numeric = button.getAttribute("data-numeric") === "true";
      const dir = button.getAttribute("aria-sort") === "ascending" ? -1 : 1;
      for (const b of buttons) b.removeAttribute("aria-sort");
      button.setAttribute("aria-sort", dir === 1 ? "ascending" : "descending");
      const key = (row) => row.querySelectorAll("td")[col].getAttribute("data-sort");
      const sorted = rows().sort((a, b) => {
        const x = key(a), y = key(b);
        // Unmeasured cells sort last, either way.
        if (x === "" || y === "") return x === y ? 0 : x === "" ? 1 : -1;
        return dir * (numeric ? Number(x) - Number(y) : x.localeCompare(y));
      });
      for (const row of sorted) body.appendChild(row);
    });
  }
  const selects = [...document.querySelectorAll("select[data-filter]")];
  const apply = () => {
    for (const row of rows()) {
      const hide = selects.some(
        (s) => s.value !== "" && row.getAttribute("data-" + s.getAttribute("data-filter")) !== s.value
      );
      if (hide) row.setAttribute("hidden", "");
      else row.removeAttribute("hidden");
    }
  };
  for (const s of selects) s.addEventListener("change", apply);
})();
`;
