import { isDeepStrictEqual } from "node:util";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { compileDefinition } from "@eval/contracts/compile";
import {
  reviewSnapshot,
  validateTask,
  validateAnnotation,
  type Compiled,
  type Task,
} from "@eval/contracts/review";
import { digest, type history } from "./history.js";
import {
  ReviewError,
  type Assignment,
  type Identity,
  type Event,
  type Submission,
} from "./review-types.js";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const reviewActor = id.refine(
  (v) => v !== "prototype" && !Object.hasOwn(Object.prototype, v),
);
const assignmentSchema = z.strictObject({
  id,
  queue: id,
  target: z.string().trim().min(1).max(512),
  reviewers: z.array(reviewActor).min(1).max(32),
  adjudicator: reviewActor,
  task: z.unknown(),
  definition: z.unknown(),
});
type Database = Parameters<typeof history>[0];
type Row = {
  body: string;
  checksum: string;
  creator: string;
  queue: string;
  created_at: string | Date;
  adjudicator: string;
};
type Meta = { definition: Compiled; task: Task; target: string };

function scoped({ project, actor }: Identity) {
  return sql`project=${project} AND (${actor}=ANY(reviewers) OR adjudicator=${actor})`;
}
function unpack(row: Row) {
  if (digest(row.body) !== row.checksum)
    throw Error("Review integrity check failed");
  return JSON.parse(row.body) as Meta;
}

