import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import { must, proc } from "./proc";
import { validateImplementSet } from "./validate";

// The Implement case validator, on cases built from a real fix in this
// repo's history: 272bac8 made Joo Ok an Offline Restaurant, and its test
// fails at the commit before.

const REPO = must("git", ["rev-parse", "--show-toplevel"], { cwd: import.meta.dirname }).trim();
const FIX = "272bac8";
process.env.UV_OFFLINE = "1";
const git = (...args: string[]) => must("git", args, { cwd: REPO });

type Variant = { readonly hiddenTest: string; readonly reference: string };

const validCase: () => Variant = () => ({
  hiddenTest: git("show", `${FIX}:tests/test_restaurant_list_2026.py`),
  reference: git("diff", `${FIX}^`, FIX, "--", "restaurants.yaml"),
});

const makeEvals = (cases: Record<string, Variant>): string => {
  const evalsDir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-validate-test-"));
  for (const [id, { hiddenTest, reference }] of Object.entries(cases)) {
    const dir = path.join(evalsDir, "implement", id);
    fs.mkdirSync(path.join(dir, "hidden", "tests"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "case.json"),
      JSON.stringify({
        id,
        set: "implement",
        provenance: "history",
        kind: "data-yaml",
        baseCommit: git("rev-parse", `${FIX}^`).trim(),
        checklist: ["Joo Ok is an Offline Restaurant with a way to book it."],
      })
    );
    fs.writeFileSync(path.join(dir, "ticket.md"), "# Joo Ok has no way to book it\n");
    fs.writeFileSync(path.join(dir, "hidden", "tests", "test_restaurant_list_2026.py.txt"), hiddenTest);
    fs.writeFileSync(path.join(dir, "reference.patch"), reference);
  }
  return evalsDir;
};

const check = (cases: Record<string, Variant>, only?: string[]) =>
  validateImplementSet({ sourceRepo: REPO, evalsDir: makeEvals(cases), only, log: () => {} });

describe("eval validate implement", () => {
  test("a case whose hidden tests fail at the base and pass with the reference is valid", () => {
    assert.deepEqual(check({ good: validCase() }), [{ caseId: "good", valid: true, reasons: [] }]);
  });

  test("a case whose hidden tests already pass at the base commit is rejected with that reason", () => {
    const [result] = check({
      // The test file as it was at the base: nothing in it fails there.
      stale: { ...validCase(), hiddenTest: git("show", `${FIX}^:tests/test_restaurant_list_2026.py`) },
    });
    assert.equal(result?.valid, false);
    assert.match(result?.reasons.join("\n") ?? "", /already pass at the base commit/);
  });

  test("a case whose hidden tests fail even with the reference solution is rejected with that reason", () => {
    const readme = git("diff", `${FIX}^`, FIX, "--", "restaurants.yaml").replace(
      "https://blog.resy.com/2025/05/joo-ok-nyc/",
      "https://guide.michelin.com/us/en/new-york-state/new-york/restaurant/joo-ok-1214822"
    );
    const [result] = check({ unfixable: { ...validCase(), reference: readme } });
    assert.equal(result?.valid, false);
    assert.match(result?.reasons.join("\n") ?? "", /hidden tests fail even with reference\.patch/);
  });

  test("a reference that does not apply is rejected with that reason", () => {
    const [result] = check({ broken: { ...validCase(), reference: "not a patch\n" } });
    assert.equal(result?.valid, false);
    assert.match(result?.reasons.join("\n") ?? "", /reference\.patch does not apply/);
  });

  test("--case checks only the named cases, and an unknown name stops the check", () => {
    const evalsCases = { good: validCase(), stale: { ...validCase(), hiddenTest: "def test_x():\n    pass\n" } };
    assert.deepEqual(
      check(evalsCases, ["good"]).map((c) => c.caseId),
      ["good"]
    );
    assert.throws(() => check(evalsCases, ["nope"]), /No Implement case named nope/);
  });

  test("the command exits 0 only when every checked case is valid", () => {
    const evalsDir = makeEvals({ good: validCase(), stale: { ...validCase(), hiddenTest: "def test_x():\n    pass\n" } });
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
  });
});
