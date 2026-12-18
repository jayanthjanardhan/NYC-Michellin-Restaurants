import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { z } from "zod/v4";
import { readJsonFile } from "./json-file";
import type { ReviewRecord } from "./review-run";
import type { ImplementRecord } from "./run";

// The owner's labels: the judge checked against the owner's own judgement.
//
// A label is the owner's answer to the questions the judge answered about one
// output: one agent's change, or one review. It pins that output (the run, a
// hash of what the judge was shown, the judge's model) and keeps the judge's
// answer next to the owner's, item by item. So agreement measures the judge
// alone: both answers are about the same output, whatever later runs of the
// agent produce.
//
// After a run, every case it graded that has no confirmed label gets one,
// pre-filled: the owner's answers start as the judge's, `"confirmed": false`.
// The owner corrects the `owner` answers, sets `"confirmed": true` and
// commits the file. Confirmed labels are never overwritten, and labels for
// cases not in the run are kept as they are. Each run reports how often the
// judge agreed with the owner over every confirmed label, both sets.

const judged = z.strictObject({
  /** The run whose output this labels. */
  run: z.string(),
  /** sha256 of what the judge was shown: the diff and PR body; or the review's verdict, fixes and comments. */
  output: z.string(),
  judgeModel: z.string(),
});
const answer = { judge: z.boolean(), owner: z.boolean() };

const implementLabel = z.strictObject({
  confirmed: z.boolean(),
  judged,
  /** Is each spec checklist item met? */
  checklist: z.array(z.strictObject({ item: z.string(), ...answer })),
});
const reviewLabel = z.strictObject({
  confirmed: z.boolean(),
  judged,
  /** Did the review find each known defect? */
  defects: z.array(z.strictObject({ file: z.string(), line: z.number().int(), ...answer })),
  /** Clean cases: is each of the review's findings a real problem? */
  flags: z.array(z.strictObject({ finding: z.string(), ...answer })),
});

const labelsSchema = z.strictObject({
  implement: z.record(z.string(), implementLabel).default({}),
  review: z.record(z.string(), reviewLabel).default({}),
});
export type Labels = z.infer<typeof labelsSchema>;

export const NO_LABELS: Labels = { implement: {}, review: {} };

/** The labels file; none yet is no labels. Throws, naming the file, if it is malformed. */
export const readLabels = (file: string): Labels => (fs.existsSync(file) ? readJsonFile(file, labelsSchema) : NO_LABELS);

const sortedKeys = <V>(record: Record<string, V>): Record<string, V> =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));

/** Writes the labels with cases in name order, so a commit's diff is small. */
export const writeLabels = (file: string, labels: Labels) =>
  fs.writeFileSync(file, `${JSON.stringify({ implement: sortedKeys(labels.implement), review: sortedKeys(labels.review) }, null, 2)}\n`);

/** The hash a label pins: of everything the judge was shown, in order. */
export const outputHash = (...parts: readonly string[]): string => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(`${part.length}:${part}`);
  return hash.digest("hex");
};

type Graded<R> = Extract<R, { outcome: "pass" | "fail" }>;
const graded = <R extends { outcome: string }>(records: readonly R[]): Graded<R>[] =>
  records.filter((r): r is Graded<R> => r.outcome !== "error");

/** A finished run, as the labels see it. `id` is its folder's name. */
export type Run = { readonly id: string; readonly judgeModel: string } & (
  | { readonly set: "implement"; readonly records: readonly ImplementRecord[] }
  | { readonly set: "review"; readonly records: readonly ReviewRecord[] }
);

const both = (judge: boolean) => ({ judge, owner: judge });

/** The labels with this run's graded cases pre-filled from the judge, where no confirmed label exists. */
export const prefill = (labels: Labels, run: Run): Labels => {
  const pin = (output: string) => ({ run: run.id, output, judgeModel: run.judgeModel });
  if (run.set === "implement") {
    const fresh = graded(run.records)
      .filter((r) => labels.implement[r.caseId]?.confirmed !== true)
      .map((r) => [
        r.caseId,
        { confirmed: false, judged: pin(r.judgedOutput), checklist: r.judge.checklist.map((c) => ({ item: c.item, ...both(c.met) })) },
      ]);
    return { ...labels, implement: { ...labels.implement, ...Object.fromEntries(fresh) } };
  }
  const fresh = graded(run.records)
    .filter((r) => labels.review[r.caseId]?.confirmed !== true)
    .map((r) => [
      r.caseId,
      {
        confirmed: false,
        judged: pin(r.judgedOutput),
        defects: r.defects.map((d) => ({ file: d.file, line: d.line, ...both(d.found) })),
        flags: r.flags.map((f) => ({ finding: f.finding, ...both(f.valid) })),
      },
    ]);
  return { ...labels, review: { ...labels.review, ...Object.fromEntries(fresh) } };
};

export type Agreement = { readonly agree: number; readonly total: number; readonly rate: number | null };

export type JudgeAgreement = {
  /** Every answer in a confirmed label, both sets. */
  readonly overall: Agreement;
  readonly bySet: { readonly implement: Agreement; readonly review: Agreement };
  readonly byKind: { readonly checklist: Agreement; readonly defects: Agreement; readonly flags: Agreement };
  /** Confirmed labels, each set. */
  readonly labelledCases: { readonly implement: number; readonly review: number };
};

const agreementOf = (answers: readonly { readonly judge: boolean; readonly owner: boolean }[]): Agreement => {
  const agree = answers.filter((a) => a.judge === a.owner).length;
  return { agree, total: answers.length, rate: answers.length === 0 ? null : agree / answers.length };
};

/** How often the judge agreed with the owner, over every confirmed label. */
export const judgeAgreement = (labels: Labels): JudgeAgreement => {
  const implement = Object.values(labels.implement).filter((l) => l.confirmed);
  const review = Object.values(labels.review).filter((l) => l.confirmed);
  const checklist = implement.flatMap((l) => l.checklist);
  const defects = review.flatMap((l) => l.defects);
  const flags = review.flatMap((l) => l.flags);
  return {
    overall: agreementOf([...checklist, ...defects, ...flags]),
    bySet: { implement: agreementOf(checklist), review: agreementOf([...defects, ...flags]) },
    byKind: { checklist: agreementOf(checklist), defects: agreementOf(defects), flags: agreementOf(flags) },
    labelledCases: { implement: implement.length, review: review.length },
  };
};

const show = (a: Agreement) => `${a.rate === null ? "n/a" : `${Math.round(a.rate * 100)}%`} (${a.agree}/${a.total})`;

export const describeAgreement = (a: JudgeAgreement): string => {
  const { implement, review } = a.labelledCases;
  if (implement + review === 0) return "Judge vs your labels: no confirmed labels yet.";
  return (
    `Judge vs your labels (${implement} Implement, ${review} Review cases): ${show(a.overall)}; ` +
    `checklist ${show(a.byKind.checklist)}, defects ${show(a.byKind.defects)}, flags ${show(a.byKind.flags)}`
  );
};

/**
 * Pre-fills the labels file for the run's unlabelled cases, then scores the
 * judge against every confirmed label. Returns the agreement.
 */
export const labelRun = (file: string, run: Run, log: (line: string) => void): JudgeAgreement => {
  const labels = prefill(readLabels(file), run);
  writeLabels(file, labels);
  const agreement = judgeAgreement(labels);
  log(describeAgreement(agreement));
  return agreement;
};
