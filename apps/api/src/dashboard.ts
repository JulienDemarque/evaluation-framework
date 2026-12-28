import { sql } from "drizzle-orm";
import { compareExperiments } from "@eval/sdk";
import { experiments, summaryDigest } from "./experiments.js";
import { history } from "./history.js";

import type { Selection, Authorize } from "./dispatch.js";
type Query =
  | Selection
  | (Selection & {
      baselineRepetition: number;
      candidateRepetition: number;
      send: NonNullable<ReturnType<Authorize>>;
    })
  | Record<string, never>
  | { after: string }
  | { id: string }
  | { baseline: string; candidate: string; includeExamples?: true };

// Dispatch requires an explicit server-side capability. Preflight immutable record sizes before parsing payloads or resampling.
export function dashboard(
  db: Parameters<typeof history>[0],
  now: () => number,
) {
  const { load } = experiments(db, now);
  const { loadDataset } = history(db);
  return async (project: string, query: Query) => {
    if (!("id" in query) && !("baseline" in query)) {
      const cursor = "after" in query ? sql`AND id > ${query.after}` : sql``;
      const { rows } = await db.execute<{
        id: string;
        dataset: string;
        version: string;
        checksum: string;
        summary: string | null;
        summary_checksum: string;
      }>(sql`SELECT id,dataset,version,checksum,summary_checksum,
          CASE WHEN octet_length(summary)<=65536 THEN summary END AS summary
        FROM sdk_experiments WHERE project=${project} ${cursor}
        ORDER BY id LIMIT 26`);
      const page = rows.slice(0, 25);
      if (page.some((row) => row.summary === null)) return 413;
      const entries = page.map(
        ({ id, dataset, version, checksum, summary, summary_checksum }) => {
          if (
            summaryDigest(project, id, dataset, version, checksum, summary!) !==
            summary_checksum
          )
            throw Error("Experiment summary integrity check failed");
          return JSON.parse(summary!);
        },
      );
      return {
        experiments: entries,
        ...(rows.length > 25 ? { next: page[24].id } : {}),
      };
    }
    const ids = "id" in query ? [query.id] : [query.baseline, query.candidate];
    const filter = sql`AND e.id IN (${sql.join(
      ids.map((id) => sql`${id}`),
      sql`,`,
    )})`;
    const { rows } = await db.execute<{
      id: string;
      bytes: number;
      dataset_bytes: number;
    }>(sql`
 SELECT e.id,octet_length(e.body) AS bytes,octet_length(d.body) AS dataset_bytes
 FROM sdk_experiments e JOIN dataset_versions d ON d.project=e.project AND d.dataset=e.dataset AND d.version=e.version
 WHERE e.project=${project} ${filter} LIMIT 2`);
    if (ids.some((id) => !rows.some((row) => row.id === id))) return 404;
    if (rows.reduce((n, row) => n + row.bytes, 0) > 8388608) return 413;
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
    if ("exampleId" in query) {
      const { baseline, candidate, exampleId } = query;
      const item = dataset.items.find((i) => i.id === exampleId);
      if (!item) return 404;
      const left = a.executions.filter((e) => e.exampleId === exampleId);
      const right = b.executions.filter((e) => e.exampleId === exampleId);
      if ("send" in query) {
        const { baselineRepetition, candidateRepetition } = query;
        return query.send(
          {
            baseline,
            candidate,
            exampleId,
            baselineRepetition,
            candidateRepetition,
          },
          item.input,
          left,
          right,
        );
      }
      function preview(e: (typeof left)[number]) {
        return {
          repetition: e.repetition,
          status: e.status,
          ...(e.status === "completed" && { output: e.output }),
        };
      }
      return {
        input: item.input,
        baseline: left.map(preview),
        candidate: right.map(preview),
      };
    }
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
                        scores: repetitions.map((r) => r[side].score),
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
