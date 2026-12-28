// Standalone, disposable API for the comparison demo and browser journeys.
// It never opens an existing database or calls a model.
import {
  ExperimentClient,
  defineAnnotationUI,
  comparisonReviewUI,
  annotation,
} from "@eval/sdk";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { definition, task } from "@eval/contracts/example";
import { buildApp } from "../apps/api/src/app.js";
import { projectKeys } from "../apps/api/src/routes.js";
import { openStore } from "../apps/api/src/store.js";
import { importDataset } from "../apps/api/src/domain/dataset.js";
import { evaluate } from "../apps/api/src/domain/experiment.js";
import { judgeRun } from "../apps/api/src/domain/judge.js";

const keys = projectKeys(process.env.TRACE_KEYS ?? "{}");
if (
  !Array.from(keys.values()).some(
    ({ project, role }) => project === "compare" && role !== "ingest",
  )
)
  throw Error("Set a disposable compare project key.");
const store = await openStore("memory://");
const dataset = importDataset(
  "support",
  [
    {
      id: "delivery",
      input: "How many days for standard delivery?",
      reference: 3,
    },
    {
      id: "returns",
      input: "How many days to return an order?",
      reference: 30,
    },
    { id: "tracking", input: "Is tracking included?", reference: true },
    {
      id: "pickup-" + "a".repeat(80),
      input: {
        question: "Which pickup point is open?",
        context: "No pickup locations available.",
      },
      reference: null,
    },
  ]
    .map((row) => JSON.stringify(row))
    .join("\n"),
);
const base = {
  projectId: "compare",
  experimentId: "support-policy",
  variantId: "retrieval",
  variantVersion: "1",
  parameters: { topK: 3 },
  runId: "baseline",
};
await store.history.saveDataset("compare", dataset);
// Generate the dashboard from SDK results and their actual OpenTelemetry spans.
const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
});
const tracer = provider.getTracer("support-sdk");
const client = new ExperimentClient(tracer);
const nanos = ([seconds, fraction]: [number, number]) =>
  String(BigInt(seconds) * 1_000_000_000n + BigInt(fraction));
try {
  for (const [name, taskVersion, repetitions] of [
    ["Baseline", "v1", 3],
    ["Hybrid retrieval", "v2", 3],
    ["Single pass", "v3", 1],
  ] as const) {
    const hybrid = taskVersion === "v2";
    const result = await client.runExperiment({
      dataset,
      name,
      taskVersion,
      repetitions,
      task: ({ exampleId, repetition, context }) => {
        const lookup = tracer.startSpan("policy.lookup", {}, context);
        try {
          if (exampleId === "delivery") return hybrid ? 3 : 5;
          if (exampleId === "returns")
            return hybrid && repetition < 3 ? 14 : 30;
          if (exampleId === "tracking") return true;
          if (hybrid && repetition === 2) throw Error("No pickup prediction");
          return null;
        } finally {
          lookup.end();
        }
      },
      evaluators: [
        {
          id: "exact",
          version: "1",
          direction: "higher",
          min: 0,
          max: 1,
          evaluate: ({ output, reference }) => Number(output === reference),
        },
        {
          id: "quality",
          version: "2",
          direction: "higher",
          min: 0,
          max: 1,
          evaluate: ({ exampleId, repetition, output, reference }) => {
            if (hybrid && exampleId === "tracking" && repetition === 2)
              throw Error("Synthetic evaluator unavailable");
            return output === reference ? 1 : output === 5 ? 0.5 : 0;
          },
        },
      ],
    });
    await store.experiments.save("compare", result);
    await provider.forceFlush();
    // Simulate a trace that expired while the corresponding outcome remains.
    const expired = result.executions.find(
      (e) => hybrid && e.exampleId === "returns" && e.repetition === 2,
    );
    await store.save(
      "compare",
      exporter
        .getFinishedSpans()
        .filter((span) => span.spanContext().traceId !== expired?.traceId)
        .map((span) => ({
          traceId: span.spanContext().traceId,
          spanId: span.spanContext().spanId,
          parentSpanId: span.parentSpanContext?.spanId,
          service: "support-sdk",
          name: span.name,
          startTimeUnixNano: nanos(span.startTime),
          endTimeUnixNano: nanos(span.endTime),
          status: span.status.code,
        })),
    );
    exporter.reset();
  }
} finally {
  await provider.shutdown();
}

