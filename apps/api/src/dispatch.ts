import { z } from "zod";
import { compileDefinition } from "@eval/contracts/compile";
import type { Compiled } from "@eval/contracts/review";
import { prepareAnnotationTask, type Execution } from "@eval/sdk";
import type { Json } from "@eval/contracts/json";
import type { reviews } from "./reviews.js";
import { digest, type ProjectKeys } from "./routes.js";
import type { Identity } from "./review-types.js";

export type Dispatch = {
  project: string;
  key: string;
  reviewers: [string, string];
  adjudicator: string;
  ui: Compiled;
  assign: ReturnType<typeof reviews>["assignPair"];
};
export type Selection = {
  baseline: string;
  candidate: string;
  exampleId: string;
};
type Pair = Selection & {
  baselineRepetition: number;
  candidateRepetition: number;
};

export function configureDispatch(
  config: Dispatch,
  keys: ProjectKeys,
  identities: Map<string, Identity>,
) {
  const { project, key, adjudicator, assign } = config;
  const reviewers = [...config.reviewers];
  const recipients = new Set([...reviewers, adjudicator]);
  const members = new Set(
    [...identities.values()]
      .filter((i) => i.project === project)
      .map((i) => i.actor),
  );
  const secret = digest(key);
  if (
    !/^[A-Za-z0-9_-]{32,128}$/.test(key) ||
    keys.has(secret) ||
    identities.has(secret) ||
    recipients.size !== 3 ||
    [...recipients].some((x) => !members.has(x))
  )
    throw Error("Invalid comparison review configuration");
  const { task, layout, annotation } = config.ui;
  const ui = compileDefinition({ task, layout, annotation });
  prepareAnnotationTask(ui, { input: null, left: null, right: null });
  return (scope: string, credential: string) => {
    if (scope !== project || digest(credential) !== secret) return;
    return async (pair: Pair, input: Json, a: Execution[], b: Execution[]) => {
      const first = a.find((e) => e.repetition === pair.baselineRepetition);
      const second = b.find((e) => e.repetition === pair.candidateRepetition);
      if (first?.status !== "completed" || second?.status !== "completed")
        return 422;
      const source = {
        ...pair,
        baselineTrace: first.traceId,
        candidateTrace: second.traceId,
      };
      const flip = parseInt(digest(JSON.stringify(source))[0], 16) % 2 === 1;
      const taskId =
        "pair_" +
        digest(
          JSON.stringify([
            project,
            source,
            ui.versions,
            reviewers,
            adjudicator,
          ]),
        );
      let data;
      try {
        data = prepareAnnotationTask(ui, {
          input,
          left: flip ? second.output : first.output,
          right: flip ? first.output : second.output,
        });
      } catch {
        return 413;
      }
      const saved = await assign(
        { project, actor: "comparison" },
        {
          id: taskId,
          queue: "comparisons",
          target: "Paired outputs",
          reviewers,
          adjudicator,
          ...data,
        },
        { ...source, flip },
      );
      return saved ? { taskId } : 409;
    };
  };
}
export type Authorize = ReturnType<typeof configureDispatch>;
export const repetitions = {
  baselineRepetition: z.int().positive(),
  candidateRepetition: z.int().positive(),
  dispatchKey: z.string().max(128),
};
