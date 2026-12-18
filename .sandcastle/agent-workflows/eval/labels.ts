import * as fs from "node:fs";
import { z } from "zod/v4";
import type { EvalSet } from "./cases";
import type { ReviewRecord } from "./review-run";
import type { ImplementRecord } from "./run";

// The owner's labels: the judge checked against the owner's own judgement.
//
// After a run, every case it graded that has no confirmed label gets one
// pre-filled with the judge's answers, `"confirmed": false`. The owner
// corrects it, sets `"confirmed": true` and commits the file. Confirmed labels
// are never overwritten, and labels for cases not in the run are kept as they
// are. Each run reports how often the judge agrees with the confirmed labels.
//
// Labels are keyed by what they label, not by the judge's numbering: a
// checklist item by its text, a defect by file and line, a clean-case flag by
// the finding's text. They survive judge-prompt changes.

const checklistLabel = z.strictObject({ item: z.string(), met: z.boolean() });
const defectLabel = z.strictObject({ file: z.string(), line: z.number().int(), found: z.boolean() });
const flagLabel = z.strictObject({ finding: z.string(), valid: z.boolean() });

const implementLabel = z.strictObject({ confirmed: z.boolean(), checklist: z.array(checklistLabel) });
const reviewLabel = z.strictObject({ confirmed: z.boolean(), defects: z.array(defectLabel), flags: z.array(flagLabel) });

const labelsSchema = z.strictObject({
  implement: z.record(z.string(), implementLabel).default({}),
  review: z.record(z.string(), reviewLabel).default({}),
});
export type Labels = z.infer<typeof labelsSchema>;

export const NO_LABELS: Labels = { implement: {}, review: {} };

/** The labels file; none yet is no labels. Throws, naming the file, if it is malformed. */
export const readLabels = (file: string): Labels => {
  if (!fs.existsSync(file)) return NO_LABELS;
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file}: not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = labelsSchema.safeParse(json);
  if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
};

const sortedKeys = <V>(record: Record<string, V>): Record<string, V> =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));

/** Writes the labels with cases in name order, so a commit's diff is small. */
export const writeLabels = (file: string, labels: Labels) =>
  fs.writeFileSync(file, `${JSON.stringify({ implement: sortedKeys(labels.implement), review: sortedKeys(labels.review) }, null, 2)}\n`);

type Graded<R> = Extract<R, { outcome: "pass" | "fail" }>;
const graded = <R extends { outcome: string }>(records: readonly R[]): Graded<R>[] =>
  records.filter((r): r is Graded<R> => r.outcome !== "error");

/** The labels with this run's graded cases pre-filled from the judge, where no confirmed label exists. */
export const prefill = (labels: Labels, run: Run): Labels => {
  if (run.set === "implement") {
    const added = Object.fromEntries(
      graded(run.records)
        .filter((r) => labels.implement[r.caseId]?.confirmed !== true)
        .map((r) => [r.caseId, { confirmed: false, checklist: r.judge.checklist.map((c) => ({ item: c.item, met: c.met })) }])
    );
    return { ...labels, implement: { ...labels.implement, ...added } };
  }
  const added = Object.fromEntries(
    graded(run.records)
      .filter((r) => labels.review[r.caseId]?.confirmed !== true)
      .map((r) => [
        r.caseId,
        {
          confirmed: false,
          defects: r.defects.map((d) => ({ file: d.file, line: d.line, found: d.found })),
          flags: r.flags.map((f) => ({ finding: f.finding, valid: f.valid })),
        },
      ])
  );
  return { ...labels, review: { ...labels.review, ...added } };
};

export type Agreement = { readonly agree: number; readonly total: number; readonly rate: number | null };

export type JudgeAgreement = {
  /** Every labelled answer of the run's judge. */
  readonly overall: Agreement;
  /** By kind of answer: checklist items, or defects and flags. */
  readonly byKind: Record<string, Agreement>;
  /** Cases with a confirmed label. */
  readonly labelledCases: number;
};

/** The judge's answer and the owner's, for one labelled item. */
const pair = (judge: boolean, owner: boolean): readonly [boolean, boolean] => [judge, owner];

const agreementOf = (pairs: readonly (readonly [boolean, boolean])[]): Agreement => {
  const agree = pairs.filter(([judge, owner]) => judge === owner).length;
  return { agree, total: pairs.length, rate: pairs.length === 0 ? null : agree / pairs.length };
};

type Run =
  | { readonly set: "implement"; readonly records: readonly ImplementRecord[] }
  | { readonly set: "review"; readonly records: readonly ReviewRecord[] };

/** How often this run's judge agreed with the owner's confirmed labels. */
export const judgeAgreement = (labels: Labels, run: Run): JudgeAgreement => {
  if (run.set === "implement") {
    const labelled = graded(run.records).flatMap((r) => {
      const label = labels.implement[r.caseId];
      return label?.confirmed ? [{ r, label }] : [];
    });
    const checklist = labelled.flatMap(({ r, label }) =>
      r.judge.checklist.flatMap((c) => {
        const owner = label.checklist.find((l) => l.item === c.item);
        return owner ? [pair(c.met, owner.met)] : [];
      })
    );
    return { overall: agreementOf(checklist), byKind: { checklist: agreementOf(checklist) }, labelledCases: labelled.length };
  }
  const labelled = graded(run.records).flatMap((r) => {
    const label = labels.review[r.caseId];
    return label?.confirmed ? [{ r, label }] : [];
  });
  const defects = labelled.flatMap(({ r, label }) =>
    r.defects.flatMap((d) => {
      const owner = label.defects.find((l) => l.file === d.file && l.line === d.line);
      return owner ? [pair(d.found, owner.found)] : [];
    })
  );
  const flags = labelled.flatMap(({ r, label }) =>
    r.flags.flatMap((f) => {
      const owner = label.flags.find((l) => l.finding === f.finding);
      return owner ? [pair(f.valid, owner.valid)] : [];
    })
  );
  return {
    overall: agreementOf([...defects, ...flags]),
    byKind: { defects: agreementOf(defects), flags: agreementOf(flags) },
    labelledCases: labelled.length,
  };
};

const pct = (a: Agreement) => (a.rate === null ? "n/a" : `${Math.round(a.rate * 100)}%`);

export const describeAgreement = (set: EvalSet, a: JudgeAgreement): string =>
  a.labelledCases === 0
    ? `Judge vs your labels (${set}): no confirmed labels for these cases yet.`
    : `Judge vs your labels (${set}, ${a.labelledCases} labelled cases): ${pct(a.overall)} (${a.overall.agree}/${a.overall.total})` +
      Object.entries(a.byKind)
        .map(([kind, k]) => `, ${kind} ${pct(k)} (${k.agree}/${k.total})`)
        .join("");

/**
 * Scores the run's judge against the confirmed labels, then pre-fills the
 * labels file for the run's unlabelled cases. Returns the agreement.
 */
export const labelRun = (file: string, run: Run, log: (line: string) => void): JudgeAgreement => {
  const labels = readLabels(file);
  const agreement = judgeAgreement(labels, run);
  writeLabels(file, prefill(labels, run));
  log(describeAgreement(run.set, agreement));
  return agreement;
};
