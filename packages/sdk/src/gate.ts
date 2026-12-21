import { createHash } from "node:crypto";
import { z } from "zod";
import { canonical, type Dataset } from "@eval/contracts/dataset";
import type { ExperimentResult } from "./index.js";
import { compareExperiments, validateExperiment } from "./compare.js";

const label = z
  .string()
  .min(1)
  .refine((s) => s.trim() === s);
const rule = z
  .strictObject({
    id: label,
    version: label,
    direction: z.enum(["higher", "lower"]),
    min: z.number(),
    max: z.number(),
    maxMeanDrop: z.number().nonnegative(),
    maxRegressions: z.int().nonnegative(),
  })
  .refine((r) => r.min < r.max);
const schema = z
  .strictObject({
    policyVersion: label,
    datasetId: label,
    datasetVersion: z.string().regex(/^[a-f0-9]{64}$/),
    baselineTask: label,
    candidateTask: label,
    repetitions: z.int().positive(),
    minimumExamples: z.int().positive(),
    rules: z.array(rule).min(1),
  })
  .refine((p) => new Set(p.rules.map((r) => r.id)).size === p.rules.length);
export type GatePolicy = z.input<typeof schema>;

function exceeds(drop: number, limit: number, a: number, b: number) {
  return (
    drop - limit >
    8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), limit)
  );
}

// Compile a detached policy before the caller dispatches either experiment.
export function createQualityGate(input: GatePolicy) {
  const plan = schema.parse(input);
  const policyChecksum = createHash("sha256")
    .update(canonical(plan))
    .digest("hex");
  return (
    dataset: Dataset,
    baseline: ExperimentResult,
    candidate: ExperimentResult,
  ) => {
    if (
      dataset.datasetId !== plan.datasetId ||
      dataset.version !== plan.datasetVersion ||
      baseline.manifest.taskVersion !== plan.baselineTask ||
      candidate.manifest.taskVersion !== plan.candidateTask ||
      baseline.manifest.repetitions !== plan.repetitions
    )
      throw Error("Gate plan mismatch");
    validateExperiment(dataset, baseline);
    validateExperiment(dataset, candidate);
    const report = compareExperiments(dataset, baseline, candidate);
    const metrics = plan.rules.map((rule) => {
      const e = report.evaluations.find((e) => e.id === rule.id);
      if (
        e?.status !== "compatible" ||
        e.definition.version !== rule.version ||
        e.definition.direction !== rule.direction ||
        e.definition.min !== rule.min ||
        e.definition.max !== rule.max
      )
        throw Error("Incompatible gate evaluator");
      const sign = rule.direction === "higher" ? 1 : -1;
      let regressions = 0;
      for (const row of e.examples) {
        if (!row.included) continue;
        const a = row.baseline!,
          b = row.candidate!;
        if (exceeds(sign * (a - b), 0, a, b)) regressions++;
      }
      const reasons: string[] = [];
      if (e.paired !== e.total) reasons.push("missing_scores");
      if (e.paired < plan.minimumExamples) reasons.push("too_few_pairs");
      const insufficient = reasons.length > 0;
      if (!insufficient) {
        if (
          exceeds(
            -sign * e.difference!,
            rule.maxMeanDrop,
            e.baseline!,
            e.candidate!,
          )
        )
          reasons.push("mean_drop");
        if (regressions > rule.maxRegressions) reasons.push("regression_count");
      }
      return {
        ...rule,
        paired: e.paired,
        total: e.total,
        baseline: e.baseline,
        candidate: e.candidate,
        difference: e.difference,
        interval: e.interval,
        intervalReason: e.reason,
        regressions,
        reasons,
        status: insufficient
          ? "insufficient"
          : reasons.length
            ? "fail"
            : "pass",
      };
    });
    const status = metrics.some((m) => m.status === "insufficient")
      ? "insufficient"
      : metrics.some((m) => m.status === "fail")
        ? "fail"
        : "pass";
    return {
      method: "observed-pairs-v1",
      policyVersion: plan.policyVersion,
      policyChecksum,
      datasetVersion: plan.datasetVersion,
      minimumExamples: plan.minimumExamples,
      repetitions: plan.repetitions,
      baselineChecksum: report.baseline.checksum,
      candidateChecksum: report.candidate.checksum,
      intervalMethod: report.method,
      metrics,
      status,
      exitCode: { pass: 0, fail: 1, insufficient: 2 }[status],
      scope:
        "Observed examples only. Pointwise intervals are descriptive and do not determine the gate.",
    };
  };
}