function publicEvidence({ definition, task, target }: Meta) {
  return { definition, task, target };
}
export function reviews(db: Database) {
  async function insert(owner: Identity, input: Assignment, source?: object) {
    const { id, queue, target, reviewers, adjudicator, definition, task } =
      assignmentSchema.parse(input);
    reviewActor.parse(owner.actor);
    if (new Set([...reviewers, adjudicator]).size !== reviewers.length + 1)
      throw new ReviewError(400);
    const compiled = compileDefinition(definition);
    const body = JSON.stringify({
      target,
      definition: compiled,
      task: validateTask(compiled, task),
    });
    const mapping = source ? JSON.stringify(source) : null;
    const { rows } =
      await db.execute(sql`INSERT INTO review_tasks(project,id,queue,creator,reviewers,adjudicator,body,checksum,pair_source)
     VALUES(${owner.project},${id},${queue},${owner.actor},ARRAY[${sql.join(
       reviewers.map((r) => sql`${r}`),
       sql`,`,
     )}]::text[],${adjudicator},${body},${digest(body)},${mapping})
     ON CONFLICT DO NOTHING RETURNING id`);
    if (rows.length) return true;
    if (!source) throw new ReviewError(409);
    // A retry must match the durable assignment, including the private mapping.
    const prior =
      await db.execute(sql`SELECT id FROM review_tasks WHERE project=${owner.project} AND id=${id}
      AND creator=${owner.actor} AND queue=${queue} AND adjudicator=${adjudicator}
      AND reviewers=ARRAY[${sql.join(
        reviewers.map((r) => sql`${r}`),
        sql`,`,
      )}]::text[]
      AND pair_source=${mapping} AND body=${body} AND checksum=${digest(body)}`);
    return prior.rows.length === 1;
  }
  return {
    assignPair: insert,
    async assign(owner: Identity, input: Assignment) {
      await insert(owner, input);
    },
    async list(identity: Identity) {
      const { rows } = await db.execute<{
        id: string;
        queue: string;
        role: string;
        closed: boolean;
        submitted: boolean;
      }>(sql`
    SELECT id,queue,CASE WHEN adjudicator=${identity.actor} THEN 'adjudicator' ELSE 'reviewer' END AS role,
      EXISTS(SELECT 1 FROM review_events e WHERE e.project=t.project AND e.task=t.id AND e.kind='resolution') AS closed,
      EXISTS(SELECT 1 FROM review_events e WHERE e.project=t.project AND e.task=t.id AND e.actor=${identity.actor}) AS submitted
    FROM review_tasks t WHERE ${scoped(identity)} ORDER BY queue,id`);
      return rows;
    },
    async read(identity: Identity, id: string) {
      const { rows } = await db.execute<
        Row & {
          damaged: boolean;
          closed: boolean;
          events: string[];
          reviewers: string[];
        }
      >(sql`
    SELECT queue,creator,created_at,adjudicator,reviewers,body,checksum,
     EXISTS(SELECT 1 FROM review_events e WHERE e.project=t.project AND e.task=t.id AND e.kind='resolution') AS closed,
     EXISTS(SELECT 1 FROM review_events e WHERE e.project=t.project AND e.task=t.id
       AND e.checksum IS DISTINCT FROM review_event_digest(e)) AS damaged,
     ARRAY(SELECT e.body FROM review_events e WHERE e.project=t.project AND e.task=t.id
       AND (e.actor=${identity.actor} OR t.adjudicator=${identity.actor}) ORDER BY e.sequence) AS events
    FROM review_tasks t WHERE ${scoped(identity)} AND id=${id}`);
      const row = rows[0];
      if (!row) throw new ReviewError(404);
      if (row.damaged) throw Error("Review event integrity check failed");
      return {
        ...publicEvidence(unpack(row)),
        id,
        queue: row.queue,
        creator: row.creator,
        createdAt: new Date(row.created_at).toISOString(),
        role: row.adjudicator === identity.actor ? "adjudicator" : "reviewer",
        ...(row.adjudicator === identity.actor && { reviewers: row.reviewers }),
        closed: row.closed,
        events: row.events.map((body) => JSON.parse(body) as Event),
      };
    },
    async submit({ project, actor }: Identity, id: string, input: Submission) {
      const decision: Submission = reviewSnapshot(input);
      return db.transaction(async (tx) => {
        // Lock only the task. The next statement sees decisions committed by the previous writer.
        const task = await tx.execute<Row & { reviewers: string[] }>(sql`
     SELECT body,checksum,adjudicator,reviewers FROM review_tasks
     WHERE ${scoped({ project, actor })} AND id=${id} FOR UPDATE`);
        const row = task.rows[0];
        if (
          !row ||
          (decision.kind === "resolution") !== (actor === row.adjudicator)
        )
          throw new ReviewError(404);
        const { definition } = unpack(row);
        if (!isDeepStrictEqual(decision.versions, definition.versions))
          throw new ReviewError(409);
        const revisions = await tx.execute<{
          actor: string;
          revision: number;
          damaged: boolean;
        }>(sql`
      SELECT actor,max(revision) AS revision, bool_or(checksum IS DISTINCT FROM review_event_digest(e)) AS damaged FROM review_events e
      WHERE project=${project} AND task=${id} GROUP BY actor`);
        if (revisions.rows.some((r) => r.damaged))
          throw Error("Review event integrity check failed");
        const latest = Object.fromEntries(
          revisions.rows.map((r) => [r.actor, r.revision]),
        );
        if (latest[row.adjudicator]) throw new ReviewError(409);
        const revision = (latest[actor] ?? 0) + 1;
        if (decision.kind === "review") {
          if (decision.expectedRevision !== revision - 1)
            throw new ReviewError(409);
        } else {
          if (
            revisions.rows.length !== row.reviewers.length ||
            !isDeepStrictEqual(latest, decision.expectedRevisions)
          )
            throw new ReviewError(409);
          if (!decision.rationale.trim()) throw new ReviewError(400);
        }
        try {
          validateAnnotation(definition, decision.annotation);
        } catch {
          throw new ReviewError(422);
        }
        const event: Event = {
          ...decision,
          actor,
          revision,
          at: new Date().toISOString(),
        };
        await tx.execute(sql`INSERT INTO review_events(project,task,actor,revision,kind,body)
      VALUES(${project},${id},${actor},${revision},${decision.kind},${JSON.stringify(event)})`);
        return event;
      });
    },
  };
}
