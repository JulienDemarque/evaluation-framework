import { expect, it } from "vitest";
import {
  createQualityGate,
  ExperimentClient,
  importDataset,
  type GatePolicy,
} from "./index.js";

const dataset = importDataset(
  "private",
  ["x", "y"]
    .map((id, i) => JSON.stringify({ id, input: i, reference: "private" }))
    .join("\n"),
);
const rule = {
  id: "metric",
  version: "1",
  min: 0,
  max: 1,
  direction: "higher" as const,
  maxMeanDrop: 0,
  maxRegressions: 0,
};
const plan: GatePolicy = {
  policyVersion: "v1",
  datasetId: dataset.datasetId,
  datasetVersion: dataset.version,
  baselineTask: "a",
  candidateTask: "b",
  minimumExamples: 2,
  repetitions: 3,
  rules: [rule],
};
const run = (
  taskVersion: string,
  scores: number[],
  direction: "lower" | "higher" = "higher",
) =>
  new ExperimentClient().runExperiment({
    dataset,
    name: "private",
    taskVersion,
    repetitions: 3,
    task: () => "private",
    evaluators: [
      {
        ...rule,
        direction,
        evaluate: ({ input, repetition }) =>
          scores[Number(input) * 3 + repetition - 1],
      },
    ],
  });
it("rejects invalid policies, changed pins and malformed results", async () => {
  for (const invalid of [
    { rules: [] },
    { rules: [rule, rule] },
    { unknown: "bad" },
    { minimumExamples: 0 },
    { policyVersion: " broken " },
    { rules: [{ ...rule, min: 1 }] },
    { rules: [{ ...rule, maxMeanDrop: -1 }] },
  ])
    expect(() => createQualityGate({ ...plan, ...invalid })).toThrow();
  const a = await run("a", []),
    b = await run("b", []);
  for (const change of [
    { datasetId: "other" },
    { datasetVersion: "a".repeat(64) },
    { baselineTask: "other" },
    { candidateTask: "other" },
    { repetitions: 4 },
  ])
    expect(() =>
      createQualityGate({ ...plan, ...change })(dataset, a, b),
    ).toThrow("plan");
  for (const change of [
    { id: "absent" },
    { version: "2" },
    { min: -1 },
    { max: 2 },
    { direction: "lower" as const },
  ])
    expect(() =>
      createQualityGate({ ...plan, rules: [{ ...rule, ...change }] })(
        dataset,
        a,
        b,
      ),
    ).toThrow("evaluator");
  const gate = createQualityGate(plan);
  expect(() =>
    gate(dataset, a, { ...b, executions: b.executions.slice(1) }),
  ).toThrow();
  expect(() => gate(dataset, a, b)).not.toThrow();
  expect(gate(dataset, a, b).metrics[0]).toMatchObject({
    paired: 0,
    difference: null,
    interval: null,
    intervalReason: "no_pairs",
    status: "insufficient",
  });
});
it("isolates the policy and exports only aggregate evidence", async () => {
  const input = structuredClone(plan);
  const gate = createQualityGate(input);
  input.rules[0].maxRegressions = 2;
  const a = await run("a", [1, 1, 1, 0, 0, 0]),
    b = await run("b", [0, 0, 0, 1, 1, 1]);
  const report = gate(dataset, a, b);
  expect(report).toMatchObject({
    status: "fail",
    exitCode: 1,
    metrics: [
      {
        regressions: 1,
        maxRegressions: 0,
        difference: 0,
        reasons: ["regression_count"],
        interval: { low: -1, high: 1 },
      },
    ],
  });
  expect(JSON.stringify(report)).not.toMatch(
    /private|traceId|exampleId|parameters|spanId|output|reference|input/,
  );
  expect(report).toEqual(createQualityGate(plan)(dataset, a, b));
  expect(createQualityGate(input)(dataset, a, b)).toMatchObject({
    exitCode: 0,
    status: "pass",
  });
  expect(createQualityGate(input)(dataset, a, b).policyChecksum).not.toBe(
    report.policyChecksum,
  );
  expect(
    createQualityGate({ ...plan, minimumExamples: 3 })(dataset, a, b),
  ).toMatchObject({ exitCode: 2, metrics: [{ reasons: ["too_few_pairs"] }] });
  const missing = await run("b", [0, 0, 0, 1, 1]);
  expect(
    createQualityGate({ ...plan, minimumExamples: 1 })(dataset, a, missing),
  ).toMatchObject({
    exitCode: 2,
    metrics: [{ paired: 1, reasons: ["missing_scores"] }],
  });
});
it("uses observed mean limits in score units and handles decimal rounding", async () => {
  const a = await run("a", [0.1, 0.2, 0.3, 0, 0, 0], "lower"),
    b = await run("b", [0.3, 0.2, 0.1, 0.5, 0.5, 0.5], "lower");
  const lower = { ...rule, direction: "lower" as const, maxRegressions: 1 };
  expect(
    createQualityGate({ ...plan, rules: [lower] })(dataset, a, b).metrics[0],
  ).toMatchObject({ regressions: 1, difference: 0.25, reasons: ["mean_drop"] });
  expect(
    createQualityGate({ ...plan, rules: [{ ...lower, maxMeanDrop: 0.25 }] })(
      dataset,
      a,
      b,
    ),
  ).toMatchObject({ status: "pass", exitCode: 0 });
});
