import { randomUUID } from "node:crypto";
import {
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
  isSpanContextValid,
  type Context,
  type Tracer,
} from "@opentelemetry/api";
import { TracerProvider } from "@opentelemetry/sdk-trace";
import {
  canonical,
  importDataset,
  exportDataset,
  type Dataset,
  type Json,
} from "@eval/contracts/dataset";
export { importDataset, type Dataset, type Json };

type TaskInput = {
  input: Json;
  parameters: Json;
  exampleId: string;
  repetition: number;
  context: Context;
};
type MaybePromise<T> = T | Promise<T>;
export type Evaluator = {
  id: string;
  version: string;
  min: number;
  max: number;
  direction: "higher" | "lower";
  evaluate: (
    args: TaskInput & { output: Json; reference: Json },
  ) => MaybePromise<number>;
};
export type ExperimentOptions = {
  name: string;
  dataset: Dataset;
  taskVersion: string;
  parameters?: Json;
  task: (args: TaskInput) => MaybePromise<Json>;
  repetitions: number;
  evaluators: readonly Evaluator[];
};
type Score = Pick<Evaluator, "id" | "version"> &
  (
    | { status: "scored"; score: number }
    | {
        status: "task_failed" | "invalid_score" | "evaluator_failed";
        score: null;
      }
  );
type Execution = {
  exampleId: string;
  repetition: number;
  traceId: string;
  spanId: string;
  scores: readonly Score[];
} & ({ status: "completed"; output: Json } | { status: "failed" });

function snapshot<T>(value: T): T {
  return JSON.parse(canonical(value as Json), (_key, child) =>
    Object.freeze(child),
  );
}
function label(value: string) {
  if (typeof value !== "string" || !value || value.trim() !== value)
    throw new TypeError("Invalid experiment label");
  return value;
}
function prepare({
  name,
  dataset,
  taskVersion,
  parameters = {},
  task,
  repetitions,
  evaluators,
}: ExperimentOptions) {
  const pinned = importDataset(dataset.datasetId, exportDataset(dataset));
  if (pinned.version !== dataset.version)
    throw new TypeError("Dataset version mismatch");
  if (
    !Number.isSafeInteger(repetitions) ||
    repetitions < 1 ||
    !evaluators.length ||
    typeof task !== "function"
  )
    throw new TypeError("Invalid experiment plan");
  const ids = new Set<string>();
  const callbacks = Array.from(
    evaluators,
    ({ id, version, min, max, direction, evaluate }) => {
      if (
        ids.has(id) ||
        !Number.isFinite(min) ||
        !Number.isFinite(max) ||
        min >= max ||
        !["higher", "lower"].includes(direction) ||
        typeof evaluate !== "function"
      )
        throw new TypeError("Invalid evaluator");
      ids.add(id);
      return {
        definition: {
          id: label(id),
          version: label(version),
          min,
          max,
          direction,
        },
        evaluate,
      };
    },
  );
  const manifest = snapshot({
    id: randomUUID(),
    name: label(name),
    taskVersion: label(taskVersion),
    parameters,
    repetitions,
    datasetId: pinned.datasetId,
    datasetVersion: pinned.version,
    evaluators: callbacks.map((c) => c.definition),
  });
  return { manifest, items: pinned.items, callbacks, task };
}

async function predict(task: ExperimentOptions["task"], args: TaskInput) {
  try {
    return {
      status: "completed" as const,
      output: snapshot(await task({ ...args })),
    };
  } catch {
    return { status: "failed" as const };
  }
}
async function grade(
  { definition, evaluate }: ReturnType<typeof prepare>["callbacks"][number],
  args: TaskInput,
  reference: Json,
  result: Awaited<ReturnType<typeof predict>>,
): Promise<Score> {
  const { id, version, min, max } = definition;
  if (result.status === "failed")
    return { id, version, status: "task_failed", score: null };
  try {
    const score = await evaluate({ ...args, reference, output: result.output });
    if (
      !Number.isFinite(score) ||
      (Number.isInteger(score) && !Number.isSafeInteger(score)) ||
      score < min ||
      score > max
    )
      return { id, version, status: "invalid_score", score: null };
    return { id, version, status: "scored", score: score === 0 ? 0 : score };
  } catch {
    return { id, version, status: "evaluator_failed", score: null };
  }
}

const localTracer = new TracerProvider().getTracer("@eval/sdk");
export class ExperimentClient {
  constructor(private readonly tracer: Tracer = localTracer) {}
  async runExperiment(options: ExperimentOptions) {
    const { manifest, items, callbacks, task } = prepare(options);
    const executions: Execution[] = [];
    const seen = new Set<string>();
    for (const { id: exampleId, input, reference } of items) {
      for (
        let repetition = 1;
        repetition <= manifest.repetitions;
        repetition++
      ) {
        // Explicit root isolates repetitions even when the caller is already tracing.
        const span = this.tracer.startSpan(
          "experiment.execute",
          {
            attributes: {
              "experiment.id": manifest.id,
              "experiment.repetition": repetition,
            },
          },
          ROOT_CONTEXT,
        );
        try {
          const ctx = span.spanContext();
          if (!isSpanContextValid(ctx) || seen.has(ctx.traceId))
            throw Error("Expected a unique experiment trace");
          seen.add(ctx.traceId);
          const args = {
            input,
            parameters: manifest.parameters,
            exampleId,
            repetition,
            context: trace.setSpan(ROOT_CONTEXT, span),
          };
          const result = await predict(task, args);
          const scores: Score[] = [];
          for (const callback of callbacks)
            scores.push(await grade(callback, args, reference, result));
          const failed =
            result.status === "failed" ||
            scores.some((s) => s.status !== "scored");
          span.setStatus({
            code: failed ? SpanStatusCode.ERROR : SpanStatusCode.OK,
          });
          executions.push({
            exampleId,
            repetition,
            traceId: ctx.traceId,
            spanId: ctx.spanId,
            ...result,
            scores,
          });
        } finally {
          span.end();
        }
      }
    }
    return snapshot({ manifest, executions });
  }
}
export type ExperimentResult = Awaited<
  ReturnType<ExperimentClient["runExperiment"]>
>;
export { compareExperiments, validateExperiment } from "./compare.js";
