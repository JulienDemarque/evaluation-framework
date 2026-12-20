import { sql } from "drizzle-orm";
import { compareExperiments } from "@eval/sdk";
import { experiments } from "./experiments.js";
import { history } from "./history.js";

type Query =
  | Record<string, never>
  | { id: string }
  | { baseline: string; candidate: string; includeExamples?: true };

// Read only. Preflight immutable record sizes before parsing payloads or resampling.
export function dashboard(
  db: Parameters<typeof history>[0],
  now: () => number,
) {
  const { load } = experiments(db, now);
  const { loadDataset } = history(db);
  return async (project: string, query: Query) => {
    const ids =
      "id" in query
        ? [query.id]
        : "baseline" in query
          ? [query.baseline, query.candidate]
          : [];
    const filter = ids.length
      ? sql`AND e.id IN (${sql.join(
          ids.map((id) => sql`${id}`),
          sql`,`,
        )})`
      : sql``;
    const { rows } = await db.execute<{
      id: string;
      bytes: number;
      dataset_bytes: number;
    }>(sql`
 SELECT e.id,octet_length(e.body) AS bytes,octet_length(d.body) AS dataset_bytes
 FROM sdk_experiments e JOIN dataset_versions d ON d.project=e.project AND d.dataset=e.dataset AND d.version=e.version
 WHERE e.project=${project} ${filter} ORDER BY e.id LIMIT 101`);
    if (ids.some((id) => !rows.some((row) => row.id === id))) return 404;
    if (
      rows.length > 100 ||
      rows.reduce((n, row) => n + row.bytes, 0) > 8388608
    )
      return 413;
    if (!ids.length) {
      const summaries = [];
      for (const row of rows) {
        const result = (await load(project, row.id))!;
        const {
          id,
          name,
          datasetId,
          datasetVersion,
          taskVersion,
          repetitions,
        } = result.manifest;
        summaries.push({
          id,
          name,
          datasetId,
          datasetVersion,
          taskVersion,
          repetitions,
          examples: result.executions.length / repetitions,
        });
      }
      return { experiments: summaries };
    }
    if (rows.some((row) => row.dataset_bytes > 4194304)) return 413;
    const a = (await load(project, ids[0]))!;
    const m = a.manifest;
    const dataset = (await loadDataset(
      project,
      m.datasetId,
      m.datasetVersion,
    ))!;
    if (ids.length === 1) {
      const executions = a.executions.map(
        ({
          exampleId,
          repetition,
          traceId,
          spanId,
          status,
          scores,
          output,
        }: (typeof a.executions)[number] & { output?: unknown }) => ({
          exampleId,
          repetition,
          traceId,
          spanId,
          status,
          ...(status === "completed" && { output }),
          scores: scores.map(({ id, version, status, score }) => ({
            id,
            version,
            status,
            score,
          })),
        }),
      );
      return { items: dataset.items, executions };
    }
    const b = (await load(project, ids[1]))!;
    const n = b.manifest;
    if (
      m.id === n.id ||
      m.datasetId !== n.datasetId ||
      m.datasetVersion !== n.datasetVersion ||
      m.repetitions !== n.repetitions
    )
      return 409;
    if (dataset.items.length * m.evaluators.length > 1024) return 413;
    const report = compareExperiments(dataset, a, b);
    const detailed = "includeExamples" in query;
    return {
      ...(detailed && { exampleIds: dataset.items.map((item) => item.id) }),
      evaluations: report.evaluations.map((e) =>
        e.status === "incompatible"
          ? { id: e.id, status: e.status }
          : {
              id: e.id,
              status: e.status,
              definition: {
                version: e.definition.version,
                direction: e.definition.direction,
              },
              ...(detailed && {
                rows: e.examples.map(({ baseline, candidate, repetitions }) => {
                  const missing = (side: "baseline" | "candidate") => {
                    const first = repetitions.find(
                      (r) => r[side].score === null,
                    );
                    return (
                      first && {
                        repetition: first.repetition,
                        status: first[side].status,
                      }
                    );
                  };
                  return {
                    baseline,
                    candidate,
                    baselineMissing: missing("baseline"),
                    candidateMissing: missing("candidate"),
                  };
                }),
              }),
              paired: e.paired,
              total: e.total,
              baseline: e.baseline,
              candidate: e.candidate,
              difference: e.difference,
              interval: e.interval,
              reason: e.reason,
            },
      ),
    };
  };
}
