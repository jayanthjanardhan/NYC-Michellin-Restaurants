import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, test } from "node:test";
import { fakeAgent } from "./fake-agent";
import { CHECKLIST, FAKE_MODELS, makeImplementEvals, REPO } from "./fixture";
import { type Labels, readLabels, writeLabels } from "./labels";
import { runImplementSet } from "./run";

// Judge calibration: the owner's labels against the judge's answers.

process.env.UV_OFFLINE = "1";

const judgeSays = (met: readonly boolean[]) => () => ({
  result: `<verdict>${JSON.stringify({ items: met.map((m, i) => ({ n: i + 1, met: m, reason: "Because." })) })}</verdict>`,
});

const run = async (evalsDir: string, met: readonly boolean[]) => {
  const lines: string[] = [];
  const result = await runImplementSet({
    sourceRepo: REPO,
    evalsDir,
    runsDir: path.join(evalsDir, "runs"),
    agent: fakeAgent(() => "true"),
    judge: fakeAgent(judgeSays(met), { name: "fake-judge" }),
    log: (line) => lines.push(line),
    projectsDir: path.join(evalsDir, "claude-projects"),
    models: FAKE_MODELS,
  });
  return { ...result, log: lines.join("\n") };
};

describe("eval judge labels", () => {
  test("a run writes a labels file pre-filled with the judge's answers, unconfirmed", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const { summary, log } = await run(evalsDir, [true, false]);
    assert.deepEqual(readLabels(path.join(evalsDir, "labels.json")), {
      implement: {
        "joo-ok-offline": {
          confirmed: false,
          checklist: [
            { item: CHECKLIST[0], met: true },
            { item: CHECKLIST[1], met: false },
          ],
        },
      },
      review: {},
    });
    assert.equal(summary.judgeAgreement.labelledCases, 0);
    assert.match(log, /no confirmed labels for these cases yet/);
  });

  test("with confirmed, corrected labels the run reports the judge's agreement", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const file = path.join(evalsDir, "labels.json");
    await run(evalsDir, [true, false]);
    // The owner disagrees with the judge on item 2, and confirms.
    const labels = readLabels(file);
    const label = labels.implement["joo-ok-offline"];
    assert.ok(label);
    writeLabels(file, {
      ...labels,
      implement: { "joo-ok-offline": { confirmed: true, checklist: [label.checklist[0] ?? { item: "", met: true }, { item: CHECKLIST[1] ?? "", met: true }] } },
    });

    const { summary, runDir, log } = await run(evalsDir, [true, false]);
    assert.deepEqual(summary.judgeAgreement.overall, { agree: 1, total: 2, rate: 0.5 });
    assert.deepEqual(summary.judgeAgreement.byKind, { checklist: { agree: 1, total: 2, rate: 0.5 } });
    assert.match(log, /Judge vs your labels \(implement, 1 labelled cases\): 50% \(1\/2\)/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runDir, "summary.json"), "utf8")).judgeAgreement, summary.judgeAgreement);
    assert.equal(readLabels(file).implement["joo-ok-offline"]?.checklist[1]?.met, true, "a confirmed label is never overwritten");
  });

  test("labels for cases not in the run are kept untouched", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const file = path.join(evalsDir, "labels.json");
    const other: Labels = {
      implement: { "another-case": { confirmed: true, checklist: [{ item: "Something.", met: false }] } },
      review: { "a-review": { confirmed: false, defects: [{ file: "a.py", line: 3, found: true }], flags: [] } },
    };
    writeLabels(file, other);
    await run(evalsDir, [true, true]);
    const after = readLabels(file);
    assert.deepEqual(after.implement["another-case"], other.implement["another-case"]);
    assert.deepEqual(after.review, other.review);
    assert.ok(after.implement["joo-ok-offline"], "and the run's own case is added");
  });

  test("an unconfirmed label is refreshed from the latest judge", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    await run(evalsDir, [true, false]);
    await run(evalsDir, [false, false]);
    assert.equal(readLabels(path.join(evalsDir, "labels.json")).implement["joo-ok-offline"]?.checklist[0]?.met, false);
  });

  test("a malformed labels file stops the run before any case runs", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    fs.writeFileSync(path.join(evalsDir, "labels.json"), JSON.stringify({ implement: { x: { confirmed: "yes" } } }));
    await assert.rejects(run(evalsDir, [true, true]), /labels\.json/);
    assert.equal(fs.existsSync(path.join(evalsDir, "runs")), false);
  });
});
