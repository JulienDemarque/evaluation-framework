import { it, expect, vi } from "vitest";
import { trace, type Tracer } from "@opentelemetry/api";
import { TracerProvider } from "@opentelemetry/sdk-trace";
import {
  ExperimentClient,
  importDataset,
  type ExperimentOptions,
  type Evaluator,
} from "./index.js";

const dataset = importDataset(
  "demo",
  '{"id":"a","input":{"x":1},"reference":null}',
);
const metric: Evaluator = {
  id: "correct",
  version: "v1",
  min: 0,
  max: 1,
  direction: "higher",
  evaluate: () => 1,
};
const plan: ExperimentOptions = {
  name: "test",
  dataset,
  repetitions: 1,
  taskVersion: "1",
  task: () => null,
  evaluators: [metric],
};
const client = new ExperimentClient();
it("validates the entire plan before dispatch", async () => {
  const task = vi.fn();
  for (const change of [
    { name: " " },
    { taskVersion: "" },
    { name: 42 },
    { dataset: { ...dataset, version: "changed" } },
    { task: null },
    { repetitions: 0 },
    { repetitions: 1.5 },
    { evaluators: [] },
    { evaluators: [metric, metric] },
    ...[
      { min: NaN },
      { max: Infinity },
      { max: 0 },
      { direction: "none" },
      { evaluate: null },
      { id: "" },
    ].map((x) => ({ evaluators: [{ ...metric, ...x }] })),
  ]) {
    await expect(
      client.runExperiment({ ...plan, task, ...change } as ExperimentOptions),
    ).rejects.toThrow();
  }
  expect(task).not.toHaveBeenCalled();
});
it("freezes inputs, callbacks and outputs before later changes", async () => {
  const parameters = { k: 3 };
  const mutable = { ...metric };
  const output = { x: 2 };
  const promise = client.runExperiment({
    ...plan,
    parameters,
    repetitions: 2,
    evaluators: [mutable],
    task: async (args) => {
      expect(args.parameters).toEqual({ k: 3 });
      expect(Object.isFrozen(args.input)).toBe(true);
      expect(trace.getSpan(args.context)).toBeDefined();
      return output;
    },
  });
  parameters.k = 4;
  mutable.evaluate = () => 0;
  const result = await promise;
  output.x = 3;
  expect(result.executions.map((x) => x.scores[0].score)).toEqual([1, 1]);
  expect(result.executions[1]).toMatchObject({ output: { x: 2 } });
  expect(Object.isFrozen(result.executions[1].scores)).toBe(true);
  expect(result.manifest.parameters).toEqual({ k: 3 });
});
it("retains sibling scores and handles invalid JSON, invalid scores and failures", async () => {
  const evaluators = [
    () => -0,
    () => 0.5,
    () => -1,
    () => 2,
    () => NaN,
    () => 1e30,
    () => {
      throw Error("private");
    },
  ].map((evaluate, i) => ({ ...metric, id: String(i), evaluate }));
  const result = await client.runExperiment({
    ...plan,
    repetitions: 2,
    evaluators,
    task: ({ repetition }) => (repetition === 1 ? null : NaN),
  });
  expect(result.executions[0].scores.map((s) => s.status)).toEqual([
    "scored",
    "scored",
    "invalid_score",
    "invalid_score",
    "invalid_score",
    "invalid_score",
    "evaluator_failed",
  ]);
  expect(result.executions[0].scores[0].score).toBe(0);
  expect(result.executions[1]).toMatchObject({ status: "failed" });
  expect(
    result.executions[1].scores.every((s) => s.status === "task_failed"),
  ).toBe(true);
  expect(JSON.stringify(result)).not.toContain("private");
});
it("rejects missing and reused trace identities and closes spans", async () => {
  await expect(
    new ExperimentClient(trace.getTracer("noop")).runExperiment(plan),
  ).rejects.toThrow("unique");
  const tracer = new TracerProvider().getTracer("test");
  const original = tracer.startSpan("a").spanContext();
  const end = vi.fn();
  const repeat = {
    startSpan: () => ({ spanContext: () => original, end, setStatus: vi.fn() }),
  } as unknown as Tracer;
  const task = vi.fn(() => null);
  await expect(
    new ExperimentClient(repeat).runExperiment({
      ...plan,
      repetitions: 2,
      task,
    }),
  ).rejects.toThrow("unique");
  expect(task).toHaveBeenCalledTimes(1);
  expect(end).toHaveBeenCalledTimes(2);
});
it("rejects out-of-order or repeated restored slots before invoking callbacks", async () => {
  const original = await client.runExperiment({ ...plan, repetitions: 2 });
  const [a, b] = original.executions;
  const task = vi.fn(() => 1);
  for (const change of [
    { exampleId: "wrong" },
    { repetition: 1 },
    { traceId: a.traceId },
    { traceId: "0".repeat(32) },
    { spanId: "bad" },
  ]) {
    await expect(
      client.runExperiment(
        { ...plan, repetitions: 2, task },
        {
          begin: async () => ({
            id: original.manifest.id,
            completed: [a, { ...b, ...change }],
          }),
          claim: vi.fn(),
          finish: vi.fn(),
        },
      ),
    ).rejects.toThrow("checkpoint");
  }
  expect(task).not.toHaveBeenCalled();
});

