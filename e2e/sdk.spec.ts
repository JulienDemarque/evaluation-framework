import { test, expect } from "@playwright/test";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import {
  ExperimentClient,
  importDataset,
  type ExperimentOptions,
  type ExperimentResult,
} from "@eval/sdk";

test("SDK-01 run two caller-defined experiments with repeated examples and traceable evaluator failures", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  });
  const tracer = provider.getTracer("synthetic");
  const client = new ExperimentClient(tracer);
  const dataset = importDataset(
    "support",
    [null, 0, 1, 2]
      .map((value, i) =>
        JSON.stringify({ id: String(i), input: value, reference: value }),
      )
      .join("\n"),
  );
  let calls = 0;
  const options: ExperimentOptions = {
    name: "baseline",
    taskVersion: "v1",
    dataset,
    repetitions: 3,
    parameters: { k: 1 },
    task: async ({ input, context, exampleId, repetition }) => {
      calls++;
      const child = tracer.startSpan("lookup", {}, context);
      child.end();
      if (exampleId === "3" && repetition === 3) throw Error("private task");
      return input;
    },
    evaluators: [
      {
        id: "exact",
        version: "v1",
        min: 0,
        max: 1,
        direction: "higher",
        evaluate: ({ reference, output }) => Number(reference === output),
      },
      {
        id: "cost",
        version: "v2",
        min: 0,
        max: 1,
        direction: "lower",
        evaluate: ({ exampleId, repetition }) => {
          if (exampleId === "1" && repetition === 1)
            throw Error("private evaluator");
          if (exampleId === "2" && repetition === 1) return 5;
          return 0;
        },
      },
    ],
  };
  try {
    for (const change of [
      { dataset: { ...dataset, version: "stale" } },
      { repetitions: 0 },
      { evaluators: [options.evaluators[0], options.evaluators[0]] },
    ]) {
      await expect(
        client.runExperiment({ ...options, ...change }),
      ).rejects.toThrow();
    }
    expect(calls).toBe(0);
    const runs: ExperimentResult[] = [];
    for (const [name, k] of [
      ["baseline", 1],
      ["candidate", 2],
    ] as const) {
      const result = await client.runExperiment({
        ...options,
        name,
        parameters: { k },
        taskVersion: "v" + k,
      });
      runs.push(result);
      expect(result.manifest).toMatchObject({
        name,
        datasetId: dataset.datasetId,
        datasetVersion: dataset.version,
        taskVersion: "v" + k,
        parameters: { k },
        repetitions: 3,
        evaluators: [
          { id: "exact", version: "v1" },
          { id: "cost", version: "v2", direction: "lower" },
        ],
      });
      expect(result.executions.map((x) => [x.exampleId, x.repetition])).toEqual(
        dataset.items.flatMap((item) => [1, 2, 3].map((n) => [item.id, n])),
      );
      expect(result.executions[0]).toMatchObject({
        status: "completed",
        output: null,
        scores: [{ score: 1 }, { score: 0 }],
      });
      expect(result.executions[3].scores).toMatchObject([
        { score: 1 },
        { status: "evaluator_failed", score: null },
      ]);
      expect(result.executions[6].scores).toMatchObject([
        { score: 1 },
        { status: "invalid_score", score: null },
      ]);
      expect(result.executions[11]).toMatchObject({
        status: "failed",
        scores: [
          { status: "task_failed", score: null },
          { status: "task_failed", score: null },
        ],
      });
      expect(result.executions[11]).not.toHaveProperty("output");
      expect(JSON.stringify(result)).not.toContain("private");
    }
    expect(calls).toBe(24);
    expect(runs[0].manifest.id).not.toBe(runs[1].manifest.id);
    await provider.forceFlush();
    const spans = exporter.getFinishedSpans();
    const roots = spans.filter((s) => !s.parentSpanContext);
    expect(roots).toHaveLength(24);
    const executions = runs.flatMap((run) => run.executions);
    expect(new Set(executions.map((x) => x.traceId)).size).toBe(24);
    expect(executions.flatMap((x) => x.scores)).toHaveLength(48);
    for (const execution of executions) {
      const root = roots.find(
        (s) => s.spanContext().traceId === execution.traceId,
      )!;
      expect(root.spanContext().spanId).toBe(execution.spanId);
      expect(root.attributes["experiment.repetition"]).toBe(
        execution.repetition,
      );
      expect(
        spans
          .find((s) => s.parentSpanContext?.spanId === execution.spanId)
          ?.spanContext().traceId,
      ).toBe(execution.traceId);
    }
  } finally {
    await provider.shutdown();
  }
});
