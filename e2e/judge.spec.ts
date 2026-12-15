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

import { gradeSynthetic } from "../apps/api/src/grade.js";
const policy = {
  runId: "synthetic",
  rubric,
  pricing: { version: "test", inputMicros: 1, outputMicros: 2 },
  maxCalls: 6,
  maxMicros: 200000,
};
function completion(
  content: string,
  usage: unknown = {
    prompt_tokens: 10,
    completion_tokens: 5,
    total_tokens: 15,
  },
) {
  return Response.json({
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
    usage,
  });
}
const valid = JSON.stringify({ score: 0, rationale: "Mismatch" });

test("PROVIDER-01 pass a pinned structured request through the synthetic SDK transport", async () => {
  const requests: unknown[] = [];
  const run = await gradeSynthetic(await source(), policy, async (payload) => {
    requests.push(payload);
    if (requests.length === 3) throw Error("private provider failure");
    return completion(requests.length === 1 ? valid : "bad json");
  });
  expect(requests).toHaveLength(3);
  expect(requests[0]).toMatchObject({
    model: "gpt-4o-mini-2024-07-18",
    max_tokens: 1024,
    messages: [
      { role: "system", content: JSON.stringify(rubric) },
      {
        role: "user",
        content: JSON.stringify({ input: 0, reference: 1, prediction: 2 }),
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        schema: {
          required: ["score", "rationale"],
          additionalProperties: false,
        },
      },
    },
  });
  expect(run.results[0]).toMatchObject({
    score: 0,
    judgment: { status: "completed", rationale: "Mismatch" },
  });
  expect(run.results[1]).toMatchObject({
    score: null,
    judgment: {
      status: "invalid_output",
      usage: { inputTokens: 10, outputTokens: 5 },
      costMicros: 20,
    },
  });
  expect(run.results[2].judgment?.status).toBe("failed");
  expect(run.results[3].judgment?.skipReason).toBe("uncertain");
  expect(JSON.stringify(run)).not.toContain("private provider failure");
});

test("BUDGET-01 settle usage before reserving another call and retain skipped outcomes", async () => {
  const original = await source();
  let calls = 0;
  const send = async () => {
    calls++;
    return completion(valid);
  };
  for (const overrides of [
    { pricing: undefined },
    { maxCalls: -1 },
    { maxMicros: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    await expect(
      gradeSynthetic(
        original,
        { ...policy, ...overrides } as typeof policy,
        send,
      ),
    ).rejects.toThrow();
  }
  expect(calls).toBe(0);
  const run = await gradeSynthetic(
    original,
    { ...policy, maxMicros: 130068 },
    send,
  );
  expect(calls).toBe(2);
  expect(run.evaluator.budget).toEqual({
    maxCalls: 6,
    maxMicros: 130068,
    maxInputTokens: 128000,
    maxOutputTokens: 1024,
  });
  expect(run.results.map((r) => r.judgment?.skipReason)).toEqual([
    undefined,
    undefined,
    "cost",
    "cost",
    "cost",
    "cost",
    "prediction",
  ]);
  expect(
    run.results
      .slice(2)
      .every((r) => r.score === null && r.judgment?.startedAt === null),
  ).toBe(true);
  const capped = await gradeSynthetic(
    original,
    { ...policy, maxCalls: 1 },
    send,
  );
  expect(calls).toBe(3);
  expect(capped.results[1].judgment?.skipReason).toBe("calls");
  const uncertain = await gradeSynthetic(original, policy, async () => {
    calls++;
    return completion(valid, null);
  });
  expect(calls).toBe(4);
  expect(uncertain.results[1].judgment?.skipReason).toBe("uncertain");
});
