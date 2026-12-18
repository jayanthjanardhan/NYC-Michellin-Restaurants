import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import { fakeAgent, ioDirFromPrompt } from "./fake-agent";
import { CHECKLIST, FAKE_MODELS, makeImplementEvals, REPO } from "./fixture";
import { proc } from "./proc";
import { runImplementSet } from "./run";
import { COLUMNS, parseCsv, readScoreboard, recordRun, type ScoreRow } from "./scoreboard";

// The scoreboard: a committed CSV row per run, and the change since the last
// run of the same set.

process.env.UV_OFFLINE = "1";

const judgeSaysYes = () => ({
  result: `<verdict>${JSON.stringify({ items: CHECKLIST.map((_, i) => ({ n: i + 1, met: true, reason: "Yes." })) })}</verdict>`,
});

const commit = 'git add --all && git commit --quiet --no-verify -m "fake agent"';

const row = (set: ScoreRow["set"], metrics: ScoreRow["metrics"], filters = "all"): ScoreRow => ({
  date: "2026-12-18T00:00:00.000Z",
  set,
  filters,
  factory: { commit: "abcdef0123", dirtyHash: null, models: { stage: "s", judge: "j" } },
  cases: 2,
  graded: 2,
  infra: { rateLimit: 0, harness: 0, judge: 0 },
  metrics,
});

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "eval-scoreboard-")), "scoreboard.csv");

describe("eval scoreboard", () => {
  test("each run appends one row, and the second run shows each metric's change against the first", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const patch = path.join(evalsDir, "implement", "joo-ok-offline", "reference.patch");
    const run = async (fixes: boolean) => {
      const lines: string[] = [];
      await runImplementSet({
        sourceRepo: REPO,
        evalsDir,
        runsDir: path.join(evalsDir, "runs"),
        agent: fakeAgent((prompt) => (fixes ? `git apply "${patch}"\n${commit}` : `echo > "${ioDirFromPrompt(prompt)}/x"`)),
        judge: fakeAgent(judgeSaysYes, { name: "fake-judge" }),
        log: (line) => lines.push(line),
        projectsDir: path.join(evalsDir, "claude-projects"),
        models: FAKE_MODELS,
      });
      return lines.join("\n");
    };

    const first = await run(false);
    assert.match(first, /The first implement run on the scoreboard/);
    const second = await run(true);

    const rows = readScoreboard(path.join(evalsDir, "scoreboard.csv"));
    assert.equal(rows.length, 2, "one row per run");
    assert.deepEqual(
      rows.map((r) => [r.set, r.filters, r.strictPass, r.correct, r.meetsSpec]),
      [
        ["implement", "all", "0", "0", "1"],
        ["implement", "all", "1", "1", "1"],
      ]
    );
    assert.match(second, /Since the last implement run/);
    assert.match(second, /strict pass\s+100%\s+\(\+100 pts\)/);
    assert.match(second, /correct\s+100%\s+\(\+100 pts\)/);
    assert.match(second, /meets spec\s+100%\s+\(±0 pts\)/);
    for (const label of ["total \\$", "median \\$ per case", "total tokens", "median tokens per case", "total agent time", "median agent time"]) {
      assert.match(second, new RegExp(`${label}\\s+\\S+`), label);
    }
  });

  test("runs of different sets are not compared with each other", () => {
    const file = tmpFile();
    recordRun(file, row("implement", { strictPass: 0.5 }));
    const review = recordRun(file, row("review", { verdictAccuracy: 0.8 })).lines;
    assert.match(review[0] ?? "", /The first review run on the scoreboard/);
    const implement = recordRun(file, row("implement", { strictPass: 0.75 })).lines;
    assert.match(implement.join("\n"), /strict pass\s+75%\s+\(\+25 pts\)/);
    const again = recordRun(file, row("review", { verdictAccuracy: 0.6 })).lines;
    assert.match(again.join("\n"), /verdict accuracy\s+60%\s+\(−20 pts\)/);
    assert.equal(readScoreboard(file).length, 4);
  });

  test("a change too small to show reads as ±0, whatever its sign", () => {
    const file = tmpFile();
    recordRun(file, row("implement", { medianLatencyMs: 10_200, medianDollars: 1.234 }));
    const { lines } = recordRun(file, row("implement", { medianLatencyMs: 10_100, medianDollars: 1.231 }));
    assert.match(lines.join("\n"), /median agent time\s+10s\s+\(±0s\)/);
    assert.match(lines.join("\n"), /median \$ per case\s+\$1\.23\s+\(±\$0\.00\)/);
  });

  test("a metric one of the runs couldn't measure shows no change", () => {
    const file = tmpFile();
    recordRun(file, row("implement", { strictPass: null }));
    const { lines } = recordRun(file, row("implement", { strictPass: 1 }));
    assert.match(lines.join("\n"), /strict pass\s+100%\s+\(no change to show\)/);
  });

  test("the CSV has one header and quotes cells that need it", () => {
    const file = tmpFile();
    recordRun(file, row("implement", { strictPass: 1 }, 'kind=a,b "quoted"'));
    recordRun(file, row("implement", { strictPass: 1 }));
    const [header, ...rest] = parseCsv(fs.readFileSync(file, "utf8"));
    assert.deepEqual(header, [...COLUMNS]);
    assert.equal(rest.length, 2);
    assert.equal(readScoreboard(file)[0]?.filters, 'kind=a,b "quoted"');
  });

  test("a scoreboard whose columns changed is refused, not appended to", () => {
    const file = tmpFile();
    fs.writeFileSync(file, "date,set\n2026-01-01,implement\n");
    assert.throws(() => recordRun(file, row("implement", {})), /header is not the scoreboard's columns/);
  });

  test("a corrupt number on the scoreboard is refused when it is read", () => {
    const file = tmpFile();
    recordRun(file, row("implement", { strictPass: 1 }));
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(",1,", ",oops,"));
    assert.throws(() => readScoreboard(file), /strictPass is not a number/);
  });

  test("a scoreboard the run can't append to stops it before any case runs", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    fs.writeFileSync(path.join(evalsDir, "scoreboard.csv"), "date,set\n");
    let ran = false;
    await assert.rejects(
      runImplementSet({
        sourceRepo: REPO,
        evalsDir,
        runsDir: path.join(evalsDir, "runs"),
        agent: fakeAgent(() => {
          ran = true;
          return "true";
        }),
        judge: fakeAgent(judgeSaysYes, { name: "fake-judge" }),
        log: () => {},
        projectsDir: path.join(evalsDir, "claude-projects"),
        models: FAKE_MODELS,
      }),
      /header is not the scoreboard's columns/
    );
    assert.equal(ran, false);
    assert.equal(fs.existsSync(path.join(evalsDir, "runs")), false, "no run folder either");
  });

  test("the run folders are gitignored; the scoreboard is not", () => {
    const ignored = (p: string) => proc("git", ["check-ignore", "--quiet", "--no-index", p], { cwd: REPO }).code === 0;
    assert.equal(ignored("evals/runs/2026-12-18T00-00-00-000Z-implement/case.json"), true);
    assert.equal(ignored("evals/scoreboard.csv"), false);
  });
});
