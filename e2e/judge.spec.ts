import { test, expect } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importDataset } from "../apps/api/src/domain/dataset.js";
import { evaluate, pairRuns } from "../apps/api/src/domain/experiment.js";
import { judgeRun } from "../apps/api/src/domain/judge.js";
import { openStore } from "../apps/api/src/store.js";

const dataset = importDataset(
  "numbers",
  Array.from({ length: 7 }, (_, input) =>
    JSON.stringify({ id: String(input), input, reference: input + 1 }),
  ).join("\n"),
);
const rubric = {
  id: "accuracy",
  version: "1",
  text: "Accept exactly the reference.",
};
const config = {
  runId: "judged",
  provider: "synthetic",
  modelRevision: "model-v1",
  rubric,
};
const source = () =>
  evaluate(
    {
      projectId: "demo",
      experimentId: "add",
      runId: "source",
      variantId: "fixture",
      variantVersion: "1",
      parameters: {},
    },
    dataset,
    async ({ input }) => {
      if (input === 6) throw Error("prediction unavailable");
      return Number(input) + 2;
    },
  );

test("JUDGE-01 judge successful predictions and isolate malformed or failed judgments", async () => {
  const original = await source();
  const requests: unknown[] = [];
  const judged = await judgeRun(original, config, async (request) => {
    requests.push(request);
    switch (request.input) {
      case 0:
        return { judgment: { score: 0, rationale: "  mismatch  " } };
      case 1:
        return { judgment: { score: "1", rationale: "wrong type" } };
      case 2:
        return { judgment: { score: 0.5, rationale: "fraction" } };
      case 3:
        return { judgment: { score: 1, rationale: "   " } };
      case 4:
        return { judgment: { score: 1, rationale: "x".repeat(2001) } };
      default:
        throw Error("sensitive provider message");
    }
  });
  expect(requests).toHaveLength(6);
  for (let input = 0; input < 6; input++)
    expect(requests).toContainEqual(
      expect.objectContaining({
        input,
        reference: input + 1,
        prediction: input + 2,
        rubric,
      }),
    );
  for (const [i, result] of original.results.entries()) {
    const { score, ...prediction } = result;
    expect(score).toBe(i === 6 ? null : 0);
    expect(judged.results[i]).toMatchObject(prediction);
  }
  expect(judged.results.map((r) => r.score)).toEqual([
    0,
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
  expect(judged.results.map((r) => r.judgment?.status)).toEqual([
    "completed",
    "invalid_output",
    "invalid_output",
    "invalid_output",
    "invalid_output",
    "failed",
    "skipped",
  ]);
  expect(judged.results[0].judgment?.rationale).toBe("mismatch");
  expect(JSON.stringify(judged)).not.toContain("sensitive provider message");
});

test("JUDGE-02 recover immutable judgment evidence and pricing without rejudging", async () => {
  const original = await source();
  const pricing = { version: "fees-1", inputMicros: 2, outputMicros: 5 };
  const usage = { inputTokens: 7, outputTokens: 3 };
  const judgment = { score: 1, rationale: "x".repeat(2000) };
  let calls = 0;
  const judged = await judgeRun(
    original,
    { ...config, pricing },
    async ({ input }) => {
      calls++;
      if (input === 1)
        return { judgment: { score: 2, rationale: "out of range" }, usage };
      if (input === 2)
        return { judgment, usage: { ...usage, inputTokens: -1 } };
      if (input === 3) return { judgment };
      if (input === 4)
        return { judgment, usage: { ...usage, outputTokens: 0.5 } };
      return { judgment, usage };
    },
  );
  expect(judged.evaluator).toMatchObject({
    provider: config.provider,
    modelRevision: config.modelRevision,
    rubric,
    pricing,
    id: expect.any(String),
    version: expect.any(String),
  });
  expect(judged.results[0]).toMatchObject({
    score: 1,
    judgment: {
      status: "completed",
      usage,
      costMicros: 29,
      startedAt: expect.any(String),
      finishedAt: expect.any(String),
    },
  });
  expect(judged.results[1]).toMatchObject({
    score: null,
    judgment: { status: "invalid_output", usage, costMicros: 29 },
  });
  for (const i of [2, 4])
    expect(judged.results[i].judgment).toMatchObject({
      status: "invalid_usage",
      costMicros: null,
    });
  expect(judged.results[3].judgment).toMatchObject({
    usage: null,
    costMicros: null,
  });
  const another = await judgeRun(
    original,
    { ...config, runId: "different", modelRevision: "model-v2" },
    async () => ({ judgment, usage }),
  );
  expect(another.results[0].judgment).toMatchObject({
    usage,
    costMicros: null,
  });
  expect(another.evaluator.version).not.toBe(judged.evaluator.version);
  expect(() => pairRuns(judged, another)).toThrow();
  const dir = await mkdtemp(join(tmpdir(), "judge-story-"));
  try {
    const first = await openStore(dir);
    try {
      await first.history.saveDataset("demo", dataset);
      await first.history.saveRun("demo", original);
      await first.history.saveRun("demo", judged);
    } finally {
      await first.close();
    }
    const reopened = await openStore(dir);
    try {
      expect(
        await reopened.history.loadRun("other", judged.runId),
      ).toBeUndefined();
      const restored = await reopened.history.loadRun("demo", judged.runId);
      expect(restored).toStrictEqual(judged);
      for (const run of [judged, restored!]) {
        expect(Object.isFrozen(run.evaluator)).toBe(true);
        expect(
          "rubric" in run.evaluator && Object.isFrozen(run.evaluator.rubric),
        ).toBe(true);
        expect(
          "pricing" in run.evaluator && Object.isFrozen(run.evaluator.pricing),
        ).toBe(true);
        expect(Object.isFrozen(run.results[0].judgment)).toBe(true);
        expect(Object.isFrozen(run.results[0].judgment?.usage)).toBe(true);
      }
      expect(calls).toBe(6);
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
