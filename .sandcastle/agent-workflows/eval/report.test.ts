import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, test } from "node:test";
import { fakeAgent } from "./fake-agent";
import { CHECKLIST, FAKE_MODELS, type ImplementFixture, makeImplementEvals, REPO } from "./fixture";
import { embeddedRecords, REPORT_FILE, SCRIPT } from "./report";
import { runImplementSet } from "./run";

// The run's report.html: rendered offline from the run's records.

process.env.UV_OFFLINE = "1";

const commit = 'git add --all && git commit --quiet --no-verify -m "fake agent"';

const verdict = (met: boolean) =>
  `<verdict>${JSON.stringify({ items: CHECKLIST.map((_, i) => ({ n: i + 1, met, reason: met ? "The diff does it." : "It doesn't." })) })}</verdict>`;

const runSet = async (evalsDir: string, fixes: (caseId: string) => boolean, judgeFailsOn = "") => {
  const patchOf = (id: string) => path.join(evalsDir, "implement", id, "reference.patch");
  const caseOf = (prompt: string) => {
    const match = /cases\/([^/]+)\/io\/ticket\.md/.exec(prompt);
    if (!match?.[1]) throw new Error("no case in the prompt");
    return match[1];
  };
  const run = await runImplementSet({
    sourceRepo: REPO,
    evalsDir,
    runsDir: path.join(evalsDir, "runs"),
    agent: fakeAgent((prompt) => {
      const id = caseOf(prompt);
      return fixes(id) ? `git apply "${patchOf(id)}"\n${commit}` : "true";
    }),
    judge: fakeAgent((prompt) => ({ result: judgeFailsOn && prompt.includes(judgeFailsOn) ? "no verdict" : verdict(true) }), { name: "fake-judge" }),
    log: () => {},
    projectsDir: path.join(evalsDir, "claude-projects"),
    models: FAKE_MODELS,
  });
  return { ...run, html: fs.readFileSync(path.join(run.runDir, REPORT_FILE), "utf8") };
};

const cases: Record<string, ImplementFixture> = {
  fixed: { meta: { kind: "data-yaml", provenance: "history", difficulty: "easy" } },
  missed: { meta: { kind: "board-ui", provenance: "synthetic", difficulty: "hard" } },
};

// ---- A stand-in DOM, just big enough for the report's script, built from the
// report's own table markup.

type Fake = {
  attrs: Map<string, string>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};
const element = (attrText: string): Fake => {
  const attrs = new Map([...attrText.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1] ?? "", (m[2] ?? "").replaceAll("&amp;", "&")]));
  return {
    attrs,
    getAttribute: (name) => attrs.get(name) ?? null,
    setAttribute: (name, value) => void attrs.set(name, value),
    removeAttribute: (name) => void attrs.delete(name),
  };
};

