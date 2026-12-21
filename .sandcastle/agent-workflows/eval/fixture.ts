import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { must } from "./proc";

// The tests' fixture: a real fix from this repo's history. 272bac8 made Joo
// Ok an Offline Restaurant with a way to book it; its test fails at the
// commit before.

export const REPO = must("git", ["rev-parse", "--show-toplevel"], { cwd: import.meta.dirname }).trim();
export const FIX = "272bac8";
export const git = (...args: string[]): string => must("git", args, { cwd: REPO });

/** The fix's own test: fails at the base, passes with the fix. */
export const fixedTest = (): string => git("show", `${FIX}:tests/test_restaurant_list_2026.py`);
/** The same test file as it was at the base: nothing in it fails there. */
export const baseTest = (): string => git("show", `${FIX}^:tests/test_restaurant_list_2026.py`);
/** The fix itself, minus its test: the reference solution. */
export const fixPatch = (): string => git("diff", `${FIX}^`, FIX, "--", "restaurants.yaml");

/** What the tests stamp their runs with: the fakes run on no model. */
export const FAKE_MODELS = { stage: "fake-stage", judge: "fake-judge" };

export const CHECKLIST = [
  "Joo Ok is an Offline Restaurant, not a Resy one.",
  "Joo Ok's entry gives a way to book it.",
];

export type ImplementFixture = {
  readonly hiddenTest?: string;
  readonly reference?: string;
  readonly meta?: Readonly<Record<string, unknown>>;
};

/**
 * A temp evals folder with one Implement case per entry, each the Joo Ok fix
 * unless overridden. Returns the folder.
 */
export const makeImplementEvals = (cases: Readonly<Record<string, ImplementFixture>>): string => {
  const evalsDir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-test-"));
  for (const [id, { hiddenTest = fixedTest(), reference = fixPatch(), meta = {} }] of Object.entries(cases)) {
    const dir = path.join(evalsDir, "implement", id);
    fs.mkdirSync(path.join(dir, "hidden", "tests"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "case.json"),
      JSON.stringify({
        id,
        set: "implement",
        provenance: "history",
        kind: "data-yaml",
        difficulty: "easy",
        baseCommit: git("rev-parse", `${FIX}^`).trim(),
        sources: [FIX, "#42"],
        checklist: CHECKLIST,
        ...meta,
      })
    );
    fs.writeFileSync(
      path.join(dir, "ticket.md"),
      "# Joo Ok has no way to book it\n\nJoo Ok is on the list as a Resy restaurant with no venue id. Make it an Offline Restaurant with a way to book it.\n"
    );
    fs.writeFileSync(path.join(dir, "hidden", "tests", "test_restaurant_list_2026.py.txt"), hiddenTest);
    fs.writeFileSync(path.join(dir, "reference.patch"), reference);
  }
  return evalsDir;
};
