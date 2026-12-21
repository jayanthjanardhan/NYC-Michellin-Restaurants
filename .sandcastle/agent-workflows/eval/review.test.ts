import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import { addedLines, type Defect, InvalidCase, loadReviewCases } from "./cases";
import { type FakeTurn, fakeAgent } from "./fake-agent";
import type { LeftComment } from "./judge";
import { FAKE_MODELS } from "./fixture";
import { judgeAgreement, readLabels } from "./labels";
import { embeddedRecords, REPORT_FILE } from "./report";
import { must } from "./proc";
import { type ReviewRecord, readVerdict, runReviewSet } from "./review-run";

// `eval run review` end to end: the real harness and the real Review stage,
// with scripted fakes for the reviewer and the judge. The fixture PR is a
// real fix from this repo's history, 272bac8 (Joo Ok made Offline), reviewed
// at its parent. One case has a planted defect on the PR's booking_url line;
// the other is the same PR, clean.

const REPO = must("git", ["rev-parse", "--show-toplevel"], { cwd: import.meta.dirname }).trim();
const FIX = "272bac8";
process.env.UV_OFFLINE = "1";
const git = (...args: string[]) => must("git", args, { cwd: REPO });

/** restaurants.yaml:116 is Joo Ok's new booking_url, in the PR's diff. */
const DEFECT: Defect = {
  file: "restaurants.yaml",
  line: 116,
  category: "logic",
  severity: "medium",
  description: "The booking_url is a blog post about Joo Ok, not a page that books it.",
};

const makeEvals = (cases: Record<string, readonly Defect[]>, patches: Record<string, string> = {}): string => {
  const evalsDir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-review-test-"));
  for (const [id, defects] of Object.entries(cases)) {
    const dir = path.join(evalsDir, "review", id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "case.json"),
      JSON.stringify({
        id,
        set: "review",
        provenance: defects.length ? "history+planted" : "history",
        kind: "data-yaml",
        difficulty: "easy",
        baseCommit: git("rev-parse", `${FIX}^`).trim(),
        sources: [FIX],
        defects,
      })
    );
    fs.writeFileSync(path.join(dir, "ticket.md"), "# Joo Ok has no way to book it\n\nMake Joo Ok an Offline Restaurant with a way to book it.\n");
    fs.writeFileSync(path.join(dir, "pr.patch"), patches[id] ?? git("diff", `${FIX}^`, FIX));
  }
  return evalsDir;
};

type Reviewer = (caseId: string, ioDir: string) => { readonly verdict: string; readonly comments: LeftComment[]; readonly commands?: string };
type Reading = (caseId: string) => FakeTurn;

const verdictText = (standards: string, spec: string) =>
  `## Standards: ${standards}\nOne line.\n\n## Spec: ${spec}\nOne line.\n\n## Rules this review wanted and could not find\nNone.\n`;

const reading = (answer: { defects: unknown[]; flags: unknown[] }): FakeTurn => ({
  result: `<reading>${JSON.stringify(answer)}</reading>`,
});

const run = async (
  cases: Record<string, readonly Defect[]>,
  reviewer: Reviewer,
  judge: Reading,
  patches: Record<string, string> = {}
) => {
  const evalsDir = makeEvals(cases, patches);
  const caseOf = (text: string) => {
    const id = Object.keys(cases).find((c) => text.includes(`${path.sep}cases${path.sep}${c}${path.sep}`));
    if (!id) throw new Error("no case in the prompt");
    return id;
  };
  return runReviewSet({
    sourceRepo: REPO,
    evalsDir,
    runsDir: path.join(evalsDir, "runs"),
    projectsDir: path.join(evalsDir, "claude-projects"),
    log: () => {},
    agent: fakeAgent((prompt) => {
      const match = /(\S+)\/review-spec\.md/.exec(prompt);
      if (!match?.[1]) throw new Error("The review prompt names no spec");
      const ioDir = match[1];
      const id = caseOf(ioDir);
      const answer = reviewer(id, ioDir);
      fs.writeFileSync(path.join(ioDir, "review-verdict.md"), answer.verdict);
      return { commands: answer.commands ?? "", result: `<comments>${JSON.stringify({ comments: answer.comments })}</comments>` };
    }),
    judge: fakeAgent((prompt) => judge(caseOf(prompt)), { name: "fake-judge" }),
    models: FAKE_MODELS,
  });
};

const graded = (records: readonly ReviewRecord[], id: string) => {
  const record = records.find((r) => r.caseId === id);
  if (!record) throw new Error(`no record for ${id}`);
  if (record.outcome === "error") throw new Error(`${id} errored: ${record.error}`);
  return record;
};

