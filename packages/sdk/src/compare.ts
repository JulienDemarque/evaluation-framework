import { createHash } from "node:crypto";
import {
  canonical,
  importDataset,
  exportDataset,
  type Dataset,
  type Json,
} from "@eval/contracts/dataset";
import type { ExperimentResult } from "./index.js";

type Execution = ExperimentResult["executions"][number];
type Outcome = Execution["scores"][number];
const method = Object.freeze({
  id: "paired-percentile-v1",
  level: 0.95,
  draws: 10000,
  seed: 42,
  generator: "lcg32-1664525-1013904223",
  quantile: "nearest-rank",
  unit: "example",
  missing: "complete-repetitions",
  multiplicity: "pointwise",
  contrast: "candidate-minus-baseline",
});
function digest(source: unknown) {
  return createHash("sha256")
    .update(canonical(source as Json))
    .digest("hex");
}

function index(dataset: Dataset, result: ExperimentResult) {
  const { datasetId, datasetVersion, repetitions, evaluators } =
    result.manifest;
  if (
    datasetId !== dataset.datasetId ||
    datasetVersion !== dataset.version ||
    !Number.isSafeInteger(repetitions) ||
    repetitions < 1 ||
    result.executions.length !== dataset.items.length * repetitions
  )
    throw Error("Incompatible execution plan");
  const definitions = new Map(evaluators.map((d) => [d.id, d]));
  if (!definitions.size || definitions.size !== evaluators.length)
    throw Error("Invalid evaluator list");
  const rows = new Map(
    dataset.items.map((item) => [
      item.id,
      new Map<number, Map<string, Outcome>>(),
    ]),
  );
  for (const execution of result.executions) {
    const { exampleId, repetition, scores } = execution;
    const row = rows.get(exampleId);
    if (
      !row ||
      !Number.isInteger(repetition) ||
      repetition < 1 ||
      repetition > repetitions ||
      row.has(repetition)
    )
      throw Error("Invalid execution slot");
    const values = new Map(scores.map((s) => [s.id, s]));
    if (values.size !== scores.length || values.size !== definitions.size)
      throw Error("Invalid score list");
    for (const d of evaluators) {
      const s = values.get(d.id);
      if (s?.version !== d.version) throw Error("Invalid evaluator identity");
      if (s.status === "scored") {
        if (
          execution.status !== "completed" ||
          !Number.isFinite(s.score) ||
          s.score < d.min ||
          s.score > d.max
        )
          throw Error("Invalid score");
      } else if (
        s.score !== null ||
        (execution.status === "failed"
          ? s.status !== "task_failed"
          : !["invalid_score", "evaluator_failed"].includes(s.status))
      )
        throw Error("Invalid missing score");
    }
    row.set(repetition, values);
  }
  return { definitions, rows };
}
// Use the same canonical IDs for live spans, checkpoint slots and archives.
export function hasCanonicalTrace(traceId: string, spanId: string) {
  return (
    typeof traceId === "string" &&
    typeof spanId === "string" &&
    /^(?!0{32}$)[0-9a-f]{32}$/.test(traceId) &&
    /^(?!0{16}$)[0-9a-f]{16}$/.test(spanId)
  );
}