it("rejects gaps and trailing evidence before any checkpoint claim", async () => {
  const { manifest, executions } = await client.runExperiment({
    ...plan,
    repetitions: 2,
  });
  const [first, second] = executions;
  const sparse = executions.slice();
  delete sparse[0];
  const claim = vi.fn(),
    finish = vi.fn(),
    task = vi.fn(() => null);
  for (const completed of [
    sparse,
    [first, second, first],
    [first, null] as unknown as typeof executions,
  ]) {
    await expect(
      client.runExperiment(
        { ...plan, task, repetitions: 2 },
        { begin: async () => ({ id: manifest.id, completed }), claim, finish },
      ),
    ).rejects.toThrow("checkpoint");
  }
  expect(claim).not.toHaveBeenCalled();
  expect(task).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
});

it("pins a valid restored prefix while dispatching the remaining slot", async () => {
  const { manifest, executions } = await client.runExperiment(plan);
  const first = { ...executions[0], exampleId: "a" };
  const result = await client.runExperiment(
    { ...plan, repetitions: 2 },
    {
      begin: async () => ({ id: manifest.id, completed: [first] }),
      claim: async () => {
        first.exampleId = "mutated";
      },
      finish: vi.fn(),
    },
  );
  expect(result.executions[0]).toEqual(executions[0]);
  expect(result.executions).toHaveLength(2);
});

it("fails closed on missing registration or ambiguous tracing evidence", async () => {
  const { manifest, executions } = await client.runExperiment({
    ...plan,
    repetitions: 2,
  });
  const [a, b] = executions;
  const claim = vi.fn(),
    finish = vi.fn(),
    task = vi.fn(() => 1),
    evaluate = vi.fn(() => 1);
  for (const registration of [
    null,
    {},
    { id: " ", completed: [] },
    { id: " padded", completed: [] },
    { id: manifest.id, completed: {} },
    {
      id: manifest.id,
      completed: [
        { ...a, traceId: "a".repeat(32) },
        { ...b, traceId: "A".repeat(32) },
      ],
    },
    { id: manifest.id, completed: [{ ...a, spanId: "A".repeat(16) }] },
    { id: manifest.id, completed: [{ ...a, traceId: [] }] },
    { id: manifest.id, completed: [{ ...a, spanId: null }] },
  ]) {
    await expect(
      client.runExperiment(
        {
          ...plan,
          repetitions: 3,
          task,
          evaluators: [{ ...metric, evaluate }],
        },
        { begin: async () => registration as never, claim, finish },
      ),
    ).rejects.toThrow("checkpoint");
  }
  for (const fn of [claim, finish, task, evaluate])
    expect(fn).not.toHaveBeenCalled();
});