// Only the Playwright server requests this extra archive. Keep the demo small.
if (
  process.env.SEED_EXPERIMENT_PAGES === "1" &&
  Array.from(keys.values()).some(({ project }) => project === "pages")
) {
  const archive = new ExperimentClient();
  await store.history.saveDataset("pages", dataset);
  for (let n = 1; n <= 101; n++) {
    const id = "trial-" + String(n).padStart(3, "0");
    const result = await archive.runExperiment({
      dataset,
      name: n === 1 || n === 26 ? "Policy" : n === 50 ? "🌐".repeat(18000) : id,
      taskVersion: "v" + n,
      parameters: { prompt: "private-page-fixture" },
      repetitions: 2,
      task: ({ exampleId }) => {
        if (exampleId === "tracking") return true;
        if (n === 26 && exampleId === "returns") return 30;
        if (exampleId === "delivery") return n === 26 ? 3 : 5;
        return null;
      },
      evaluators: [
        {
          id: "exact",
          version: "1",
          direction: "higher",
          min: 0,
          max: 1,
          evaluate: ({ output, reference }) => Number(output === reference),
        },
        {
          id: "answered",
          version: "1",
          direction: "higher",
          min: 0,
          max: 1,
          evaluate: ({ output }) => Number(output !== null),
        },
      ],
    });
    // Stable synthetic IDs put the two Policy variants on opposite sides of a page boundary.
    await store.experiments.save("pages", {
      ...result,
      manifest: { ...result.manifest, id },
    });
  }
}

const baseline = await evaluate(base, dataset, async ({ id }) => {
  if (id === "delivery") return 5;
  if (id === "returns") return 30;
  if (id === "tracking") return true;
  throw Error("no response");
});
const candidate = await evaluate(
  { ...base, runId: "candidate", variantVersion: "2", parameters: { topK: 5 } },
  dataset,
  async ({ id }) => {
    if (id === "delivery") return 3;
    if (id === "returns") return 14;
    if (id === "tracking") return true;
    return null;
  },
);
for (const run of [baseline, candidate]) {
  await store.history.saveRun("compare", run);
  const graded = await judgeRun(
    run,
    {
      runId: "judged-" + run.runId,
      provider: "synthetic",
      modelRevision: "fixture-1",
      rubric: { id: "match", version: "1", text: "Match the policy." },
    },
    async ({ input, prediction, reference }) => ({
      judgment:
        input === "Is tracking included?"
          ? null
          : {
              score: Number(prediction === reference),
              rationale: "Fixture comparison.",
            },
    }),
  );
  await store.history.saveRun("compare", graded);
}
await store.history.saveRun("compare", {
  ...baseline,
  experimentId: "archive",
  runId: "archived",
});
await store.jobs.submit("compare", { ...base, runId: "in-progress" }, dataset);
// A colliding run ID in a different project proves the list and reads are scoped.
await store.history.saveDataset("other", dataset);
await store.history.saveRun("other", {
  ...baseline,
  projectId: "other",
  experimentId: "private-other",
});
const reviewerKeys = process.env.REVIEW_KEYS;
if (reviewerKeys) {
  for (const id of ["returns-390", "returns-1280", "returns-errors"]) {
    await store.reviews.assign(
      { project: "compare", actor: "owner" },
      {
        id,
        queue: "support",
        target: "candidate/returns",
        definition,
        task,
        reviewers: ["alice", "bob"],
        adjudicator: "judge",
      },
    );
  }
}
const confidence = {
  type: "rating",
  name: "confidence",
  label: "How confident are you?",
  required: true,
  scale: 5,
} as const;
const ui = defineAnnotationUI({
  task: comparisonReviewUI.task,
  layout: annotation.stack(
    comparisonReviewUI.layout,
    annotation.control(confidence),
  ),
  annotation: [...comparisonReviewUI.annotation, confidence],
});
const app = buildApp({
  store,
  keys,
  reviewerKeys,
  dashboard: store.dashboard,
  dispatch: process.env.COMPARE_DISPATCH_KEY
    ? {
        project: "compare",
        key: process.env.COMPARE_DISPATCH_KEY,
        ui,
        assign: store.reviews.assignPair,
        reviewers: ["alice", "bob"],
        adjudicator: "judge",
      }
    : undefined,
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void app.close());
await app.listen({ port: Number(process.env.PORT ?? 4000), host: "127.0.0.1" });
