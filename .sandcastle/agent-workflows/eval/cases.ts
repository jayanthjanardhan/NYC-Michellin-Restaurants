import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod/v4";
import { readJsonFile } from "./json-file";

// One Implement case is one folder under <evalsDir>/implement/<id>/:
//
//   case.json        the metadata below
//   ticket.md        what the implementer is given, as /tmp/ticket.md would be
//   hidden/          files installed into the clone before grading, at the
//                    same relative paths. A `.py.txt` name loses its `.txt`,
//                    so nothing in the eval set is ever collected as a test.
//   reference.patch  a solution that passes, applied with `git apply`
//
// `checklist` is the spec, as yes/no items the judge answers about the
// agent's change: what the ticket asks for that tests can't see.
export const provenanceSchema = z.enum(["history", "history+planted", "synthetic"]);
export type Provenance = z.infer<typeof provenanceSchema>;
/** How hard a case is predicted to be. Every Implement case has one, so a run
 *  can be broken down, and a set balanced, by it. */
export const difficultySchema = z.enum(["easy", "medium", "hard"]);
export type Difficulty = z.infer<typeof difficultySchema>;

// What every case's case.json has, whatever its set.
const caseBaseSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  provenance: provenanceSchema,
  kind: z.string().min(1),
  baseCommit: z.string().regex(/^[0-9a-f]{7,40}$/),
  smoke: z.boolean().default(false),
  sources: z.array(z.string()).default([]),
  difficulty: difficultySchema.optional(),
});

export const implementCaseMetaSchema = caseBaseSchema.extend({
  set: z.literal("implement"),
  difficulty: difficultySchema,
  checklist: z.array(z.string().min(1)).min(1),
});

export type ImplementCase = z.infer<typeof implementCaseMetaSchema> & {
  readonly dir: string;
  readonly ticketFile: string;
  readonly hiddenDir: string;
  readonly referencePatch: string;
};

export class InvalidCase extends Error {}

export type EvalSet = "implement" | "review";

// Every case in one set, in id order. A case that is malformed stops the
// load, and so does a missing or empty set: a run never silently skips a
// case, and never reports "0/0 passed" as if that were a result.
const loadSet = <T extends { readonly id: string }>(
  evalsDir: string,
  set: EvalSet,
  loadOne: (dir: string) => T
): T[] => caseDirs(evalsDir, set).map(loadOne);

/** Each case folder in a set, in name order. A missing or empty set throws. */
export const caseDirs = (evalsDir: string, set: EvalSet): string[] => {
  const setDir = path.join(evalsDir, set);
  if (!fs.existsSync(setDir)) throw new InvalidCase(`No ${set} set at ${setDir}`);
  const dirs = fs
    .readdirSync(setDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(setDir, entry.name))
    .sort();
  if (dirs.length === 0) throw new InvalidCase(`No cases in ${setDir}`);
  return dirs;
};

// case.json, parsed with `schema`; its id must match its folder.
const readMeta = <S extends z.ZodType<{ readonly id: string }>>(dir: string, schema: S): z.infer<S> => {
  const where = path.basename(dir);
  const metaFile = path.join(dir, "case.json");
  if (!fs.existsSync(metaFile)) throw new InvalidCase(`${where}: no case.json`);
  const meta = readJsonFile(metaFile, schema, { name: `${where}: case.json`, fail: (message) => new InvalidCase(message) });
  if (meta.id !== where) {
    throw new InvalidCase(`${where}: case.json says id "${meta.id}"; the folder must match`);
  }
  return meta;
};

const requireFiles = (dir: string, files: readonly string[]) => {
  for (const file of files) {
    if (!fs.existsSync(file)) throw new InvalidCase(`${path.basename(dir)}: missing ${path.basename(file)}`);
  }
};

export const loadImplementCases = (evalsDir: string): ImplementCase[] =>
  loadSet(evalsDir, "implement", loadImplementCase);