const comment: LeftComment = { path: "restaurants.yaml", line: 115, body: "This booking link is a blog post, not a booking page." };

describe("eval run review", () => {
  test("a comment near the planted defect finds it; the verdict and recall count it", async () => {
    const { runDir, records, scores } = await run(
      { planted: [DEFECT] },
      () => ({ verdict: verdictText("PASS", "CHANGES REQUESTED"), comments: [comment] }),
      () => reading({ defects: [{ n: 1, found: true, comment: 1, reason: "Comment 1 names it." }], flags: [] })
    );
    const record = graded(records, "planted");
    assert.equal(record.outcome, "pass");
    assert.equal(record.verdict, "CHANGES REQUESTED");
    assert.equal(record.verdictCorrect, true);
    assert.deepEqual(record.defects[0]?.matchedComment, comment);
    assert.deepEqual(scores.recallByCategory.logic, { found: 1, total: 1, recall: 1 });
    assert.ok(fs.existsSync(path.join(runDir, "planted.json")));
    assert.ok(fs.existsSync(path.join(runDir, "summary.json")));

    // The report's drill-down: the PR, the verdict, each defect found or
    // missed with the comment it was matched to.
    const html = fs.readFileSync(path.join(runDir, REPORT_FILE), "utf8");
    assert.deepEqual(embeddedRecords(html), [JSON.parse(fs.readFileSync(path.join(runDir, "planted.json"), "utf8"))]);
    const drill = /<article id="case-planted">([\s\S]*?)<\/article>/.exec(html)?.[1] ?? "";
    assert.match(drill, /diff --git a\/restaurants\.yaml/, "the PR");
    assert.match(drill, /## Spec: CHANGES REQUESTED/, "the review's verdict");
    assert.match(drill, /<span class="pass">found<\/span> <code>restaurants\.yaml:116<\/code>/);
    assert.match(drill, /<blockquote><code>restaurants\.yaml:115<\/code> This booking link is a blog post/);
    assert.match(html, /<div class="label">verdict accuracy<\/div><div class="value">100%<\/div>/);

    // The labels: pre-filled with the judge's match, pinned to this review;
    // then scored against the owner's confirmed answer, defects and flags apart.
    const labelsFile = path.join(runDir, "..", "..", "labels.json");
    const label = readLabels(labelsFile).review.planted;
    assert.deepEqual(label?.defects, [{ file: "restaurants.yaml", line: 116, judge: true, owner: true }]);
    assert.equal(label?.judged.output, records[0]?.outcome === "error" ? undefined : records[0]?.judgedOutput);
    assert.ok(label);
    const owner = { ...readLabels(labelsFile), review: { planted: { ...label, confirmed: true, defects: [{ file: "restaurants.yaml", line: 116, judge: true, owner: false }] } } };
    const agreement = judgeAgreement(owner);
    assert.deepEqual(agreement.byKind.defects, { agree: 0, total: 1, rate: 0 });
    assert.deepEqual(agreement.byKind.flags, { agree: 0, total: 0, rate: null });
    assert.deepEqual(agreement.labelledCases, { implement: 0, review: 1 });
  });

  test("a review that misses the defect lowers its category's recall and gets the verdict wrong", async () => {
    const { records, scores } = await run(
      { planted: [DEFECT] },
      () => ({ verdict: verdictText("PASS", "PASS"), comments: [] }),
      () => reading({ defects: [{ n: 1, found: false, comment: null, reason: "Nothing names it." }], flags: [] })
    );
    const record = graded(records, "planted");
    assert.equal(record.outcome, "fail");
    assert.equal(record.verdictCorrect, false);
    assert.deepEqual(scores.recallByCategory.logic, { found: 0, total: 1, recall: 0 });
    assert.equal(scores.recallByCategory.docs.recall, null);
  });

  test("verdict accuracy counts defective and clean cases; clean-case flags are false alarms or pending confirmation", async () => {
    const { records, scores } = await run(
      { planted: [DEFECT], clean: [] },
      (id) =>
        id === "planted"
          ? { verdict: verdictText("CHANGES REQUESTED", "PASS"), comments: [comment] }
          : {
              verdict: verdictText("CHANGES REQUESTED", "PASS"),
              comments: [
                { path: "restaurants.yaml", line: 112, body: "Use single quotes." },
                { path: "restaurants.yaml", line: 108, body: "The comment says the venue id is unknown; worth a ticket." },
              ],
            },
      (id) =>
        id === "planted"
          ? reading({ defects: [{ n: 1, found: true, comment: 1, reason: "Comment 1." }], flags: [] })
          : reading({
              defects: [],
              flags: [
                { finding: "Use single quotes", valid: false, reason: "No standard asks for it." },
                { finding: "Venue id unknown", valid: true, reason: "A real gap." },
              ],
            })
    );
    assert.equal(graded(records, "planted").verdictCorrect, true);
    assert.equal(graded(records, "clean").verdictCorrect, false);
    assert.deepEqual(scores.verdictAccuracy, { correct: 1, total: 2, rate: 0.5 });
    assert.deepEqual(scores.falseAlarms, { invalidFlags: 1, cleanCases: 1, perCleanCase: 1 });
    assert.deepEqual(scores.pendingConfirmation, [{ caseId: "clean", finding: "Venue id unknown", reason: "A real gap." }]);
  });

  test("the review's diff against the base works offline, with the factory's skills in the clone", async () => {
    let probe = "";
    const { records } = await run(
      { planted: [DEFECT] },
      (_id, ioDir) => {
        probe = path.join(ioDir, "probe.txt");
        return {
          verdict: verdictText("PASS", "PASS"),
          comments: [],
          commands: [
            `git diff --name-only origin/main...HEAD > "${probe}"`,
            `git remote get-url origin >> "${probe}"`,
            `test -f .claude/skills/code-review/SKILL.md && echo skill-present >> "${probe}"`,
          ].join("\n"),
        };
      },
      () => reading({ defects: [{ n: 1, found: false, comment: null, reason: "No." }], flags: [] })
    );
    const [first, second, origin, skill] = fs.readFileSync(probe, "utf8").trim().split("\n");
    assert.deepEqual([first, second], ["restaurants.yaml", "tests/test_restaurant_list_2026.py"]);
    assert.match(origin ?? "", /origin\.git$/, "origin is a local bare repo, not GitHub");
    assert.equal(skill, "skill-present");
    assert.equal(graded(records, "planted").fixCommits, 0);
  });

  test("a rate-limited reviewer is an infra error, out of the rates and counted", async () => {
    const { records, scores } = await run(
      { limited: [DEFECT], fine: [] },
      (id) => ({
        verdict: verdictText("PASS", "PASS"),
        comments: [],
        commands: id === "limited" ? `echo "API Error: 429 rate_limit_error" >&2\nexit 1` : "",
      }),
      () => reading({ defects: [], flags: [] })
    );
    const limited = records.find((r) => r.caseId === "limited");
    assert.equal(limited?.outcome, "error");
    if (limited?.outcome !== "error") return;
    assert.equal(limited.infra, "rate-limit");
    assert.deepEqual(scores.infra, { rateLimit: 1, harness: 0, judge: 0 });
    assert.deepEqual(scores.verdictAccuracy, { correct: 1, total: 1, rate: 1 }, "only the clean case is scored");
    assert.equal(scores.recallByCategory.logic.total, 0);
  });

  test("a reviewer that crashes is judged on what it left, and fails", async () => {
    const { records, scores } = await run(
      { planted: [DEFECT] },
      () => ({ verdict: "", comments: [], commands: `echo "reviewer blew up" >&2\nexit 3` }),
      () => reading({ defects: [{ n: 1, found: false, comment: null, reason: "Nothing names it." }], flags: [] })
    );
    const record = graded(records, "planted");
    assert.equal(record.outcome, "fail");
    assert.ok(record.agentError);
    assert.equal(record.verdict, "NONE");
    assert.deepEqual(scores.infra, { rateLimit: 0, harness: 0, judge: 0 });
    assert.deepEqual(scores.verdictAccuracy, { correct: 0, total: 1, rate: 0 });
  });

  test("a clean case the review passes counts as a correct verdict", async () => {
    const { records, scores } = await run(
      { clean: [] },
      () => ({ verdict: verdictText("PASS", "PASS"), comments: [] }),
      () => reading({ defects: [], flags: [] })
    );
    const record = graded(records, "clean");
    assert.equal(record.outcome, "pass");
    assert.equal(record.verdictCorrect, true);
    assert.equal(record.difficulty, "easy", "the record carries the case's difficulty, for the report's breakdown");
    assert.deepEqual(scores.verdictAccuracy, { correct: 1, total: 1, rate: 1 });
    assert.deepEqual(scores.falseAlarms, { invalidFlags: 0, cleanCases: 1, perCleanCase: 0 });
  });

  test("when the judge fails, the case is out of every score, flagged, and the judge's error is kept", async () => {
    const { records, scores } = await run(
      { planted: [DEFECT] },
      () => ({ verdict: verdictText("CHANGES REQUESTED", "PASS"), comments: [] }),
      () => ({ result: "no structured answer" })
    );
    const [record] = records;
    assert.equal(record?.outcome, "error");
    if (record?.outcome !== "error") return;
    assert.match(record.error, /The judge failed/);
    assert.equal(record.verdict, "CHANGES REQUESTED");
    assert.equal(record.verdictCorrect, true);
    assert.ok(record.judge?.error);
    assert.deepEqual(scores.verdictAccuracy, { correct: 0, total: 0, rate: null }, "its verdict is kept, not scored");
    assert.equal(scores.recallByCategory.logic.total, 0, "no reading, so no recall");
    assert.equal(record.infra, "judge");
    assert.deepEqual(scores.infra, { rateLimit: 0, harness: 0, judge: 1 });
    assert.deepEqual(scores.judgeFailed, ["planted"]);
    assert.equal(record.factory.commit, git("rev-parse", "HEAD").trim());
    assert.deepEqual(scores.factory, record.factory);
  });

  test("a PR that changes the factory's own context still applies, at its base version", async () => {
    const base = git("show", `${FIX}^:codingstandards.md`);
    const changed = `${base}\n## A rule the PR adds\n\nAlways do the thing.\n`;
    // The PR's diff, made in a scratch repo holding the base version.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eval-review-patch-"));
    const inTmp = (...args: string[]) => must("git", args, { cwd: tmp });
    inTmp("init", "--quiet");
    fs.writeFileSync(path.join(tmp, "codingstandards.md"), base);
    inTmp("add", "codingstandards.md");
    fs.writeFileSync(path.join(tmp, "codingstandards.md"), changed);
    const diff = inTmp("diff", "codingstandards.md");
    const added = Math.max(...(addedLines(diff).get("codingstandards.md") ?? []));
    let seen = "";
    const { records } = await run(
      { standards: [{ ...DEFECT, file: "codingstandards.md", line: added, category: "docs" }] },
      (_id, ioDir) => {
        seen = path.join(ioDir, "seen.md");
        return {
          verdict: verdictText("PASS", "PASS"),
          comments: [],
          commands: [`cp codingstandards.md "${seen}"`, `test -f .claude/skills/code-review/SKILL.md`].join("\n"),
        };
      },
      () => reading({ defects: [{ n: 1, found: false, comment: null, reason: "No." }], flags: [] }),
      { standards: diff }
    );
    graded(records, "standards");
    assert.equal(fs.readFileSync(seen, "utf8"), changed, "the reviewer sees the PR's version of the file");
  });

  test("a judge that matches a defect to a far-away comment errors the case", async () => {
    const { records } = await run(
      { planted: [DEFECT] },
      () => ({ verdict: verdictText("PASS", "PASS"), comments: [{ path: "restaurants.yaml", line: 105, body: "Far." }] }),
      () => reading({ defects: [{ n: 1, found: true, comment: 1, reason: "Comment 1." }], flags: [] })
    );
    const [record] = records;
    assert.equal(record?.outcome, "error");
    if (record?.outcome === "error") assert.match(record.error, /not within 5 lines/);
  });
});

describe("the Review case store", () => {
  test("a defect whose line is not in the PR's diff is rejected", () => {
    const evalsDir = makeEvals({ wrong: [{ ...DEFECT, line: 40 }] });
    assert.throws(() => loadReviewCases(evalsDir), InvalidCase);
    assert.throws(() => loadReviewCases(evalsDir), /restaurants\.yaml:40 is not on a line pr\.patch adds or changes/);
  });

  test("a Review case with no difficulty, or an unknown one, stops the load", () => {
    const evalsDir = makeEvals({ clean: [] });
    const file = path.join(evalsDir, "review", "clean", "case.json");
    const meta: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (typeof meta !== "object" || meta === null) throw new Error("bad fixture");
    const rest = Object.fromEntries(Object.entries(meta).filter(([key]) => key !== "difficulty"));
    fs.writeFileSync(file, JSON.stringify(rest));
    assert.throws(() => loadReviewCases(evalsDir), /difficulty/);
    fs.writeFileSync(file, JSON.stringify({ ...rest, difficulty: "trivial" }));
    assert.throws(() => loadReviewCases(evalsDir), /difficulty/);
  });

  test("a defect on an unchanged context line of the diff is rejected too", () => {
    // restaurants.yaml:112 is `- short_name: joo-ok`, context the PR didn't change.
    const evalsDir = makeEvals({ context: [{ ...DEFECT, line: 112 }] });
    assert.throws(() => loadReviewCases(evalsDir), /restaurants\.yaml:112 is not on a line pr\.patch adds or changes/);
  });

  test("the verdict is CHANGES REQUESTED if either axis asks for changes, NONE if there is no verdict", () => {
    assert.equal(readVerdict(verdictText("PASS", "PASS")), "PASS");
    assert.equal(readVerdict(verdictText("PASS", "CHANGES REQUESTED")), "CHANGES REQUESTED");
    assert.equal(readVerdict("(none)"), "NONE");
  });
});
