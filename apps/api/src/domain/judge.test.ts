import { expect, it, vi } from "vitest";
import { importDataset } from "./dataset.js";
import { evaluate, pairRuns } from "./experiment.js";
import { judgeRun } from "./judge.js";

const data = importDataset(
  "synthetic",
  [
    { id: "a", input: "prompt", reference: "target" },
    { id: "b", input: "missing", reference: null },
  ]
    .map((row) => JSON.stringify(row))
    .join("\n"),
);
const config = {
  runId: "graded",
  provider: "fixture",
  modelRevision: "model-3",
  rubric: { id: "grounding", version: "2", text: "Check source support." },
  pricing: { version: "2026-01", inputMicros: 2, outputMicros: 5 },
};
const usage = { inputTokens: 7, outputTokens: 3 };
const judgment = { score: 0, rationale: "Unsupported." };
const source = () =>
  evaluate(
    {
      projectId: "p",
      experimentId: "exp",
      runId: "raw",
      variantId: "v",
      variantVersion: "1",
      parameters: { seed: 42 },
    },
    data,
    async ({ id }) => {
      if (id === "b") throw Error("missing");
      return "target";
    },
  );

it("JUDGE-01 scores only available outputs and retains the original run", async () => {
  const raw = await source();
  const adapter = vi.fn(async () => ({ judgment, usage }));
  const run = await judgeRun(raw, config, adapter);
  expect(adapter).toHaveBeenCalledOnce();
  expect(adapter).toHaveBeenCalledWith(
    expect.objectContaining({
      input: "prompt",
      reference: "target",
      prediction: "target",
      rubric: config.rubric,
    }),
  );
  expect(run.results).toHaveLength(2);
  expect(run.results[0]).toMatchObject({
    ...raw.results[0],
    score: 0,
    judgment: {
      status: "completed",
      rationale: "Unsupported.",
      usage,
      costMicros: 29,
      startedAt: expect.any(String),
      finishedAt: expect.any(String),
    },
  });
  expect(run.results[1]).toMatchObject({
    ...raw.results[1],
    judgment: {
      status: "skipped",
      rationale: null,
      usage: null,
      costMicros: null,
      startedAt: null,
      finishedAt: null,
    },
  });
  expect(raw.results[0].score).toBe(1);
  expect(raw.results[0]).not.toHaveProperty("judgment");
  expect(run.evaluator).toMatchObject({
    provider: config.provider,
    modelRevision: config.modelRevision,
    rubric: config.rubric,
    pricing: config.pricing,
    id: expect.any(String),
    version: expect.any(String),
  });
  for (const value of [
    run,
    run.results,
    run.results[0],
    run.evaluator,
    run.results[0].judgment,
  ])
    expect(Object.isFrozen(value)).toBe(true);
});

it("sanitizes judge exceptions and never substitutes the original score", async () => {
  const run = await judgeRun(await source(), config, async () => {
    throw Error("secret provider response");
  });
  expect(run.results[0]).toMatchObject({
    status: "completed",
    output: "target",
    score: null,
    judgment: {
      status: "failed",
      rationale: null,
      costMicros: null,
      usage: null,
    },
  });
  expect(JSON.stringify(run)).not.toContain("secret provider response");
});

it.each([
  null,
  [],
  {},
  ...["0", false, -1, 2, 0.5, NaN].map((score) => ({ ...judgment, score })),
  ...[null, false, "", "  ", "x".repeat(2001)].map((rationale) => ({
    ...judgment,
    rationale,
  })),
])("retains billable usage for invalid judgment %#", async (value) => {
  const run = await judgeRun(await source(), config, async () => ({
    judgment: value,
    usage,
  }));
  expect(run.results[0]).toMatchObject({
    score: null,
    judgment: {
      status: "invalid_output",
      rationale: null,
      costMicros: 29,
      usage,
    },
  });
});

it("JUDGE-02 distinguishes absent pricing or usage from free inference", async () => {
  const raw = await source();
  const max = { score: 1, rationale: "x".repeat(2000) };
  const unknown = await judgeRun(raw, config, async () => ({ judgment: max }));
  expect(unknown.results[0]).toMatchObject({
    score: 1,
    judgment: {
      status: "completed",
      usage: null,
      costMicros: null,
      rationale: max.rationale,
    },
  });
  const unpriced = await judgeRun(
    raw,
    { ...config, pricing: undefined },
    async () => ({ judgment, usage }),
  );
  expect(unpriced.results[0]).toMatchObject({
    score: 0,
    judgment: { status: "completed", usage, costMicros: null },
  });
  const free = await judgeRun(raw, config, async () => ({
    judgment,
    usage: { inputTokens: 0, outputTokens: 0 },
  }));
  expect(free.results[0]).toMatchObject({
    judgment: { status: "completed", costMicros: 0 },
  });
});

it.each([
  {},
  { inputTokens: 0 },
  { ...usage, inputTokens: -1 },
  { ...usage, inputTokens: "3" },
  { ...usage, outputTokens: 1.5 },
  { ...usage, outputTokens: Number.MAX_SAFE_INTEGER + 1 },
])("rejects malformed usage %#", async (value) => {
  const run = await judgeRun(await source(), config, async () => ({
    judgment,
    usage: value,
  }));
  expect(run.results[0]).toMatchObject({
    judgment: { status: "invalid_usage", usage: null, costMicros: null },
  });
});

