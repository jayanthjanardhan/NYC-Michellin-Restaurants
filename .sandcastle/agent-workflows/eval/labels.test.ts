import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, test } from "node:test";
import { fakeAgent } from "./fake-agent";
import { CHECKLIST, FAKE_MODELS, makeImplementEvals, REPO } from "./fixture";
import { judgeAgreement, type Labels, readLabels, writeLabels } from "./labels";
import { runImplementSet } from "./run";

// Judge calibration: the owner's answers against the judge's, on the same output.

process.env.UV_OFFLINE = "1";

const judgeSays = (met: readonly boolean[]) => () => ({
  result: `<verdict>${JSON.stringify({ items: met.map((m, i) => ({ n: i + 1, met: m, reason: "Because." })) })}</verdict>`,
});

const run = async (evalsDir: string, met: readonly boolean[], command = "true") => {
  const lines: string[] = [];
  const result = await runImplementSet({
    sourceRepo: REPO,
    evalsDir,
    runsDir: path.join(evalsDir, "runs"),
    agent: fakeAgent(() => command),
    judge: fakeAgent(judgeSays(met), { name: "fake-judge" }),
    log: (line) => lines.push(line),
    projectsDir: path.join(evalsDir, "claude-projects"),
    models: FAKE_MODELS,
  });
  return { ...result, log: lines.join("\n") };
};

const PINNED = { run: "r1", output: "abc", judgeModel: "fake-judge" };

describe("eval judge labels", () => {
  test("a run writes a label per graded case: pinned to the output judged, the owner's answers starting as the judge's", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const { summary, log, runDir, records } = await run(evalsDir, [true, false]);
    const record = records[0];
    assert.ok(record && record.outcome !== "error");
    assert.deepEqual(readLabels(path.join(evalsDir, "labels.json")), {
      implement: {
        "joo-ok-offline": {
          confirmed: false,
          judged: { run: path.basename(runDir), output: record.judgedOutput, judgeModel: FAKE_MODELS.judge },
          checklist: [
            { item: CHECKLIST[0], judge: true, owner: true },
            { item: CHECKLIST[1], judge: false, owner: false },
          ],
        },
      },
      review: {},
    });
    assert.match(record.judgedOutput, /^[0-9a-f]{64}$/);
    assert.deepEqual(summary.judgeAgreement.labelledCases, { implement: 0, review: 0 });
    assert.match(log, /no confirmed labels yet/);
  });

  test("a different change pins a different output", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const pinned = async (command: string) => {
      await run(evalsDir, [true, true], command);
      return readLabels(path.join(evalsDir, "labels.json")).implement["joo-ok-offline"]?.judged.output;
    };
    const nothing = await pinned("true");
    assert.equal(await pinned("true"), nothing, "the same output, the same pin");
    assert.notEqual(await pinned("echo hello > note.txt"), nothing);
  });

  test("agreement is over the owner's confirmed answers, unmoved by later runs of the agent or the judge", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const file = path.join(evalsDir, "labels.json");
    await run(evalsDir, [true, false]);
    // The owner disagrees with the judge on item 2, and confirms.
    const labels = readLabels(file);
    const label = labels.implement["joo-ok-offline"];
    assert.ok(label);
    const [first, second] = label.checklist;
    assert.ok(first && second);
    const confirmed = { ...label, confirmed: true, checklist: [first, { ...second, owner: true }] };
    writeLabels(file, { ...labels, implement: { "joo-ok-offline": confirmed } });

    // A later run whose judge says otherwise about its own output.
    const { summary, runDir, log } = await run(evalsDir, [false, false], "echo hello > note.txt");
    assert.deepEqual(summary.judgeAgreement.overall, { agree: 1, total: 2, rate: 0.5 });
    assert.deepEqual(summary.judgeAgreement.bySet.implement, { agree: 1, total: 2, rate: 0.5 });
    assert.match(log, /Judge vs your labels \(1 Implement, 0 Review cases\): 50% \(1\/2\); checklist 50% \(1\/2\)/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, "summary.json"), "utf8")).judgeAgreement, summary.judgeAgreement);
    assert.deepEqual(readLabels(file).implement["joo-ok-offline"], confirmed, "a confirmed label is never overwritten");
  });

  test("agreement covers both sets: overall, by set and by kind", () => {
    const labels: Labels = {
      implement: {
        a: { confirmed: true, judged: PINNED, checklist: [{ item: "x", judge: true, owner: true }] },
        b: { confirmed: false, judged: PINNED, checklist: [{ item: "y", judge: true, owner: false }] },
      },
      review: {
        c: {
          confirmed: true,
          judged: PINNED,
          defects: [{ file: "a.py", line: 3, judge: true, owner: false }],
          flags: [
            { finding: "f", judge: false, owner: false },
            { finding: "f", judge: true, owner: true },
          ],
        },
      },
    };
    const a = judgeAgreement(labels);
    assert.deepEqual(a.overall, { agree: 3, total: 4, rate: 0.75 });
    assert.deepEqual(a.bySet, { implement: { agree: 1, total: 1, rate: 1 }, review: { agree: 2, total: 3, rate: 2 / 3 } });
    assert.deepEqual(a.byKind.flags, { agree: 2, total: 2, rate: 1 }, "two flags with the same text are two answers");
    assert.deepEqual(a.labelledCases, { implement: 1, review: 1 }, "unconfirmed labels don't count");
  });

  test("labels for cases not in the run are kept untouched", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const file = path.join(evalsDir, "labels.json");
    const other: Labels = {
      implement: { "another-case": { confirmed: true, judged: PINNED, checklist: [{ item: "Something.", judge: true, owner: false }] } },
      review: { "a-review": { confirmed: false, judged: PINNED, defects: [{ file: "a.py", line: 3, judge: true, owner: true }], flags: [] } },
    };
    writeLabels(file, other);
    await run(evalsDir, [true, true]);
    const after = readLabels(file);
    assert.deepEqual(after.implement["another-case"], other.implement["another-case"]);
    assert.deepEqual(after.review, other.review);
    assert.ok(after.implement["joo-ok-offline"], "and the run's own case is added");
  });

  test("an unconfirmed label is refreshed from the latest run", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    await run(evalsDir, [true, false]);
    const { runDir } = await run(evalsDir, [false, false]);
    const label = readLabels(path.join(evalsDir, "labels.json")).implement["joo-ok-offline"];
    assert.deepEqual(label?.checklist[0], { item: CHECKLIST[0], judge: false, owner: false });
    assert.equal(label?.judged.run, path.basename(runDir));
  });

  test("a malformed labels file stops the run before any case runs", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    fs.writeFileSync(path.join(evalsDir, "labels.json"), JSON.stringify({ implement: { x: { confirmed: "yes" } } }));
    await assert.rejects(run(evalsDir, [true, true]), /labels\.json/);
    assert.equal(fs.existsSync(path.join(evalsDir, "runs")), false);
  });
});
