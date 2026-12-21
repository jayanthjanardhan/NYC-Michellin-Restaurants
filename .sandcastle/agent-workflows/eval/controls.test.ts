import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import type { Difficulty } from "./cases";
import {
  applyFilter,
  type CaseFilter,
  classifyError,
  factoryVersion,
  mapLimit,
  NoCasesMatch,
  UnknownCase,
} from "./controls";
import { type FakeTurn, fakeAgent, ioDirFromPrompt } from "./fake-agent";
import { CHECKLIST, FAKE_MODELS, git, type ImplementFixture, makeImplementEvals, REPO } from "./fixture";
import { must } from "./proc";
import { runImplementSet } from "./run";

// Run controls: concurrency, filters, infra errors and the factory stamp.

process.env.UV_OFFLINE = "1";

const judgeSaysYes = () => ({
  result: `<verdict>${JSON.stringify({ items: CHECKLIST.map((_, i) => ({ n: i + 1, met: true, reason: "Yes." })) })}</verdict>`,
});

/** The case a stage prompt belongs to. */
const caseOf = (prompt: string) => path.basename(path.dirname(ioDirFromPrompt(prompt)));

const runSet = async (
  cases: Record<string, ImplementFixture>,
  script: (caseId: string) => string | FakeTurn,
  filter?: CaseFilter
) => {
  const evalsDir = makeImplementEvals(cases);
  return runImplementSet({
    sourceRepo: REPO,
    evalsDir,
    runsDir: path.join(evalsDir, "runs"),
    agent: fakeAgent((prompt) => script(caseOf(prompt))),
    judge: fakeAgent(judgeSaysYes, { name: "fake-judge" }),
    log: () => {},
    projectsDir: path.join(evalsDir, "claude-projects"),
    filter,
    models: FAKE_MODELS,
  });
};

const sample: { id: string; provenance: string; kind: string; difficulty?: Difficulty; smoke: boolean }[] = [
  { id: "a", provenance: "history", kind: "data-yaml", difficulty: "easy", smoke: true },
  { id: "b", provenance: "synthetic", kind: "data-yaml", difficulty: "hard", smoke: false },
  { id: "c", provenance: "history", kind: "board-ui", difficulty: "hard", smoke: false },
  { id: "d", provenance: "history+planted", kind: "board-ui", smoke: true },
];
const ids = (filter: CaseFilter) => applyFilter(sample, filter).map((c) => c.id);