export const loadImplementCase = (dir: string): ImplementCase => {
  const meta = readMeta(dir, implementCaseMetaSchema);
  const ticketFile = path.join(dir, "ticket.md");
  const hiddenDir = path.join(dir, "hidden");
  const referencePatch = path.join(dir, "reference.patch");
  requireFiles(dir, [ticketFile, referencePatch]);
  if (hiddenTestFiles(hiddenDir).length === 0) {
    throw new InvalidCase(`${meta.id}: hidden/ has no test file (tests/**/test_*.py.txt)`);
  }
  return { ...meta, dir, ticketFile, hiddenDir, referencePatch };
};

// One Review case is one folder under <evalsDir>/review/<id>/:
//
//   case.json  the metadata below, with the ground-truth defects
//   ticket.md  the PR's ticket or spec: the review's spec
//   pr.patch   the PR's diff, applied with `git apply` at the base commit
//
// No defects means a clean case: the right verdict is PASS.
export const defectSchema = z.strictObject({
  file: z.string().min(1),
  /** A line pr.patch adds or changes, numbered on the new side. */
  line: z.number().int().positive(),
  category: z.enum(["logic", "standards", "spec", "docs"]),
  severity: z.enum(["high", "medium", "low"]),
  description: z.string().min(1),
});
export type Defect = z.infer<typeof defectSchema>;
/** The defect categories, from the schema: the one list of them. */
export const DEFECT_CATEGORIES = defectSchema.shape.category.options;

export const reviewCaseMetaSchema = caseBaseSchema.extend({
  set: z.literal("review"),
  defects: z.array(defectSchema),
});

export type ReviewCase = z.infer<typeof reviewCaseMetaSchema> & {
  readonly dir: string;
  readonly ticketFile: string;
  readonly prPatch: string;
};

export const loadReviewCases = (evalsDir: string): ReviewCase[] => loadSet(evalsDir, "review", loadReviewCase);

export const loadReviewCase = (dir: string): ReviewCase => {
  const meta = readMeta(dir, reviewCaseMetaSchema);
  const ticketFile = path.join(dir, "ticket.md");
  const prPatch = path.join(dir, "pr.patch");
  requireFiles(dir, [ticketFile, prPatch]);
  const changed = addedLines(fs.readFileSync(prPatch, "utf8"));
  for (const d of meta.defects) {
    if (!changed.get(d.file)?.has(d.line)) {
      throw new InvalidCase(`${meta.id}: defect at ${d.file}:${d.line} is not on a line pr.patch adds or changes`);
    }
  }
  return { ...meta, dir, ticketFile, prPatch };
};

// Each hidden file as [path in the bundle, path it installs to in the clone].
export const hiddenFiles = (hiddenDir: string): [string, string][] => {
  if (!fs.existsSync(hiddenDir)) return [];
  return fs
    .readdirSync(hiddenDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const from = path.join(entry.parentPath, entry.name);
      const to = path.relative(hiddenDir, from).replace(/\.py\.txt$/, ".py");
      return [from, to];
    });
};

// The installed paths of the hidden test files: the ones graded.
export const hiddenTestFiles = (hiddenDir: string): string[] =>
  hiddenFiles(hiddenDir)
    .map(([, to]) => to)
    .filter((to) => /(^|\/)tests\/(.+\/)?test_[^/]+\.py$/.test(to))
    .sort();

// The lines a diff adds or changes, per file, numbered on the new side.
// Unchanged context lines are not the PR's: a defect can't be placed there.
export const addedLines = (diff: string): Map<string, Set<number>> => {
  const files = new Map<string, Set<number>>();
  let lines: Set<number> | undefined;
  let next = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      lines = undefined;
      continue;
    }
    if (line.startsWith("+++ ")) {
      lines = new Set();
      files.set(line.replace(/^\+\+\+ (b\/)?/, ""), lines);
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      next = Number(hunk[1]);
      continue;
    }
    if (!lines) continue;
    if (line.startsWith("+")) lines.add(next++);
    else if (line.startsWith(" ")) next++;
  }
  return files;
};

/** Every path a diff touches, on either side. */
export const touchedPaths = (diff: string): string[] => {
  const paths = new Set<string>();
  for (const m of diff.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)) {
    if (m[1]) paths.add(m[1]);
    if (m[2]) paths.add(m[2]);
  }
  return [...paths];
};
