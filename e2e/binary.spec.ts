import { test, expect } from "@playwright/test";
import {
  ExperimentClient,
  importDataset,
  testBinaryEvaluators,
} from "@eval/sdk";

test("STATS-02 test a paired binary family with repeated SDK predictions and selective failures", async () => {
  const dataset = importDataset(
    "binary",
    Array.from({ length: 10 }, (_, input) =>
      JSON.stringify({ id: String(input), input, reference: 1 }),
    ).join("\n"),
  );
  const family = ["regression", "unavailable", "unchanged", "improvement"];
  const run = (candidate: boolean, repetitions = 3, version = "1") =>
    new ExperimentClient().runExperiment({
      dataset,
      name: candidate ? "candidate" : "baseline",
      taskVersion: "1",
      repetitions,
      task: ({ repetition }) =>
        Number(repetition === 1 ? !candidate : candidate),
      evaluators: [...family, "fractional"].map((id) => ({
        id,
        version,
        min: 0,
        max: 1,
        direction: "higher" as const,
        evaluate: ({ input, output, repetition }) => {
          if (id === "fractional") return 0.5;
          if (id === "unchanged") return 1;
          if (
            candidate &&
            repetition === 2 &&
            (id === "unavailable" || (id === "regression" && input === 9))
          )
            throw Error("missing judgment");
          if (id === "regression" && Number(input) < 8)
            return 1 - Number(output);
          return Number(output);
        },
      })),
    });
  const a = await run(false);
  const b = await run(true);
  const report = testBinaryEvaluators(dataset, a, b, family);
  expect(report.familySize).toBe(4);
  const assumptions = report.assumptions.join(" ");
  expect(assumptions).toMatch(/independent/i);
  expect(assumptions).toMatch(/missing/i);
  expect(assumptions).toMatch(/prespecify/i);
  expect(report.baseline.manifest.id).toBe(a.manifest.id);
  expect(report.candidate.manifest.id).toBe(b.manifest.id);
  expect(report.baseline.checksum).toMatch(/^[a-f0-9]{64}$/);
  expect(report.candidate.checksum).toMatch(/^[a-f0-9]{64}$/);
  expect(report.baseline.checksum).not.toBe(report.candidate.checksum);
  // Among 2^9 equally likely discordance directions, 2*(1+9) are
  // at least as extreme as 8:1. For 10:0 only the two extremes qualify.
  // Holm ranks 10:0 first, keeping the unavailable test in the family.
  expect(report.tests).toMatchObject([
    {
      id: "regression",
      version: "1",
      paired: 9,
      excluded: ["9"],
      gains: 1,
      losses: 8,
      difference: expect.closeTo(-7 / 9, 12),
      p: 20 / 512,
      adjustedP: 60 / 512,
    },
    {
      id: "unavailable",
      paired: 0,
      excluded: dataset.items.map((x) => x.id),
      difference: null,
      p: null,
      adjustedP: null,
    },
    {
      id: "unchanged",
      paired: 10,
      excluded: [],
      gains: 0,
      losses: 0,
      difference: 0,
      p: 1,
      adjustedP: 1,
    },
    {
      id: "improvement",
      paired: 10,
      excluded: [],
      gains: 10,
      losses: 0,
      difference: 1,
      p: 2 / 1024,
      adjustedP: 8 / 1024,
    },
  ]);
  const sparseFamily = ["improvement"];
  sparseFamily.length = 2;
  for (const ids of [
    sparseFamily,
    new Array<string>(1),
    [],
    ["unchanged", "unchanged"],
    ["fractional"],
    ["unknown"],
  ])
    expect(() => testBinaryEvaluators(dataset, a, b, ids)).toThrow();
  const changed = await run(true, 3, "2");
  expect(() => testBinaryEvaluators(dataset, a, changed, family)).toThrow();
  const evenA = await run(false, 2);
  const evenB = await run(true, 2);
  expect(() => testBinaryEvaluators(dataset, evenA, evenB, family)).toThrow();
});
