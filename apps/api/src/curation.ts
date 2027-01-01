import { isDeepStrictEqual } from "node:util";
import { sql } from "drizzle-orm";
import { z } from "zod";
import {
  canonical,
  importDataset,
  exportDataset,
  type Json,
} from "@eval/contracts/dataset";
import { validateAnnotation } from "@eval/contracts/review";
import { history, digest } from "./history.js";
import type { Identity } from "./review-types.js";
import type { experiments } from "./experiments.js";
import type { reviews } from "./reviews.js";
import { escalationTaskId, type escalation } from "./escalation.js";

type SelectedAnswer = {
  reference: string;
  provenance: {
    exampleId: string;
    taskId: string;
    traceId: string;
    repetition: number;
    revision: number;
    reviewerRevisions: Record<string, number>;
    decisionDigest: string;
    source: "output" | "correction";
  };
};
type Report = Awaited<ReturnType<ReturnType<typeof escalation>>>;
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const request = z.strictObject({
  curationId: id,
  invocation: id,
  destinationDatasetId: id,
  mapping: z.literal("corrected-text-v1"),
  taskIds: z.array(id).min(1),
});
export type CurationPlan = z.input<typeof request>;
function same(actual: unknown, expected: unknown) {
  if (!isDeepStrictEqual(actual, expected))
    throw Error("Curation evidence mismatch");
}
const encode = (value: unknown) => canonical(value as Json);

// The actor explicitly selects one final answer per example. Source rows are immutable.
export function curation(
  db: Parameters<typeof history>[0],
  archive: ReturnType<typeof experiments>,
  queue: ReturnType<typeof reviews>,
) {
  return async (identity: Identity, input: CurationPlan) => {
    const actor = { ...identity };
    const { project } = actor;
    const { curationId, invocation, destinationDatasetId, mapping, taskIds } =
      request.parse(input);
    const { rows } = await db.execute<{
      body: string;
      checksum: string;
      experiment: string;
    }>(
      sql`SELECT body,checksum,experiment FROM review_escalations WHERE project=${project} AND invocation=${invocation}`,
    );
    const entry = rows[0];
    if (!entry) throw Error("Escalation unavailable");
    same(digest(entry.body), entry.checksum);
    const report: Report = JSON.parse(entry.body);
    const { experimentId, datasetVersion, adjudicator, reviewers } =
      report.plan;
    same(
      [report.owner.project, report.plan.invocation, experimentId, adjudicator],
      [project, invocation, entry.experiment, actor.actor],
    );
    const run = (await archive.load(project, experimentId))!;
    same(run.manifest.datasetVersion, datasetVersion);
    const { datasetId } = run.manifest;
    if (destinationDatasetId === datasetId)
      throw Error("Use a distinct destination dataset");
    const source = (await history(db).loadDataset(
      project,
      datasetId,
      datasetVersion,
    ))!;
    const executions = new Map(
      run.executions.map((e) => [
        escalationTaskId(project, invocation, experimentId, e.traceId),
        e,
      ]),
    );
    const allowed = new Set(report.taskIds);
    const originals = new Map(source.items.map((item) => [item.id, item]));
    const answers = new Map<string, SelectedAnswer>();
    for (const taskId of taskIds) {
      if (!allowed.has(taskId)) throw Error("Task outside escalation");
      const execution = executions.get(taskId)!;
      if (
        execution.status !== "completed" ||
        typeof execution.output !== "string"
      )
        throw Error("Expected completed text answer");
      const { exampleId, repetition, traceId, output } = execution;
      if (answers.has(exampleId)) throw Error("Select one task per example");
      const task = await queue.read(actor, taskId);
      same(
        [
          task.role,
          task.reviewers,
          task.definition.versions,
          task.target,
          task.task,
        ],
        [
          "adjudicator",
          reviewers,
          report.versions,
          "sdk/" + experimentId + "/" + traceId,
          {
            exampleId,
            repetition,
            input: originals.get(exampleId)!.input,
            output,
          },
        ],
      );
      const final = task.events.find((event) => event.kind === "resolution");
      if (!final) throw Error("Expected final adjudication");
      const revisions = Object.fromEntries(
        task.events
          .filter((event) => event.kind === "review")
          .map((event) => [event.actor, event.revision]),
      );
      same(
        [final.actor, final.versions, final.expectedRevisions],
        [adjudicator, report.versions, revisions],
      );
      same(Object.keys(revisions).sort(), [...reviewers].sort());
      const annotation = validateAnnotation(task.definition, final.annotation);
      const reference = annotation.correct
        ? output
        : z.string().parse(annotation.correction);
      answers.set(exampleId, {
        reference,
        provenance: {
          exampleId,
          taskId,
          traceId,
          repetition,
          revision: final.revision,
          reviewerRevisions: revisions,
          decisionDigest: digest(encode(final)),
          source: annotation.correct ? "output" : "correction",
        },
      });
    }
    const ordered = source.items.filter((item) => answers.has(item.id));
    const dataset = importDataset(
      destinationDatasetId,
      ordered
        .map(({ id, input }) =>
          encode({ id, input, reference: answers.get(id)!.reference }),
        )
        .join("\n"),
    );
    const provenance = {
      project,
      curationId,
      invocation,
      destinationDatasetId,
      destinationVersion: dataset.version,
      mapping,
      adjudicator,
      experimentId,
      datasetId,
      datasetVersion,
      escalationDigest: entry.checksum,
      experimentDigest: digest(encode(run)),
      versions: report.versions,
      items: ordered.map((item) => answers.get(item.id)!.provenance),
    };
    const body = encode(provenance);
    const checksum = digest(body);
    await db.transaction(async (tx) => {
      await history(tx).saveDataset(project, dataset);
      const published = await history(tx).loadDataset(
        project,
        destinationDatasetId,
        dataset.version,
      );
      same(exportDataset(published!), exportDataset(dataset));
      const saved =
        await tx.execute(sql`INSERT INTO gold_curations(project,id,invocation,dataset,version,body,checksum)
 VALUES(${project},${curationId},${invocation},${destinationDatasetId},${dataset.version},${body},${checksum}) ON CONFLICT DO NOTHING RETURNING id`);
      if (!saved.rows.length) {
        const prior = await tx.execute(
          sql`SELECT id FROM gold_curations WHERE project=${project} AND id=${curationId} AND invocation=${invocation} AND dataset=${destinationDatasetId} AND version=${dataset.version} AND checksum=${checksum} AND body=${body}`,
        );
        if (!prior.rows.length) throw Error("Curation ID conflict");
      }
    });
    return {
      dataset,
      provenance,
      caveat:
        "A selected regression set can overrepresent difficult cases. Keep it separate from representative benchmarks.",
    };
  };
}
