import { expect, it } from "vitest";
import {
  compareExperiments,
  ExperimentClient,
  importDataset,
  type ExperimentResult,
} from "./index.js";
const dataset = importDataset(
  "d",
  '{"id":"x","input":0,"reference":1}\n{"id":"y","input":1,"reference":1}',
);
const run = (fail = 0) =>
  new ExperimentClient().runExperiment({
    name: "test",
    dataset,
    repetitions: 1,
    taskVersion: "1",
    task: ({ input }) => {
      if (Number(input) < fail) throw Error();
      return input;
    },
    evaluators: [
      {
        id: "m",
        version: "1",
        min: 0,
        max: 1,
        direction: "higher",
        evaluate: ({ output }) => Number(output),
      },
    ],
  });
it("rejects broken grids, definitions and scores", async () => {
  const a = await run(),
    b = await run();
  const m = b.manifest,
    d = m.evaluators[0],
    x = b.executions[0],
    s = x.scores[0];
  const invalid = (candidate: unknown) =>
    expect(() =>
      compareExperiments(dataset, a, candidate as ExperimentResult),
    ).toThrow();
  invalid(a);
  for (const change of [
    { repetitions: 2 },
    { datasetId: "other" },
    { datasetVersion: "bad" },
    { evaluators: [] },
    { evaluators: [d, d] },
  ])
    invalid({ ...b, manifest: { ...m, ...change } });
  for (const change of [
    { exampleId: "new" },
    { repetition: 0 },
    { repetition: 2 },
    { repetition: 1.5 },
    { scores: [] },
    { scores: [s, s] },
    { status: "failed" },
    ...[
      { version: "2" },
      { id: "bad" },
      { score: -1 },
      { score: 2 },
      { score: NaN },
      { status: "invalid_score" },
      { status: "task_failed", score: null },
    ].map((p) => ({ scores: [{ ...s, ...p }] })),
  ])
    invalid({ ...b, executions: [{ ...x, ...change }, b.executions[1]] });
  invalid({ ...b, executions: [x, x] });
  invalid({ ...b, executions: [x] });
  const bad = { ...m, evaluators: [{ ...d, version: "2" }] };
  const other = compareExperiments(dataset, a, {
    ...b,
    manifest: bad,
    executions: b.executions.map((e) => ({
      ...e,
      scores: [{ ...e.scores[0], version: "2" }],
    })),
  });
  expect(other.evaluations[0].status).toBe("incompatible");
});
it("reports paired evidence, suppresses degenerate intervals and checks replay", async () => {
  const a = await run();
  for (const [n, reason] of [
    "constant_difference",
    "single_pair",
    "no_pairs",
  ].entries()) {
    const b = await run(n);
    const result = compareExperiments(dataset, a, b);
    expect(result.evaluations[0]).toMatchObject({
      paired: 2 - n,
      reason,
      interval: null,
      difference: n === 2 ? null : 0,
    });
    expect(compareExperiments(dataset, a, b)).toEqual(result);
  }
  const b = await run();
  const reordered = {
    ...b,
    executions: [...b.executions]
      .reverse()
      .map((e) => ({
        ...e,
        scores: [{ ...e.scores[0], status: "scored" as const, score: 1 }],
      })),
  };
  expect(
    compareExperiments(dataset, a, reordered).evaluations[0],
  ).toMatchObject({
    paired: 2,
    difference: 0.5,
    interval: { low: 0, high: 1 },
  });
  const missing = {
    ...b,
    manifest: {
      ...b.manifest,
      evaluators: [{ ...b.manifest.evaluators[0], id: "other" }],
    },
    executions: b.executions.map((e) => ({
      ...e,
      scores: [{ ...e.scores[0], id: "other" }],
    })),
  };
  expect(
    compareExperiments(dataset, a, missing).evaluations.map((e) => e.status),
  ).toEqual(["incompatible", "incompatible"]);
});