describe("eval run controls", () => {
  test("mapLimit runs at most four at once, and keeps the items' order", async () => {
    let active = 0;
    let most = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7, 8, 9], 4, async (n) => {
      active++;
      most = Math.max(most, active);
      await new Promise((resolve) => setTimeout(resolve, 10 * (10 - n)));
      active--;
      return n * 2;
    });
    assert.equal(most, 4);
    assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14, 16, 18]);
  });

  test("no more than four cases run at once", async () => {
    const markers = fs.mkdtempSync(path.join(os.tmpdir(), "eval-concurrency-"));
    const counts = path.join(markers, "counts");
    fs.mkdirSync(path.join(markers, "live"));
    const cases = Object.fromEntries(["c1", "c2", "c3", "c4", "c5", "c6"].map((id) => [id, {}]));
    const { records } = await runSet(cases, (id) =>
      [
        `touch "${markers}/live/${id}"`,
        `ls "${markers}/live" | wc -l >> "${counts}"`,
        "sleep 2",
        `ls "${markers}/live" | wc -l >> "${counts}"`,
        `rm "${markers}/live/${id}"`,
      ].join("\n")
    );
    assert.deepEqual(
      records.map((r) => r.caseId),
      ["c1", "c2", "c3", "c4", "c5", "c6"]
    );
    const seen = fs.readFileSync(counts, "utf8").trim().split("\n").map(Number);
    assert.ok(Math.max(...seen) <= 4, `at most four at once, saw ${Math.max(...seen)}`);
    assert.ok(Math.max(...seen) >= 2, "cases do run side by side");
  });

  test("each filter selects exactly the matching cases", () => {
    assert.deepEqual(ids({}), ["a", "b", "c", "d"]);
    assert.deepEqual(ids({ cases: ["b", "d"] }), ["b", "d"]);
    assert.deepEqual(ids({ provenance: ["history"] }), ["a", "c"]);
    assert.deepEqual(ids({ provenance: ["synthetic", "history+planted"] }), ["b", "d"]);
    assert.deepEqual(ids({ kind: ["board-ui"] }), ["c", "d"]);
    assert.deepEqual(ids({ smoke: true }), ["a", "d"]);
    assert.deepEqual(ids({ smoke: false }), ["a", "b", "c", "d"]);
    assert.deepEqual(ids({ kind: ["board-ui"], provenance: ["history"] }), ["c"]);
    assert.deepEqual(ids({ difficulty: ["hard"] }), ["b", "c"]);
    assert.deepEqual(ids({ difficulty: ["easy", "hard"] }), ["a", "b", "c"], "a case with no difficulty matches no --difficulty");
    assert.deepEqual(ids({ difficulty: ["hard"], kind: ["board-ui"] }), ["c"]);
    assert.throws(() => ids({ difficulty: ["medium"] }), /No case has difficulty medium/);
    assert.throws(() => ids({ cases: ["a", "zz"] }), UnknownCase);
    assert.throws(() => ids({ kind: ["board-ui", "bord-ui"] }), /No case has kind bord-ui/, "a typo is never dropped");
    assert.throws(() => ids({ provenance: ["history", "history+planted", "synthetic"], kind: ["nope"] }), NoCasesMatch);
    assert.throws(() => ids({ kind: ["data-yaml"], smoke: true, provenance: ["synthetic"] }), NoCasesMatch);
  });

  test("--smoke runs only the smoke members", async () => {
    const { records } = await runSet({ quick: { meta: { smoke: true } }, slow: {} }, () => "true", { smoke: true });
    assert.deepEqual(
      records.map((r) => r.caseId),
      ["quick"]
    );
  });

  test("a rate limit is an infra error: out of every rate, counted in the summary", async () => {
    const { records, summary, runDir } = await runSet({ limited: {}, fine: {} }, (id) =>
      id === "limited"
        ? `echo 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error"}}' >&2\nexit 1`
        : "true"
    );
    const limited = records.find((r) => r.caseId === "limited");
    assert.equal(limited?.outcome, "error");
    if (limited?.outcome !== "error") return;
    assert.equal(limited.infra, "rate-limit", limited.error);
    assert.deepEqual(summary.infra, { rateLimit: 1, harness: 0, judge: 0 });
    assert.deepEqual(summary.rates.strictPass, { n: 0, total: 1, rate: 0 }, "only the graded case is in the rate");
    assert.equal(summary.rates.correct.total, 1);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, "summary.json"), "utf8")).infra, summary.infra);
  });

  test("a harness failure is an infra error too", async () => {
    const { records, summary } = await runSet({ gone: { meta: { baseCommit: "0000000" } } }, () => "true");
    assert.equal(records[0]?.outcome, "error");
    assert.deepEqual(summary.infra, { rateLimit: 0, harness: 1, judge: 0 });
    assert.equal(summary.rates.strictPass.total, 0);
    assert.equal(summary.rates.strictPass.rate, null);
  });

  test("a judge failure is its own infra error: out of every rate, correct included, and flagged to rerun", async () => {
    const evalsDir = makeImplementEvals({ unjudged: {}, fine: {} });
    const lines: string[] = [];
    const { records, summary, runDir } = await runImplementSet({
      sourceRepo: REPO,
      evalsDir,
      runsDir: path.join(evalsDir, "runs"),
      agent: fakeAgent(() => "true"),
      // The judge answers every case but one with nothing it can read.
      judge: fakeAgent((prompt) => (prompt.includes("unjudged") ? { result: "no verdict" } : judgeSaysYes()), { name: "fake-judge" }),
      log: (line) => lines.push(line),
      projectsDir: path.join(evalsDir, "claude-projects"),
      models: FAKE_MODELS,
    });
    const unjudged = records.find((r) => r.caseId === "unjudged");
    assert.equal(unjudged?.outcome, "error");
    if (unjudged?.outcome !== "error") return;
    assert.equal(unjudged.infra, "judge");
    assert.notEqual(unjudged.correct, undefined, "its tests ran, for the record");
    assert.deepEqual(summary.infra, { rateLimit: 0, harness: 0, judge: 1 });
    assert.equal(summary.rates.correct.total, 1, "correct leaves it out though its tests ran");
    assert.equal(summary.rates.strictPass.total, 1);
    assert.deepEqual(summary.judgeFailed, ["unjudged"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, "summary.json"), "utf8")).judgeFailed, ["unjudged"]);
    assert.ok(
      lines.some((l) => /⚠ The judge failed on 1 case, left out of every score: unjudged\. Rerun with --case unjudged/.test(l)),
      lines.join("\n")
    );
  });

  test("classifyError tells the API's limits from everything else", () => {
    for (const message of ["429 Too Many Requests", "rate_limit_error", "Overloaded", "Claude usage limit reached"]) {
      assert.equal(classifyError(message), "rate-limit", message);
    }
    assert.equal(classifyError("git archive failed"), "harness");
  });

  test("every record and the summary carry the factory version", async () => {
    const { records, summary } = await runSet({ stamped: {} }, () => "true");
    const factory = records[0]?.factory;
    assert.equal(factory?.commit, git("rev-parse", "HEAD").trim());
    assert.deepEqual(factory?.models, FAKE_MODELS, "the models the caller named with its agents");
    assert.deepEqual(summary.factory, factory);
  });

  test("editing a prompt without committing changes the dirty hash", () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "eval-factory-"));
    const g = (...args: string[]) => must("git", args, { cwd: repo });
    const prompt = path.join(repo, ".sandcastle", "agent-workflows", "implement", "prompt.md");
    fs.mkdirSync(path.dirname(prompt), { recursive: true });
    fs.writeFileSync(prompt, "Do the ticket.\n");
    fs.writeFileSync(path.join(repo, "README.md"), "hi\n");
    g("init", "--quiet");
    g("add", "--all");
    g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "-m", "base");
    const models = { stage: "s", judge: "j" };
    const hash = () => factoryVersion(repo, models).dirtyHash;

    assert.equal(hash(), null, "a clean factory has no dirty hash");
    fs.writeFileSync(path.join(repo, "README.md"), "changed\n");
    assert.equal(hash(), null, "edits outside the factory don't count");
    fs.writeFileSync(prompt, "Do the ticket well.\n");
    const edited = hash();
    assert.match(edited ?? "", /^[0-9a-f]{64}$/);
    fs.writeFileSync(prompt, "Do the ticket very well.\n");
    assert.notEqual(hash(), edited, "a different edit, a different hash");
    fs.writeFileSync(prompt, "Do the ticket well.\n");
    assert.equal(hash(), edited, "the same edit, the same hash");
    fs.writeFileSync(path.join(path.dirname(prompt), "new.md"), "A new file.\n");
    assert.notEqual(hash(), edited, "a new, untracked file counts");
  });
});
