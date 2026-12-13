import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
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
  const db = drizzle(client);
  const cutoff = () => new Date(now() - 7 * 86400000).toISOString();
  const purge = () =>
    db.execute(sql`DELETE FROM spans WHERE received <= ${cutoff()}`);
  try {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS spans (
 project text NOT NULL, trace text NOT NULL, id text NOT NULL,
 received timestamptz NOT NULL, data jsonb NOT NULL,
 PRIMARY KEY(project,trace,id))`);
    await purge();
  } catch (error) {
    await client.close();
    throw error;
  }
  const timer = setInterval(() => {
    void purge().catch(() => console.error("Trace purge failed"));
  }, 3600000);
  timer.unref();
  return {
    async close() {
      clearInterval(timer);
      await client.close();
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
