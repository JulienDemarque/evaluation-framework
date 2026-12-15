import type { JudgeDefinition, Judgment } from "./judge.js";
import { canonical, type Dataset, type Item, type Json } from "./dataset.js";

export const exactMatch = Object.freeze({
  id: "exact-json",
  version: "1",
  description:
    "Compare JSON values after key sorting. Preserve array order and string case.",
});

export interface Experiment {
  readonly projectId: string;
  readonly experimentId: string;
  readonly runId: string;
  readonly variantId: string;
  readonly variantVersion: string;
  readonly parameters: Json;
}

export type Attempt = Readonly<{
  number: number;
  startedAt: string;
  finishedAt: string;
  status: "completed" | "failed" | "invalid_output" | "uncertain";
  operator?: string;
}>;

type Result = Readonly<
  {
    judgment?: Judgment;
    item: Item;
    attempts: readonly Attempt[];
  } & (
    | { status: "completed"; output: Json; score: 0 | 1 | null }
    | { status: "failed"; score: null }
  )
>;

export interface Run extends Experiment {
  readonly datasetId: string;
  readonly datasetVersion: string;
  readonly evaluator: typeof exactMatch | JudgeDefinition;
  readonly sourceRunId?: string;
  readonly maxAttempts: number;
  readonly results: readonly Result[];
}

// Copy at the boundary so a caller retaining a reference cannot change history.
function snapshot(value: Json): Json {
  return JSON.parse(canonical(value), (_key, child) =>
    child && typeof child === "object" ? Object.freeze(child) : child,
  );
}

export async function evaluate(
  experiment: Experiment,
  dataset: Dataset,
  predict: (
    item: Pick<Item, "id" | "input">,
    parameters: Json,
  ) => Promise<Json>,
  options: {
    maxAttempts?: number;
    now?: () => Date;
    beforeAttempt?: (
      startedAt: string,
      attempts: readonly Attempt[],
    ) => Promise<void>;
  } = {},
): Promise<Run> {
  const { maxAttempts = 1, now = () => new Date() } = options;
  const run = initializeRun(experiment, dataset, maxAttempts);
  const results: Result[] = [];
  for (const item of dataset.items) {
    const attempts: Attempt[] = [];
    let result: Result | undefined;
    for (let number = 1; number <= maxAttempts; number++) {
      const startedAt = now().toISOString();
      await options.beforeAttempt?.(startedAt, attempts.slice());
      let status: Attempt["status"] = "failed";
      let output: Json | undefined;
      try {
        const raw = await predict(
          { id: item.id, input: item.input },
          run.parameters,
        );
        status = "invalid_output";
        output = snapshot(raw);
        status = "completed";
      } catch {
        // Do not persist provider exception text, which may include credentials.
      }
      attempts.push(
        Object.freeze({
          number,
          startedAt,
          finishedAt: now().toISOString(),
          status,
        }),
      );
      if (output !== undefined) {
        result = {
          item,
          attempts,
          status: "completed",
          output,
          score: canonical(output) === canonical(item.reference) ? 1 : 0,
        };
        break;
      }
      if (status === "invalid_output") break;
    }
    Object.freeze(attempts);
    results.push(
      Object.freeze(
        result ?? { item, attempts, status: "failed" as const, score: null },
      ),
    );
  }
  return Object.freeze({ ...run, results: Object.freeze(results) });
}

export function initializeRun(
  experiment: Experiment,
  dataset: Dataset,
  maxAttempts: number,
): Run {
  const { projectId, experimentId, runId, variantId, variantVersion } =
    experiment;
  for (const id of [
    projectId,
    experimentId,
    runId,
    variantId,
    variantVersion,
  ]) {
    if (typeof id !== "string" || !id.trim() || id !== id.trim())
      throw new Error("Expected a nonempty, trimmed identifier");
  }

  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3)
    throw new Error("Expected one to three attempts");
  const parameters = snapshot(experiment.parameters);
  return Object.freeze({
    projectId,
    experimentId,
    runId,
    variantId,
    variantVersion,
    parameters,
    datasetId: dataset.datasetId,
    datasetVersion: dataset.version,
    evaluator: exactMatch,
    maxAttempts,
    results: Object.freeze([]),
  });
}

export function pairRuns(left: Run, right: Run) {
  if (
    left.projectId !== right.projectId ||
    left.experimentId !== right.experimentId ||
    left.datasetId !== right.datasetId ||
    left.datasetVersion !== right.datasetVersion ||
    left.evaluator.id !== right.evaluator.id ||
    left.evaluator.version !== right.evaluator.version ||
    left.runId === right.runId
  )
    throw new Error("Incompatible runs");
  const byId = new Map(right.results.map((r) => [r.item.id, r]));
  if (byId.size !== right.results.length || byId.size !== left.results.length)
    throw new Error("Mismatched or duplicate items");
  return left.results.map((a) => {
    const b = byId.get(a.item.id);
    if (!b) throw new Error("Mismatched or duplicate items");
    byId.delete(a.item.id);
    return { itemId: a.item.id, left: a.score, right: b.score };
  });
}