// Structural checks for a trusted SDK result before archival.
export function validateExperiment(dataset: Dataset, result: ExperimentResult) {
  index(dataset, result);
  const traces = new Set<string>();
  for (const execution of result.executions) {
    const { traceId, spanId, status } = execution;
    if (!hasCanonicalTrace(traceId, spanId) || traces.has(traceId))
      throw Error("Invalid execution trace");
    if (
      !["completed", "failed"].includes(status) ||
      (status === "completed") !== Object.hasOwn(execution, "output")
    )
      throw Error("Invalid prediction");
    traces.add(traceId);
  }
}
function mean(xs: number[]) {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
function estimate(deltas: number[]) {
  if (!deltas.length)
    return { difference: null, interval: null, reason: "no_pairs" };
  const difference = mean(deltas);
  if (deltas.length === 1)
    return { difference, interval: null, reason: "single_pair" };
  if (
    deltas.every(
      (d) =>
        Math.abs(d - deltas[0]) <=
        8 * Number.EPSILON * Math.max(Math.abs(d), Math.abs(deltas[0])),
    )
  )
    return { difference, interval: null, reason: "constant_difference" };
  let state: number = method.seed;
  const samples = new Float64Array(method.draws);
  for (let i = 0; i < samples.length; i++) {
    let sum = 0;
    for (let j = 0; j < deltas.length; j++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      sum += deltas[Math.floor((state / 4294967296) * deltas.length)];
    }
    samples[i] = sum / deltas.length;
  }
  samples.sort();
  return {
    difference,
    interval: { low: samples[249], high: samples[9749] },
    reason: null,
  };
}
function completeMean(outcomes: Outcome[]) {
  return outcomes.some((s) => s.score === null)
    ? null
    : mean(outcomes.map((s) => s.score!));
}
// Inputs are local SDK results, not an authorization boundary for uploaded JSON.
export function pairExperiments(
  dataset: Dataset,
  baseline: ExperimentResult,
  candidate: ExperimentResult,
) {
  const pinned = importDataset(dataset.datasetId, exportDataset(dataset));
  const a = baseline.manifest,
    b = candidate.manifest;
  if (
    dataset.version !== pinned.version ||
    a.id === b.id ||
    a.repetitions !== b.repetitions
  )
    throw Error("Incompatible experiments");
  const left = index(pinned, baseline),
    right = index(pinned, candidate);
  const ids = new Set([
    ...left.definitions.keys(),
    ...right.definitions.keys(),
  ]);
  const evaluations = Array.from(ids, (id) => {
    const first = left.definitions.get(id),
      second = right.definitions.get(id);
    if (!first || !second || digest(first) !== digest(second))
      return { id, status: "incompatible" as const };
    const eligible: { baseline: number; candidate: number; delta: number }[] =
      [];
    const examples = pinned.items.map(({ id: exampleId }) => {
      const repetitions = Array.from({ length: a.repetitions }, (_, i) => ({
        repetition: i + 1,
        baseline: left.rows
          .get(exampleId)!
          .get(i + 1)!
          .get(id)!,
        candidate: right.rows
          .get(exampleId)!
          .get(i + 1)!
          .get(id)!,
      }));
      const x = completeMean(repetitions.map((r) => r.baseline)),
        y = completeMean(repetitions.map((r) => r.candidate));
      const included = x !== null && y !== null;
      if (included)
        eligible.push({
          baseline: x,
          candidate: y,
          delta: mean(
            repetitions.map((r) => r.candidate.score! - r.baseline.score!),
          ),
        });
      return { exampleId, repetitions, baseline: x, candidate: y, included };
    });
    return {
      id,
      status: "compatible" as const,
      definition: first,
      examples,
      total: examples.length,
      paired: eligible.length,
      baseline: eligible.length ? mean(eligible.map((p) => p.baseline)) : null,
      candidate: eligible.length
        ? mean(eligible.map((p) => p.candidate))
        : null,
      deltas: eligible.map((p) => p.delta),
    };
  });
  return {
    method,
    baseline: { manifest: a, checksum: digest(baseline) },
    candidate: { manifest: b, checksum: digest(candidate) },
    evaluations,
  };
}

export function compareExperiments(
  dataset: Dataset,
  baseline: ExperimentResult,
  candidate: ExperimentResult,
) {
  const report = pairExperiments(dataset, baseline, candidate);
  return {
    ...report,
    evaluations: report.evaluations.map((e) => {
      if (e.status === "incompatible") return e;
      const { deltas, ...evidence } = e;
      return { ...evidence, ...estimate(deltas) };
    }),
  };
}
