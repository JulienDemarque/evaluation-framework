import { expect, it } from "vitest";
import {
  ExperimentClient,
  importDataset,
  testBinaryEvaluators,
} from "./index.js";
import { exactMcNemar } from "./binary.js";
it("uses a symmetric conditional binomial tail and guards the numeric range", () => {
  expect(exactMcNemar(0, 0)).toBe(1);
  expect(exactMcNemar(3, 3)).toBe(1);
  expect(exactMcNemar(1, 9)).toBe(22 / 1024);
  expect(exactMcNemar(9, 1)).toBe(22 / 1024);
  expect(exactMcNemar(0, 1023)).toBe(2 ** -1022);
  expect(exactMcNemar(512, 511)).toBe(1);
  expect(() => exactMcNemar(1024, 0)).toThrow();
});
const dataset = importDataset(
  "d",
  Array.from({ length: 10 }, (_, i) =>
    JSON.stringify({ id: String(i), input: i, reference: 1 }),
  ).join("\n"),
);
const run = (candidate = false, repetitions = 3, value = 1) =>
  new ExperimentClient().runExperiment({
    name: "test",
    taskVersion: "1",
    dataset,
    repetitions,
    task: ({ input }) => input,
    evaluators: ["a", "b", "c", "d"].map((id, i) => ({
      id,
      version: "1",
      min: 0,
      max: 1,
      direction: "higher" as const,
      evaluate: ({ output, repetition }) => {
        if (id === "d" && candidate) throw Error();
        if (repetition === 3) return 0;
        if (output === 0) return candidate ? 0 : 1;
        return candidate && Number(output) <= 9 - i ? value : 0;
      },
    })),
  });
it("retains missing tests in Holm and restores input order", async () => {
  const a = await run(),
    b = await run(true);
  const family = ["c", "d", "a", "b"];
  const { tests } = testBinaryEvaluators(dataset, a, b, family);
  expect(tests.map((t) => t.id)).toEqual(family);
  expect(tests.map((t) => t.adjustedP)).toEqual([
    (2 * 18) / 256,
    null,
    (4 * 22) / 1024,
    (3 * 20) / 512,
  ]);
  expect(tests[1]).toMatchObject({
    paired: 0,
    difference: null,
    p: null,
    adjustedP: null,
  });
  expect(tests[2]).toMatchObject({
    paired: 10,
    gains: 9,
    losses: 1,
    difference: 0.8,
  });
  expect(
    testBinaryEvaluators(dataset, a, await run(), family).tests[3].adjustedP,
  ).toBe(1);
});
it("rejects invalid families and measurements", async () => {
  const a = await run(),
    b = await run(true);
  const partial = ["a"];
  partial.length = 2;
  for (const family of [[], ["a", "a"], ["bad"], new Array<string>(1), partial])
    expect(() => testBinaryEvaluators(dataset, a, b, family)).toThrow();
  const even = await run(false, 2),
    fraction = await run(true, 3, 0.5);
  expect(() => testBinaryEvaluators(dataset, even, b, ["a"])).toThrow();
  expect(() => testBinaryEvaluators(dataset, a, fraction, ["a"])).toThrow();
  for (const change of [
    { min: -1 },
    { max: 2 },
    { direction: "lower" as const },
  ]) {
    const [left, right] = structuredClone([a, b]);
    for (const result of [left, right])
      Object.assign(
        result.manifest.evaluators[0],
        { min: 0, max: 1, direction: "higher" },
        change,
      );
    expect(() => testBinaryEvaluators(dataset, left, right, ["a"])).toThrow();
  }
});