const fakeDocument = (html: string) => {
  const table = /<table id="cases">([\s\S]*?)<\/table>/.exec(html)?.[1] ?? "";
  const handlers = new Map<object, () => void>();
  const listen = <T extends object>(el: T) =>
    Object.assign(el, { addEventListener: (_: string, f: () => void) => void handlers.set(el, f) });
  const rows = [...table.matchAll(/<tr (data-provenance[^>]*)>([\s\S]*?)<\/tr>/g)].map((m) => {
    const row = element(m[1] ?? "");
    const cells = [...(m[2] ?? "").matchAll(/<td ([^>]*)>/g)].map((c) => element(c[1] ?? ""));
    return Object.assign(row, { querySelectorAll: () => cells });
  });
  const buttons = [...table.matchAll(/<button ([^>]*)>([^<]*)<\/button>/g)].map((m) =>
    listen(Object.assign(element(m[1] ?? ""), { label: m[2] ?? "" }))
  );
  const selects = [...html.matchAll(/<select (data-filter="[^"]*")>/g)].map((m) =>
    listen(Object.assign(element(m[1] ?? ""), { value: "" }))
  );
  const body = {
    children: rows,
    querySelectorAll: () => body.children,
    appendChild: (row: (typeof rows)[number]) => {
      body.children = [...body.children.filter((r) => r !== row), row];
    },
  };
  const document = {
    querySelector: () => body,
    querySelectorAll: (selector: string) => (selector.includes("button") ? buttons : selects),
  };
  new Function("document", SCRIPT)(document);
  const fire = (el: object) => handlers.get(el)?.();
  return {
    order: () => body.children.map((r) => r.querySelectorAll()[0]?.getAttribute("data-sort")),
    visible: () => body.children.filter((r) => !r.attrs.has("hidden")).map((r) => r.querySelectorAll()[0]?.getAttribute("data-sort")),
    sortBy: (label: string) => {
      const button = buttons.find((b) => b.label === label);
      if (!button) throw new Error(`no column ${label}`);
      fire(button);
    },
    filter: (by: string, value: string) => {
      const select = selects.find((s) => s.getAttribute("data-filter") === by);
      if (!select) throw new Error(`no filter ${by}`);
      select.value = value;
      fire(select);
    },
  };
};

describe("eval report", () => {
  test("every run writes a report.html that fetches nothing and embeds exactly the run's records", async () => {
    const evalsDir = makeImplementEvals(cases);
    const { html, runDir, records } = await runSet(evalsDir, (id) => id === "fixed");
    assert.doesNotMatch(html, /<link\b|<script[^>]*\bsrc=|<img\b|\bsrc="http|href="https?:|@import|url\(/i, "nothing is fetched");
    const files = records.map((r) => JSON.parse(fs.readFileSync(path.join(runDir, `${r.caseId}.json`), "utf8")));
    assert.deepEqual(embeddedRecords(html), files);
  });

  test("the header, tiles, breakdowns and drill-downs show the run's data", async () => {
    const evalsDir = makeImplementEvals(cases);
    const first = await runSet(evalsDir, () => false);
    assert.match(first.html, /first run/);
    const { html, records } = await runSet(evalsDir, (id) => id === "fixed");
    const factory = records[0]?.factory;
    assert.ok(factory);
    assert.ok(html.includes(factory.commit.slice(0, 12)), "the commit");
    assert.ok(html.includes("fake-stage") && html.includes("fake-judge"), "the models");
    assert.match(html, /2 run, 2 graded/);
    assert.match(html, /<div class="label">strict pass<\/div><div class="value">50%<\/div><div class="change">\+50 pts<\/div>/);
    assert.match(html, /<h3>By difficulty<\/h3>[\s\S]*?<th scope="row">easy<\/th><td>1<\/td><td>100%<\/td>[\s\S]*?<th scope="row">hard<\/th><td>1<\/td><td>0%<\/td>/);
    assert.match(html, /<h3>By provenance<\/h3>[\s\S]*?<th scope="row">history<\/th><td>1<\/td><td>100%<\/td>/);
    assert.match(html, /<h3>By kind<\/h3>[\s\S]*?<th scope="row">board-ui<\/th><td>1<\/td><td>0%<\/td>/);
    const fixed = /<article id="case-fixed">([\s\S]*?)<\/article>/.exec(html)?.[1] ?? "";
    assert.match(fixed, /Joo Ok has no way to book it/, "the ticket");
    assert.match(fixed, /diff --git a\/restaurants\.yaml/, "the agent's diff");
    assert.match(fixed, /hidden-test output[\s\S]*passed/, "the hidden-test output");
    assert.match(fixed, /Joo Ok is an Offline Restaurant, not a Resy one\.<\/strong><br><span class="reason">The diff does it\./, "each checklist item");
  });

  test("the header flags the cases whose judge failed", async () => {
    const { html } = await runSet(makeImplementEvals(cases), () => false, "missed");
    assert.match(html, /infra errors<\/dt><dd>1 \(0 rate limit, 0 harness, 1 judge\)/);
    assert.match(html, /<p class="warning error">⚠ The judge failed on 1 case, left out of every score: missed\. Rerun with --case missed<\/p>/);
  });

  test("the case table sorts by each column and filters by provenance, kind and result", async () => {
    const evalsDir = makeImplementEvals({
      a: { meta: { kind: "data-yaml", provenance: "history" } },
      b: { meta: { kind: "board-ui", provenance: "synthetic" } },
      c: { meta: { kind: "data-yaml", provenance: "synthetic" } },
    });
    const { html } = await runSet(evalsDir, (id) => id !== "b");
    const dom = fakeDocument(html);
    assert.deepEqual(dom.order(), ["a", "b", "c"]);
    for (const column of ["case", "result", "provenance", "kind", "dollars", "tokens", "latency", "turns", "tool errors", "Resy"]) {
      dom.sortBy(column);
      assert.equal(dom.order().length, 3, column);
    }
    dom.sortBy("case");
    dom.sortBy("case");
    assert.deepEqual(dom.order(), ["c", "b", "a"], "a second click reverses");
    dom.sortBy("result");
    assert.deepEqual(dom.order(), ["b", "c", "a"], "fail sorts before pass; ties keep their order");
    dom.sortBy("provenance");
    assert.equal(dom.order()[0], "a", "history before synthetic");
    dom.sortBy("latency");
    assert.equal(dom.order().length, 3);

    dom.filter("provenance", "synthetic");
    assert.deepEqual(dom.visible().sort(), ["b", "c"]);
    dom.filter("kind", "data-yaml");
    assert.deepEqual(dom.visible(), ["c"]);
    dom.filter("provenance", "");
    dom.filter("kind", "");
    dom.filter("result", "fail");
    assert.deepEqual(dom.visible(), ["b"]);
  });
});
