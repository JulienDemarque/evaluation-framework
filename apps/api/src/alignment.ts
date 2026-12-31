import { z } from "zod";
import { alignmentMetrics } from "./domain/alignment.js";
import type { Identity } from "./review-types.js";
import type { reviews } from "./reviews.js";
import type { experiments } from "./experiments.js";

const id = z.string().min(1);
const selection = z.strictObject({
  experimentId: id,
  evaluatorId: id,
  evaluatorVersion: id,
  annotationVersion: id,
  field: id,
  reviewers: z.tuple([id, id]),
  taskIds: z.array(id).min(1),
  mode: z.enum(["binary", "probability"]),
  threshold: z.number().positive().max(1),
});
type Plan = z.input<typeof selection>;
export function alignment(
  archive: ReturnType<typeof experiments>,
  queue: ReturnType<typeof reviews>,
) {
  return async (identity: Identity, input: Plan) => {
    const actor = { ...identity };
    const plan = selection.parse(input);
    const result = await archive.load(actor.project, plan.experimentId);
    if (!result) throw Error("Experiment unavailable");
    const evaluator = result.manifest.evaluators.find(
      (e) => e.id === plan.evaluatorId,
    );
    if (
      !evaluator ||
      evaluator.version !== plan.evaluatorVersion ||
      evaluator.min !== 0 ||
      evaluator.max !== 1 ||
      evaluator.direction !== "higher"
    )
      throw Error("Incompatible judge");
    const targets = new Map(
      result.executions.map((e) => [
        "sdk/" + plan.experimentId + "/" + e.traceId,
        e,
      ]),
    );
    const rows = [];
    const [a, b] = plan.reviewers;
    for (const taskId of plan.taskIds) {
      const task = await queue.read(actor, taskId);
      const execution = targets.get(task.target);
      if (
        !execution ||
        task.role !== "adjudicator" ||
        task.reviewers!.length !== 2 ||
        a === b ||
        !task.reviewers!.includes(a) ||
        !task.reviewers!.includes(b)
      )
        throw Error("Incompatible review");
      targets.delete(task.target);
      if (
        task.definition.versions.annotation !== plan.annotationVersion ||
        !task.definition.annotation.some(
          (f) => f.name === plan.field && f.type === "boolean" && f.required,
        )
      )
        throw Error("Incompatible annotation");
      const latest = (name: string) => {
        const event = task.events.filter((e) => e.actor === name).at(-1);
        return event
          ? {
              value: z.boolean().parse(event.annotation[plan.field]),
              revision: event.revision,
            }
          : null;
      };
      const final = task.events.find((e) => e.kind === "resolution");
      const score = execution.scores.find((s) => s.id === evaluator.id)!;
      rows.push({
        taskId,
        exampleId: execution.exampleId,
        repetition: execution.repetition,
        traceId: execution.traceId,
        first: latest(a),
        second: latest(b),
        resolution: final
          ? z.boolean().parse(final.annotation[plan.field])
          : null,
        score: score.score,
        scoreStatus: score.status,
      });
    }
    return {
      method: "binary-review-v1",
      project: actor.project,
      plan,
      adjudicator: actor.actor,
      datasetVersion: result.manifest.datasetVersion,
      taskVersion: result.manifest.taskVersion,
      total: result.executions.length,
      selected: rows.length,
      rows,
      ...alignmentMetrics(rows, plan.mode, plan.threshold),
      caveats: [
        "Selected tasks may differ from the full experiment. Missing labels and scores change denominators.",
        "Repetitions and related examples may be dependent. These descriptive estimates weight executions equally.",
        "Adjudications are reference decisions and may reflect reviewer bias.",
      ],
    };
  };
}
