import { hasCanonicalTrace } from "./compare.js";
import { randomUUID } from "node:crypto";
import {
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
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
export type Execution = {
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

export type Manifest = ReturnType<typeof prepare>["manifest"];
export type Slot = Pick<
  Execution,
  "exampleId" | "repetition" | "traceId" | "spanId"
>;
export interface Checkpoint {
  begin(
    manifest: Manifest,
  ): Promise<{ id: Manifest["id"]; completed: Execution[] }>;
  claim(id: string, slot: Slot): Promise<void>;
  finish(id: string, execution: Execution): Promise<void>;
}

// Check the full prefix before allowing any new claim or user callback.
// Copy adapter-owned records so a later asynchronous write cannot alter them.
function restoredPrefix(
  completed: Execution[],
  items: Dataset["items"],
  repetitions: number,
) {
  if (
    !Array.isArray(completed) ||
    completed.length > items.length * repetitions
  )
    throw Error("Invalid checkpoint length");
  let prefix: Execution[];
  try {
    prefix = snapshot(completed);
  } catch {
    throw Error("Invalid checkpoint data");
  }
  const seen = new Set<string>();
  for (const [index, slot] of prefix.entries()) {
    if (
      !slot ||
      slot.exampleId !== items[Math.floor(index / repetitions)].id ||
      slot.repetition !== (index % repetitions) + 1 ||
      !hasCanonicalTrace(slot.traceId, slot.spanId) ||
      seen.has(slot.traceId)
    )
      throw Error("Invalid checkpoint slot");
    seen.add(slot.traceId);
  }
  return { prefix, seen };
}

const localTracer = new TracerProvider().getTracer("@eval/sdk");
export class ExperimentClient {
  constructor(private readonly tracer: Tracer = localTracer) {}
  async runExperiment(options: ExperimentOptions, checkpoint?: Checkpoint) {
    const { manifest: proposal, items, callbacks, task } = prepare(options);
    const restored = checkpoint
      ? await checkpoint.begin(proposal)
      : { id: proposal.id, completed: [] };
    const id = restored?.id;
    if (typeof id !== "string" || !id.trim() || id !== id.trim())
      throw Error("Invalid checkpoint registration");
    const manifest = { ...proposal, id };
    const executions: Execution[] = [];
    const { prefix, seen } = restoredPrefix(
      restored.completed,
      items,
      manifest.repetitions,
    );
    for (const { id: exampleId, input, reference } of items) {
      for (
        let repetition = 1;
        repetition <= manifest.repetitions;
        repetition++
      ) {
        if (executions.length < prefix.length) {
          executions.push(prefix[executions.length]);
          continue;
        }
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
          if (
            !hasCanonicalTrace(ctx.traceId, ctx.spanId) ||
            seen.has(ctx.traceId)
          )
            throw Error("Expected a unique experiment trace");
          seen.add(ctx.traceId);
          const slot = {
            exampleId,
            repetition,
            traceId: ctx.traceId,
            spanId: ctx.spanId,
          };
          await checkpoint?.claim(manifest.id, slot);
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
          const execution: Execution = { ...slot, ...result, scores };
          await checkpoint?.finish(manifest.id, execution);
          executions.push(execution);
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
export { testBinaryEvaluators } from "./binary.js";
export { createQualityGate, type GatePolicy } from "./gate.js";
