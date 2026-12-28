import { curation } from "./curation.js";
import { escalation } from "./escalation.js";
import { alignment } from "./alignment.js";
import { checkpoint } from "./checkpoint.js";
import { dashboard } from "./dashboard.js";
import {
  decodeExperiment,
  experiments,
  summarize,
  type ExperimentRow,
} from "./experiments.js";
import { reviews } from "./reviews.js";
import { jobs } from "./jobs.js";
import { history } from "./history.js";
import { PGlite } from "@electric-sql/pglite";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";

export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  service: string;
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  status: number;
}

export async function openStore(directory?: string, now = Date.now) {
  const client = new PGlite(directory);
  return createStore(drizzle(client), () => client.close(), now);
}

export async function createStore(
  db: PgliteDatabase | NodePgDatabase,
  close: () => Promise<void>,
  now: () => number,
  external = false,
) {
  const cutoff = () => new Date(now() - 7 * 86400000).toISOString();
  const purge = () =>
    db.execute(sql`DELETE FROM spans WHERE received <= ${cutoff()}`);
  try {
    await db.transaction(async (tx) => {
      // Serialize bootstrap before any DDL, even on a fresh database.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(473829,1)`);
      if (external) {
        await tx.execute(sql`CREATE SCHEMA IF NOT EXISTS eval_traces`);
        const schema = await tx.execute<{ name: string }>(
          sql`SELECT current_schema() AS name`,
        );
        if (schema.rows[0].name !== "eval_traces")
          throw Error("Unexpected trace schema");
      }
      await tx.execute(sql`CREATE TABLE IF NOT EXISTS trace_migrations (
        version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
      const applied = await tx.execute<{ version: number }>(
        sql`SELECT version FROM trace_migrations ORDER BY version`,
      );
      if (
        applied.rows.length > 11 ||
        applied.rows.some((row, index) => row.version !== index + 1)
      )
        throw new Error("Unsupported trace schema");
      if (!applied.rows.length) {
        // Only the embedded pilot predates the version ledger.
        if (external) {
          const existing = await tx.execute(
            sql`SELECT 1 WHERE to_regclass('eval_traces.spans') IS NOT NULL`,
          );
          if (existing.rows.length) throw Error("Unmanaged spans table");
        }
        await tx.execute(sql`CREATE TABLE IF NOT EXISTS spans (
 project text NOT NULL, trace text NOT NULL, id text NOT NULL,
 received timestamptz NOT NULL, data jsonb NOT NULL,
 PRIMARY KEY(project,trace,id))`);
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS spans_received_idx ON spans(received)`,
        );
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (1)`);
      }
      if (applied.rows.length < 2) {
        await tx.execute(sql`CREATE TABLE dataset_versions (
          project text NOT NULL, dataset text NOT NULL, version text NOT NULL,
          body text NOT NULL, PRIMARY KEY(project,dataset,version))`);
        await tx.execute(sql`CREATE TABLE experiment_runs (
          project text NOT NULL, id text NOT NULL, dataset text NOT NULL,
          version text NOT NULL, body text NOT NULL, checksum text NOT NULL,
          PRIMARY KEY(project,id),
          FOREIGN KEY(project,dataset,version) REFERENCES dataset_versions(project,dataset,version))`);
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (2)`);
      }
      if (applied.rows.length < 3) {
        await tx.execute(sql`ALTER TABLE experiment_runs ADD COLUMN job text`);
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (3)`);
      }
      if (applied.rows.length < 4) {
        await tx.execute(sql`CREATE TABLE review_tasks (
          project text NOT NULL, id text NOT NULL, queue text NOT NULL,
          creator text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
          reviewers text[] NOT NULL, adjudicator text NOT NULL, body text NOT NULL,
          checksum text NOT NULL, PRIMARY KEY(project,id))`);
        await tx.execute(sql`CREATE TABLE review_events (
          project text NOT NULL, task text NOT NULL, actor text NOT NULL,
          revision integer NOT NULL CHECK(revision>0), kind text NOT NULL CHECK(kind IN ('review','resolution')),
          sequence bigint GENERATED ALWAYS AS IDENTITY,
          body text NOT NULL, PRIMARY KEY(project,task,actor,revision),
          FOREIGN KEY(project,task) REFERENCES review_tasks(project,id))`);
        await tx.execute(
          sql`CREATE UNIQUE INDEX one_resolution ON review_events(project,task) WHERE kind='resolution'`,
        );
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (4)`);
      }
      if (applied.rows.length < 5) {
        await tx.execute(sql`CREATE TABLE sdk_experiments (
 project text NOT NULL,id text NOT NULL,dataset text NOT NULL,version text NOT NULL,
 body text NOT NULL,checksum text NOT NULL,PRIMARY KEY(project,id),
 FOREIGN KEY(project,dataset,version) REFERENCES dataset_versions(project,dataset,version))`);
        await tx.execute(sql`CREATE TABLE paired_analyses (
 project text NOT NULL,id text NOT NULL,baseline text NOT NULL,candidate text NOT NULL,
 body text NOT NULL,checksum text NOT NULL,PRIMARY KEY(project,id),
 FOREIGN KEY(project,baseline) REFERENCES sdk_experiments(project,id),
 FOREIGN KEY(project,candidate) REFERENCES sdk_experiments(project,id))`);
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (5)`);
      }
      if (applied.rows.length < 6) {
        await tx.execute(sql`CREATE TABLE sdk_invocations(
 project text NOT NULL, invocation text NOT NULL, id text NOT NULL,
 dataset text NOT NULL,version text NOT NULL,plan text NOT NULL,checksum text NOT NULL,
 PRIMARY KEY(project,invocation),UNIQUE(project,invocation,id),
 FOREIGN KEY(project,dataset,version) REFERENCES dataset_versions(project,dataset,version))`);
        await tx.execute(sql`CREATE TABLE sdk_slots(
 project text NOT NULL,invocation text NOT NULL,id text NOT NULL,
 example text NOT NULL,example_key text NOT NULL,repetition bigint NOT NULL,trace text NOT NULL,span text NOT NULL,
 sequence bigint GENERATED ALWAYS AS IDENTITY,body text,checksum text NOT NULL,operator text,reason text,
 PRIMARY KEY(project,invocation,example_key,repetition),UNIQUE(project,invocation,trace),
 FOREIGN KEY(project,invocation,id) REFERENCES sdk_invocations(project,invocation,id))`);
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (6)`);
      }
      if (applied.rows.length < 7) {
        await tx.execute(sql`CREATE TABLE review_escalations(
 project text NOT NULL,invocation text NOT NULL,experiment text NOT NULL,
 body text NOT NULL,checksum text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project,invocation),
 FOREIGN KEY(project,experiment) REFERENCES sdk_experiments(project,id))`);
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (7)`);
      }
      if (applied.rows.length < 8) {
        await tx.execute(sql`CREATE TABLE gold_curations(
 project text NOT NULL,id text NOT NULL,invocation text NOT NULL,
 dataset text NOT NULL,version text NOT NULL,body text NOT NULL,checksum text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(project,id),
 FOREIGN KEY(project,invocation) REFERENCES review_escalations(project,invocation),
 FOREIGN KEY(project,dataset,version) REFERENCES dataset_versions(project,dataset,version))`);
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (8)`);
      }
      if (applied.rows.length < 9) {
        await tx.execute(
          sql`ALTER TABLE review_events ADD COLUMN checksum text`,
        );
        // SQL JSON extraction rejects some escapes accepted by legacy JS writers.
        // Keep the locked original text intact and bound memory during validation.
        await tx.execute(sql`DECLARE legacy_events NO SCROLL CURSOR FOR
          SELECT actor, revision, kind, body FROM review_events`);
        for (;;) {
          const batch = await tx.execute<{
            actor: string;
            revision: number;
            kind: string;
            body: string;
          }>(sql`FETCH FORWARD 100 FROM legacy_events`);
          if (!batch.rows.length) break;
          for (const row of batch.rows) {
            const event = JSON.parse(row.body);
            if (
              event.actor !== row.actor ||
              event.revision !== row.revision ||
              event.kind !== row.kind
            )
              throw Error("Review event identity mismatch");
          }
        }
        await tx.execute(sql`CLOSE legacy_events`);
        await tx.execute(sql`CREATE FUNCTION review_event_digest(e review_events)
          RETURNS text LANGUAGE sql STABLE AS $$
          SELECT encode(sha256(convert_to(json_build_array(
            e.project,e.task,e.actor,e.revision,e.kind,e.sequence,e.body
          )::text, 'UTF8')), 'hex')
        $$`);
        await tx.execute(
          sql`UPDATE review_events AS e SET checksum=review_event_digest(e)`,
        );
        await tx.execute(
          sql`ALTER TABLE review_events ALTER COLUMN checksum SET NOT NULL`,
        );
        await tx.execute(sql`CREATE FUNCTION stamp_review_event()
          RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            NEW.checksum := review_event_digest(NEW);
            RETURN NEW;
          END
        $$`);
        await tx.execute(sql`CREATE TRIGGER stamp_review_event BEFORE INSERT ON review_events
          FOR EACH ROW EXECUTE FUNCTION stamp_review_event()`);
        await tx.execute(sql`INSERT INTO trace_migrations(version) VALUES (9)`);
      }
      if (applied.rows.length < 10) {
        await tx.execute(
          sql`ALTER TABLE sdk_experiments ADD COLUMN summary text, ADD COLUMN summary_checksum text`,
        );
        // An archive can be much larger than a page of metadata. Decode one at a time.
        await tx.execute(sql`DECLARE legacy_experiments NO SCROLL CURSOR FOR
          SELECT project,id,dataset,version,body,checksum FROM sdk_experiments`);
        for (;;) {
          const { rows } = await tx.execute<
            ExperimentRow & { project: string; id: string }
          >(sql`FETCH NEXT FROM legacy_experiments`);
          if (!rows.length) break;
          const row = rows[0];
          const result = decodeExperiment(row.project, row.id, row);
          const { summary, stamp } = summarize(
            row.project,
            result,
            row.checksum,
          );
          await tx.execute(sql`UPDATE sdk_experiments SET summary=${summary},summary_checksum=${stamp}
            WHERE project=${row.project} AND id=${row.id}`);
        }
        await tx.execute(sql`CLOSE legacy_experiments`);
        await tx.execute(
          sql`ALTER TABLE sdk_experiments ALTER COLUMN summary SET NOT NULL, ALTER COLUMN summary_checksum SET NOT NULL`,
        );
        // Published evidence is immutable. Do not trust its projection after a direct rewrite.
        await tx.execute(sql`CREATE FUNCTION invalidate_experiment_summary()
          RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            NEW.summary_checksum := 'invalid';
            RETURN NEW;
          END
        $$`);
        await tx.execute(sql`CREATE TRIGGER invalidate_experiment_summary BEFORE UPDATE OF body ON sdk_experiments
          FOR EACH ROW WHEN (OLD.body IS DISTINCT FROM NEW.body)
          EXECUTE FUNCTION invalidate_experiment_summary()`);
        await tx.execute(
          sql`INSERT INTO trace_migrations(version) VALUES (10)`,
        );
      }
      if (applied.rows.length < 11) {
        // Never place a private answer mapping in the JSON exposed to reviewers.
        await tx.execute(
          sql`ALTER TABLE review_tasks ADD COLUMN pair_source text`,
        );
        await tx.execute(
          sql`INSERT INTO trace_migrations(version) VALUES (11)`,
        );
      }
    });
    await purge();
  } catch (error) {
    await close();
    throw error;
  }
  const timer = setInterval(() => {
    void purge().catch(() => console.error("Trace purge failed"));
  }, 3600000);
  timer.unref();
  const archive = experiments(db, now),
    queue = reviews(db);
  return {
    alignment: alignment(archive, queue),
    escalate: escalation(db, archive),
    curate: curation(db, archive, queue),
    checkpoint: (project: string, key: string) => checkpoint(db, project, key),
    experiments: archive,
    dashboard: dashboard(db, now),
    reviews: queue,
    history: history(db),
    jobs: jobs(db),
    async close() {
      clearInterval(timer);
      await close();
    },
    async save(project: string, spans: Span[]) {
      if (!spans.length) return;
      const received = new Date(now()).toISOString();
      const values = spans.map(
        (s) =>
          sql`(${project},${s.traceId},${s.spanId},${received},${JSON.stringify(s)}::jsonb)`,
      );
      await db.execute(sql`INSERT INTO spans (project,trace,id,received,data) VALUES ${sql.join(values, sql`, `)}
 ON CONFLICT(project,trace,id) DO UPDATE SET data=excluded.data, received=excluded.received WHERE spans.received <= ${cutoff()}`);
    },
    async list(project: string) {
      return (
        await db.execute(sql`SELECT trace AS "traceId", count(*)::int AS "spanCount" FROM spans
 WHERE project=${project} AND received > ${cutoff()} GROUP BY trace ORDER BY max(received) DESC,trace LIMIT 100`)
      ).rows;
    },
    async read(project: string, trace: string) {
      return (
        await db.execute<{
          data: Span;
        }>(sql`SELECT data FROM spans WHERE project=${project} AND trace=${trace} AND received > ${cutoff()}
 ORDER BY (data->>'startTimeUnixNano')::numeric,id LIMIT 1001`)
      ).rows.map((r) => r.data);
    },
  };
}
export type Store = Awaited<ReturnType<typeof openStore>>;
