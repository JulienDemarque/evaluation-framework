import { expect, test } from "@playwright/test";
import { ExperimentClient, compareExperiments, importDataset } from "@eval/sdk";
test("STATS-01 compare repeated SDK executions per evaluator against rational bootstrap fixtures", async () => {
  const changes = [-3, 0, 1, 2, 0, 1, -1, 3, 1, 2, 3, 2];
  const dataset = importDataset(
    "benchmark",
    changes
      .map((input, i) => JSON.stringify({ input, id: String(i), reference: 1 }))
      .join("\n"),
  );
  const run = (candidate: boolean, failAfter = 12) =>
    new ExperimentClient().runExperiment({
      dataset,
      name: candidate ? "new" : "old",
      taskVersion: "1",
      repetitions: 3,
      task: ({ input, repetition }) =>
        Number((candidate ? 1 : -1) * Number(input) >= repetition),
      evaluators: ["exact", "quality"].map((id) => ({
        id,
        version: "1",
        min: 0,
        max: 1,
        direction: "higher" as const,
        evaluate: ({ exampleId, repetition, output }) => {
          if (
            candidate &&
            id === "quality" &&
            Number(exampleId) >= failAfter &&
            repetition === 2
          )
            throw Error("missing");
          return Number(output);
        },
      })),
    });
  const a = await run(false),
    b = await run(true, 11);
  const shuffled = { ...b, executions: [...b.executions].reverse() };
  const result = compareExperiments(dataset, a, shuffled);
  expect(result.evaluations).toEqual(
    compareExperiments(dataset, a, b).evaluations,
  );
  expect(result.method).toMatchObject({
    draws: 10000,
    seed: 42,
    unit: "example",
    level: 0.95,
  });
  expect(result.baseline.checksum).toMatch(/^[a-f0-9]{64}$/);
  expect(result.candidate.checksum).not.toBe(result.baseline.checksum);
  for (const [i, [paired, difference, low, high]] of [
    [12, 11 / 36, -1 / 36, 11 / 18],
    [11, 3 / 11, -2 / 33, 19 / 33],
  ].entries()) {
    const x = result.evaluations[i];
    expect(x.paired).toBe(paired);
    expect(x.difference).toBeCloseTo(difference, 12);
    expect(x.interval?.low).toBeCloseTo(low, 12);
    expect(x.interval?.high).toBeCloseTo(high, 12);
    expect(x.examples?.[0].repetitions[0]).toMatchObject({
      baseline: { score: 1 },
      candidate: { score: 0 },
    });
  }
  expect(result.evaluations[1].examples?.[11]).toMatchObject({
    included: false,
    candidate: null,
  });
  expect(
    result.evaluations[1].examples?.[11].repetitions[1].candidate.status,
  ).toBe("evaluator_failed");
  for (const n of [0, 1]) {
    const report = compareExperiments(dataset, a, await run(true, n));
    expect(report.evaluations[1]).toMatchObject({
      paired: n,
      interval: null,
      difference: n ? -1 : null,
    });
  }
  expect(() =>
    compareExperiments({ ...dataset, version: "changed" }, a, b),
  ).toThrow();
  for (const broken of [
    a,
    { ...b, manifest: { ...b.manifest, repetitions: 2 } },
    { ...b, executions: b.executions.slice(1) },
    { ...b, executions: [b.executions[1], ...b.executions.slice(1)] },
  ])
    expect(() => compareExperiments(dataset, a, broken)).toThrow();
});

test("STATS-01 suppress constant one-third effects and incompatible metrics", async () => {
  const dataset = importDataset(
    "thirds",
    [0, 1, 2]
      .map((input) =>
        JSON.stringify({ input, id: String(input), reference: 1 }),
      )
      .join("\n"),
  );
  const run = (offset: number) =>
    new ExperimentClient().runExperiment({
      dataset,
      name: "thirds",
      taskVersion: String(offset),
      repetitions: 3,
      task: ({ input, repetition }) =>
        Number(repetition <= Number(input) + offset),
      evaluators: (offset
        ? ["exact", "changed"]
        : ["exact", "changed", "removed"]
      ).map((id) => ({
        id,
        version: id === "changed" ? String(offset) : "1",
        min: 0,
        max: 1,
        direction: "higher" as const,
        evaluate: ({ output }) => Number(output),
      })),
    });
  const report = compareExperiments(dataset, await run(0), await run(1));
  expect(report.evaluations).toMatchObject([
    {
      id: "exact",
      difference: 1 / 3,
      interval: null,
      reason: "constant_difference",
    },
    { id: "changed", status: "incompatible" },
    { id: "removed", status: "incompatible" },
  ]);
});
