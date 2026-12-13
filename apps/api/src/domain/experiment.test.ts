import { it, expect } from "vitest";
import { importDataset } from "./dataset.js";
import { evaluate, pairRuns } from "./experiment.js";

const data = importDataset(
  "set",
  [
    { id: "a", input: "A", reference: { b: 1, a: 2 } },
    { id: "b", input: "B", reference: null },
  ]
    .map((x) => JSON.stringify(x))
    .join("\n"),
);
const base = {
  projectId: "demo",
  experimentId: "exp",
  runId: "one",
  variantId: "baseline",
  variantVersion: "v1",
  parameters: { seed: 4 },
};
const now = () => new Date(0);

it("freezes outputs and configuration, hides references and preserves exact reproducible scores", async () => {
  const output = { a: 2, b: 1 };
  const parameters = { seed: 4 };
  const seen: string[][] = [];
  const task = evaluate(
    { ...base, parameters },
    data,
    async (item) => {
      seen.push(Object.keys(item));
      return item.id === "a" ? output : null;
    },
    { now },
  );
  parameters.seed = 42;
  const run = await task;
  output.b = 10;
  expect(seen).toEqual([
    ["id", "input"],
    ["id", "input"],
  ]);
  expect(run.parameters).toEqual({ seed: 4 });
  expect("output" in run.results[0] && run.results[0].output).toEqual({
    a: 2,
    b: 1,
  });
  expect(run.results.map((r) => r.score)).toEqual([1, 1]);
  expect(run).toMatchObject({
    datasetVersion: data.version,
    evaluator: { id: "exact-json", version: "1" },
  });
  expect(run.results[0].attempts[0].startedAt).toBe("1970-01-01T00:00:00.000Z");
  expect(
    Object.isFrozen("output" in run.results[0] && run.results[0].output),
  ).toBe(true);
  expect(Object.isFrozen(run.results)).toBe(true);
});

it("keeps failures distinct from zero scores, censors errors and pairs by item ID", async () => {
  let calls = 0;
  const left = await evaluate(
    base,
    data,
    async (item) => {
      if (++calls === 1 || item.id === "b") throw Error("private");
      return false;
    },
    { maxAttempts: 2, now },
  );
  expect(left.results[0].attempts.map((a) => a.status)).toEqual([
    "failed",
    "completed",
  ]);
  expect(left.results[1].attempts).toHaveLength(2);
  expect(JSON.stringify(left)).not.toContain("private");
  const right = await evaluate(
    { ...base, runId: "two" },
    data,
    async () => null,
  );
  expect(
    pairRuns(left, { ...right, results: [...right.results].reverse() }),
  ).toEqual([
    { itemId: "a", left: 0, right: 0 },
    { itemId: "b", left: null, right: 1 },
  ]);
  for (const change of [
    { projectId: "other" },
    { datasetId: "other" },
    { datasetVersion: "other" },
    { experimentId: "other" },
    { runId: "one" },
    { results: [right.results[0], right.results[0]] },
    { results: [] },
  ]) {
    expect(() => pairRuns(left, { ...right, ...change })).toThrow();
  }
});

it("rejects invalid config and records non-JSON outputs without retrying", async () => {
  const predict = async () => NaN;
  await expect(
    evaluate(base, data, predict, { maxAttempts: 0 }),
  ).rejects.toThrow();
  await expect(
    evaluate({ ...base, runId: " " }, data, predict),
  ).rejects.toThrow();
  const run = await evaluate(base, data, predict, { maxAttempts: 3 });
  expect(run.results[0]).toMatchObject({
    status: "failed",
    score: null,
    attempts: [{ status: "invalid_output" }],
  });
});
