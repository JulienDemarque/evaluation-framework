import { sql } from "drizzle-orm";
import { z } from "zod";
import { canonical } from "@eval/contracts/json";
import { compileDefinition } from "@eval/contracts/compile";
import { type Definition } from "@eval/contracts/review";
import type { Assignment, Identity } from "./review-types.js";
import { reviewActor, reviews } from "./reviews.js";
import { history, digest } from "./history.js";
import type { experiments } from "./experiments.js";

const label = z.string().min(1);
const probability = z.number().min(0).max(1);
const schema = z
  .strictObject({
    invocation: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
    experimentId: label,
    datasetVersion: label,
    evaluatorId: label,
    evaluatorVersion: label,
    mode: z.literal("probability"),
    policyVersion: label.regex(/^[A-Za-z0-9._-]{1,128}$/),
    low: probability,
    high: probability,
    reviewers: z.tuple([reviewActor, reviewActor]),
    adjudicator: reviewActor,
    disclosure: z.literal("input-output-v1"),
  })
  .refine(
    (p) =>
      p.low <= p.high && new Set([...p.reviewers, p.adjudicator]).size === 3,
  );
export type EscalationPlan = z.input<typeof schema>;
const fields = {
  exampleId: "Example ID",
  repetition: "Repetition",
  input: "Input",
  output: "Answer",
};
const definition: Definition = {
  task: Object.keys(fields).map((name) => ({ name, type: "json" })),
  annotation: [
    {
      name: "correct",
      type: "boolean",
      label: "Is the answer correct?",
      required: true,
    },
    {
      name: "correction",
      type: "correction",
      label: "Corrected answer",
      required: true,
      maxLength: 10000,
      when: { field: "correct", equals: false },
    },
  ],
  layout: {
    type: "columns",
    children: [
      {
        type: "stack",
        children: Object.entries(fields).map(([source, label]) => ({
          source,
          label,
          type: "json",
        })),
      },
      {
        type: "stack",
        children: [
          { type: "boolean", name: "correct" },
          { type: "correction", name: "correction" },
        ],
      },
    ],
  },
};

// Part of the persisted input-output-v1 contract, also used to verify gold provenance.
export function escalationTaskId(
  project: string,
  invocation: string,
  experimentId: string,
  traceId: string,
) {
  return digest(canonical([project, invocation, experimentId, traceId]));
}

// Only the trusted project operator can authorize disclosure of inputs and outputs.
export function escalation(
  db: Parameters<typeof history>[0],
  archive: ReturnType<typeof experiments>,
) {
  return async (identity: Identity, input: EscalationPlan) => {
    const owner = {
      project: z
        .string()
        .regex(/^[a-z0-9_-]{1,64}$/)
        .parse(identity.project),
      actor: reviewActor.parse(identity.actor),
    };
    const { project } = owner;
    const plan = schema.parse(input);
    const { experimentId, invocation, reviewers, adjudicator } = plan;
    const run = await archive.load(project, experimentId);
    if (!run || run.manifest.datasetVersion !== plan.datasetVersion)
      throw Error("Experiment unavailable");
    const evaluator = run.manifest.evaluators.find(
      (e) => e.id === plan.evaluatorId,
    );
    if (
      !evaluator ||
      evaluator.version !== plan.evaluatorVersion ||
      evaluator.min !== 0 ||
      evaluator.max !== 1 ||
      evaluator.direction !== "higher"
    )
      throw Error("Incompatible probability evaluator");
    const dataset = (await history(db).loadDataset(
      project,
      run.manifest.datasetId,
      plan.datasetVersion,
    ))!;
    const items = new Map(dataset.items.map((item) => [item.id, item]));
    const missing = { task_failed: 0, evaluator_failed: 0, invalid_score: 0 };
    let outside = 0;
    const selected: Pick<Assignment, "id" | "task" | "target">[] = [];
    for (const execution of run.executions) {
      if (execution.status === "failed") {
        missing.task_failed++;
        continue;
      }
      const outcome = execution.scores.find((s) => s.id === evaluator.id)!;
      if (outcome.status !== "scored") {
        missing[outcome.status]++;
        continue;
      }
      if (outcome.score < plan.low || outcome.score > plan.high) {
        outside++;
        continue;
      }
      const { exampleId, repetition, traceId, output } = execution;
      const id = escalationTaskId(project, invocation, experimentId, traceId);
      const task = {
        exampleId,
        repetition,
        input: items.get(exampleId)!.input,
        output,
      };
      selected.push({
        id,
        task,
        target: "sdk/" + experimentId + "/" + traceId,
      });
    }
    const report = {
      owner,
      plan,
      versions: compileDefinition(definition).versions,
      total: run.executions.length,
      selected: selected.length,
      outside,
      missing,
      taskIds: selected.map((s) => s.id),
      // Stored verbatim for replay. Preserve this wording for version 1.
      caveat:
        "Selection by score can bias estimates. Repetitions may be dependent.",
    };
    const body = canonical(report);
    const checksum = digest(body);
    await db.transaction(async (tx) => {
      const inserted =
        await tx.execute(sql`INSERT INTO review_escalations(project,invocation,experiment,body,checksum)
 VALUES(${project},${invocation},${experimentId},${body},${checksum})
 ON CONFLICT DO NOTHING RETURNING invocation`);
      if (!inserted.rows.length) {
        const { rows } =
          await tx.execute(sql`SELECT invocation FROM review_escalations
 WHERE project=${project} AND invocation=${invocation} AND experiment=${experimentId} AND checksum=${checksum} AND body=${body}`);
        if (!rows.length) throw Error("Escalation invocation conflict");
        return;
      }
      const queue = reviews(tx);
      for (const row of selected)
        await queue.assign(owner, {
          ...row,
          queue: "review",
          reviewers,
          adjudicator,
          definition,
        });
    });
    return report;
  };
}
