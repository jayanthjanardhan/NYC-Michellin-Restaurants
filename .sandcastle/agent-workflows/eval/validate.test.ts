import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, test } from "node:test";
import { baseTest, fixPatch, type ImplementFixture, makeImplementEvals, REPO } from "./fixture";
import { proc } from "./proc";
import * as os from "node:os";
import { lintCheck } from "./grade";
import { validateImplementSet } from "./validate";

// The Implement case validator, on cases built from the Joo Ok fix (fixture.ts).

process.env.UV_OFFLINE = "1";

/** Its hidden test already passes at the base: it tests nothing. */
const stale: ImplementFixture = { hiddenTest: baseTest() };
/** A reference that leaves Joo Ok's old link, so the hidden test still fails. */
const wrongReference: ImplementFixture = {
  reference: fixPatch().replace(
    "https://blog.resy.com/2025/05/joo-ok-nyc/",
    "https://guide.michelin.com/us/en/new-york-state/new-york/restaurant/joo-ok-1214822"
  ),
};

const check = (cases: Record<string, ImplementFixture>, only?: string[]) =>
  validateImplementSet({ sourceRepo: REPO, evalsDir: makeImplementEvals(cases), only, log: () => {} });

const reasonsOf = (checks: ReturnType<typeof check>) => checks.flatMap((c) => c.reasons).join("\n");

describe("eval validate implement", () => {
  test("a case whose hidden tests fail at the base and pass with the reference is valid", () => {
    assert.deepEqual(check({ good: {} }), [{ caseId: "good", status: "valid", reasons: [] }]);
  });

  test("a project that doesn't use ruff yet isn't held to it", () => {
    const clone = fs.mkdtempSync(path.join(os.tmpdir(), "eval-noruff-"));
    fs.writeFileSync(path.join(clone, "pyproject.toml"), '[project]\nname = "x"\n[dependency-groups]\ndev = ["pytest"]\n');
    assert.deepEqual(lintCheck(clone, {}), { passed: true, output: "ruff isn't set up at this commit: not checked." });
  });

  test("a case whose hidden tests already pass at the base commit is rejected with that reason", () => {
    const checks = check({ stale });
    assert.equal(checks[0]?.status, "invalid");
    assert.match(reasonsOf(checks), /already pass at the base commit/);
  });

  test("a case whose hidden tests fail even with the reference solution is rejected with that reason", () => {
    const checks = check({ unfixable: wrongReference });
    assert.equal(checks[0]?.status, "invalid");
    assert.match(reasonsOf(checks), /hidden tests fail even with reference\.patch/);
  });

  test("a reference that does not apply is rejected with that reason", () => {
    const checks = check({ broken: { reference: "not a patch\n" } });
    assert.equal(checks[0]?.status, "invalid");
    assert.match(reasonsOf(checks), /reference\.patch does not apply/);
  });

  test("a malformed case folder is reported, and the other cases are still checked", () => {
    const evalsDir = makeImplementEvals({ good: {}, malformed: {} });
    fs.rmSync(path.join(evalsDir, "implement", "malformed", "reference.patch"));
    const checks = validateImplementSet({ sourceRepo: REPO, evalsDir, log: () => {} });
    assert.deepEqual(
      checks.map((c) => [c.caseId, c.status]),
      [
        ["good", "valid"],
        ["malformed", "invalid"],
      ]
    );
    assert.match(reasonsOf(checks), /malformed: missing reference\.patch/);
  });

  test("a base commit that can't be cloned is an error of the check, not an invalid case", () => {
    const checks = check({ gone: { meta: { baseCommit: "0000000" } } });
    assert.equal(checks[0]?.status, "error");
    assert.match(reasonsOf(checks), /Couldn't build a clone at 0000000/);
  });

  test("--case checks only the named cases, before loading the others", () => {
    const evalsDir = makeImplementEvals({ good: {}, malformed: {} });
    fs.rmSync(path.join(evalsDir, "implement", "malformed", "reference.patch"));
    const checks = validateImplementSet({ sourceRepo: REPO, evalsDir, only: ["good"], log: () => {} });
    assert.deepEqual(
      checks.map((c) => c.caseId),
      ["good"]
    );
  });

  test("the command exits 0 only when every checked case is valid, and 2 on an unknown case", () => {
    const evalsDir = makeImplementEvals({ good: {}, stale });
    const cli = path.join(import.meta.dirname, "cli.ts");
    const run = (...args: string[]) =>
      proc("npx", ["tsx", cli, "validate", "implement", "--evals-dir", evalsDir, ...args], { cwd: REPO });
    const good = run("--case", "good");
    assert.equal(good.code, 0, good.output);
    assert.match(good.output, /1\/1 valid/);
    const all = run();
    assert.equal(all.code, 1, all.output);
    assert.match(all.output, /INVALID stale/);
    assert.match(all.output, /1\/2 valid/);
    const unknown = run("--case", "nope");
    assert.equal(unknown.code, 2, unknown.output);
    assert.match(unknown.output, /No case named nope/);
  });
});
