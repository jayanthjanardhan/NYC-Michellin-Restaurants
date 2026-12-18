import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod/v4";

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
export const implementCaseMetaSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  set: z.literal("implement"),
  provenance: z.enum(["history", "history+planted", "synthetic"]),
  kind: z.string().min(1),
  baseCommit: z.string().regex(/^[0-9a-f]{7,40}$/),
  smoke: z.boolean().default(false),
  sources: z.array(z.string()).default([]),
  checklist: z.array(z.string().min(1)).min(1),
});

export type ImplementCase = z.infer<typeof implementCaseMetaSchema> & {
  readonly dir: string;
  readonly ticketFile: string;
  readonly hiddenDir: string;
  readonly referencePatch: string;
};

export class InvalidCase extends Error {}

// Every case in the Implement set, in id order. A case that is malformed
// stops the load, and so does a missing or empty set: a run never silently
// skips a case, and never reports "0/0 passed" as if that were a result.
export const loadImplementCases = (evalsDir: string): ImplementCase[] => {
  const setDir = path.join(evalsDir, "implement");
  if (!fs.existsSync(setDir)) throw new InvalidCase(`No Implement set at ${setDir}`);
  const cases = fs
    .readdirSync(setDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => loadImplementCase(path.join(setDir, entry.name)))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (cases.length === 0) throw new InvalidCase(`No cases in ${setDir}`);
  return cases;
};

export const loadImplementCase = (dir: string): ImplementCase => {
  const where = path.basename(dir);
  const metaFile = path.join(dir, "case.json");
  if (!fs.existsSync(metaFile)) throw new InvalidCase(`${where}: no case.json`);

  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(metaFile, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new InvalidCase(`${where}: case.json is not JSON: ${message}`);
  }
  const parsed = implementCaseMetaSchema.safeParse(json);
  if (!parsed.success) {
    throw new InvalidCase(`${where}: case.json: ${z.prettifyError(parsed.error)}`);
  }
  const meta = parsed.data;
  if (meta.id !== where) {
    throw new InvalidCase(`${where}: case.json says id "${meta.id}"; the folder must match`);
  }

  const ticketFile = path.join(dir, "ticket.md");
  const hiddenDir = path.join(dir, "hidden");
  const referencePatch = path.join(dir, "reference.patch");
  for (const required of [ticketFile, referencePatch]) {
    if (!fs.existsSync(required)) {
      throw new InvalidCase(`${where}: missing ${path.basename(required)}`);
    }
  }
  if (hiddenTestFiles(hiddenDir).length === 0) {
    throw new InvalidCase(`${where}: hidden/ has no test file (tests/**/test_*.py.txt)`);
  }
  return { ...meta, dir, ticketFile, hiddenDir, referencePatch };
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