it("pins provenance, isolates mutable configuration and prevents incompatible pairing", async () => {
  const raw = await source();
  const rubric = { ...config.rubric },
    pricing = { ...config.pricing },
    counts = { ...usage };
  const run = await judgeRun(raw, { ...config, rubric, pricing }, async () => ({
    judgment,
    usage: counts,
  }));
  rubric.text = "changed";
  pricing.inputMicros = 0;
  counts.inputTokens = 0;
  expect(run.evaluator).toMatchObject({
    rubric: config.rubric,
    pricing: config.pricing,
  });
  expect(run.results[0]).toMatchObject({ judgment: { usage, costMicros: 29 } });
  const sibling = await judgeRun(
    raw,
    { ...config, runId: "sibling" },
    async () => ({ judgment, usage }),
  );
  expect(pairRuns(run, sibling)).toEqual([
    { itemId: "a", left: 0, right: 0 },
    { itemId: "b", left: null, right: null },
  ]);
  const changed = await judgeRun(
    raw,
    { ...config, runId: "different", modelRevision: "4" },
    async () => ({ judgment, usage }),
  );
  expect(() => pairRuns(run, changed)).toThrow();
  await expect(
    judgeRun(run, { ...config, runId: "again" }, async () => ({
      judgment,
      usage,
    })),
  ).rejects.toThrow();
});

it("refuses ambiguous configuration before calling the provider", async () => {
  const raw = await source();
  const adapter = vi.fn(async () => ({ judgment, usage }));
  for (const bad of [
    { runId: "raw" },
    { runId: " " },
    { provider: "" },
    { provider: " leading" },
    { modelRevision: " " },
    ...["id", "version", "text"].map((k) => ({
      rubric: { ...config.rubric, [k]: "" },
    })),
    ...[
      { inputMicros: -1 },
      { outputMicros: 0.2 },
      { inputMicros: Number.MAX_SAFE_INTEGER + 1 },
      { version: "" },
    ].map((p) => ({ pricing: { ...config.pricing, ...p } })),
  ]) {
    await expect(
      judgeRun(raw, { ...config, ...bad }, adapter),
    ).rejects.toThrow();
  }
  expect(adapter).not.toHaveBeenCalled();
});

it("distinguishes malformed envelopes from invalid usage and handles overflow without rounding", async () => {
  const raw = await source();
  const bad = await judgeRun(raw, config, async () => null);
  expect(bad.results[0]).toMatchObject({
    score: null,
    judgment: { status: "invalid_output", usage: null, costMicros: null },
  });
  const invalid = await judgeRun(raw, config, async () => ({
    judgment,
    usage: null,
  }));
  expect(invalid.results[0]).toMatchObject({
    score: null,
    judgment: { status: "invalid_usage", usage: null, costMicros: null },
  });
  const large = { inputTokens: Number.MAX_SAFE_INTEGER, outputTokens: 0 };
  const high = await judgeRun(raw, config, async () => ({
    judgment: { score: 1, rationale: "  Good.  " },
    usage: large,
  }));
  expect(high.results[0]).toMatchObject({
    score: 1,
    judgment: {
      status: "completed",
      usage: large,
      rationale: "Good.",
      costMicros: null,
    },
  });
});

const budget = {
  maxCalls: 2,
  maxMicros: 58,
  maxInputTokens: 7,
  maxOutputTokens: 3,
};
it("rejects unsafe or unpriced reservations before sending data", async () => {
  const raw = await source();
  const call = vi.fn();
  for (const options of [
    { ...config, budget, pricing: undefined },
    { ...config, budget: { ...budget, maxCalls: -1 } },
    { ...config, budget: { ...budget, maxMicros: 0.1 } },
    {
      ...config,
      budget: { ...budget, maxInputTokens: Number.MAX_SAFE_INTEGER },
    },
  ])
    await expect(judgeRun(raw, options, call)).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
});

it("reserves before dispatch, refunds unused tokens and stops on uncertain spend", async () => {
  const raw = await source();
  const batch = { ...raw, results: Array(3).fill(raw.results[0]) };
  for (const counts of [
    undefined,
    { inputTokens: 8, outputTokens: 0 },
    { inputTokens: 0, outputTokens: 4 },
  ]) {
    const run = await judgeRun(batch, { ...config, budget }, async () => ({
      judgment,
      usage: counts,
    }));
    expect(run.results[1].judgment?.skipReason).toBe("uncertain");
  }
  const run = await judgeRun(
    batch,
    { ...config, budget: { ...budget, maxMicros: 31 } },
    async () => ({ judgment, usage: { inputTokens: 1, outputTokens: 0 } }),
  );
  expect(run.results.map((r) => r.judgment?.skipReason)).toEqual([
    undefined,
    undefined,
    "calls",
  ]);
  const capped = await judgeRun(
    batch,
    { ...config, budget: { ...budget, maxMicros: 29 } },
    async () => ({ judgment, usage }),
  );
  expect(capped.results[1]).toMatchObject({
    score: null,
    judgment: { skipReason: "cost" },
  });
  expect(Object.isFrozen(run.evaluator.budget)).toBe(true);
  expect(run.evaluator.version).not.toEqual(capped.evaluator.version);
});

it("binds synthetic requests to the adapter's actual token bounds", async () => {
  const { gradeSynthetic } = await import("../grade.js");
  const send = vi.fn();
  const run = await gradeSynthetic(
    await source(),
    { ...config, maxCalls: 1, maxMicros: 261119 },
    send,
  );
  expect(send).not.toHaveBeenCalled();
  expect(run.results[0].judgment?.skipReason).toBe("cost");
});

it("never dispatches unknown runtime prediction statuses", async () => {
  const raw = await source();
  const malformed = JSON.parse(JSON.stringify(raw));
  malformed.results[0].status = "unknown";
  const send = vi.fn();
  const run = await judgeRun(
    malformed,
    { ...config, budget: { ...budget, maxCalls: 0, maxMicros: 0 } },
    send,
  );
  expect(send).not.toHaveBeenCalled();
  expect(run.results[0]).toMatchObject({
    score: null,
    judgment: { skipReason: "prediction" },
  });
});
