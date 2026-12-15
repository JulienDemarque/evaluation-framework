import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import {
  exportDataset,
  importDataset,
  type Dataset,
} from "./domain/dataset.js";
import { type Run } from "./domain/experiment.js";

export const digest = (body: string) =>
  createHash("sha256").update(body).digest("hex");

// Trusted library boundary. The caller supplies the authenticated project.
// Keep JSON as text to preserve canonical Unicode, numeric values and key order.
export function history(db: PgliteDatabase | NodePgDatabase) {
  async function loadDataset(project: string, id: string, version: string) {
    const { rows } = await db.execute<{
      body: string;
    }>(sql`SELECT body FROM dataset_versions
 WHERE project=${project} AND dataset=${id} AND version=${version}`);
    if (!rows.length) return undefined;
    const snapshot = importDataset(id, rows[0].body);
    if (snapshot.version !== version)
      throw Error("Dataset integrity check failed");
    return snapshot;
  }
  type StoredRun = {
    id: string;
    body: string;
    checksum: string;
    dataset: string;
    version: string;
  };
  async function loadRun(
    project: string,
    id: string,
  ): Promise<Run | undefined> {
    const { rows } =
      await db.execute<StoredRun>(sql`SELECT id,body,checksum,dataset,version FROM experiment_runs
 WHERE project=${project} AND id=${id} AND (job IS NULL OR job='complete')`);
    if (!rows.length) return undefined;
    return decodeRun(project, rows[0]);
  }
  function decodeRun(
    project: string,
    { id, body, checksum, dataset, version }: StoredRun,
  ): Run {
    if (digest(body) !== checksum) throw Error("Run integrity check failed");
    const run: Run = JSON.parse(body, (_key, v) => Object.freeze(v));
    if (
      run.projectId !== project ||
      run.runId !== id ||
      run.datasetId !== dataset ||
      run.datasetVersion !== version
    )
      throw Error("Run identity mismatch");
    return run;
  }
  return {
    loadDataset,
    async listRuns(project: string) {
      const { rows } =
        await db.execute<StoredRun>(sql`SELECT id,body,checksum,dataset,version FROM experiment_runs
 WHERE project=${project} AND (job IS NULL OR job='complete') ORDER BY id`);
      return rows.map((row) => {
        const {
          runId,
          experimentId,
          variantId,
          variantVersion,
          datasetId,
          datasetVersion,
          evaluator: { id, version },
        } = decodeRun(project, row);
        return {
          runId,
          experimentId,
          variantId,
          variantVersion,
          datasetId,
          datasetVersion,
          evaluator: { id, version },
        };
      });
    },
    async saveDataset(project: string, dataset: Dataset) {
      const body = exportDataset(dataset);
      const { datasetId, version } = importDataset(dataset.datasetId, body);
      if (version !== dataset.version) throw Error("Dataset version mismatch");
      await db.execute(sql`INSERT INTO dataset_versions(project,dataset,version,body)
 VALUES(${project},${datasetId},${version},${body}) ON CONFLICT DO NOTHING`);
    },
    async saveRun(project: string, run: Run) {
      if (project !== run.projectId) throw Error("Run project mismatch");
      const dataset = importDataset(
        run.datasetId,
        run.results.map((r) => JSON.stringify(r.item)).join("\n"),
      );
      if (dataset.version !== run.datasetVersion)
        throw Error("Run items do not match dataset");
      const body = JSON.stringify(run);
      if (run.evaluator.id === "structured-judge") {
        if (!run.sourceRunId) throw Error("Missing source run ID");
        const original = await loadRun(project, run.sourceRunId);
        if (
          !original ||
          original.evaluator.id !== "exact-json" ||
          !isDeepStrictEqual(predictions(original), predictions(run))
        )
          throw Error("Source predictions do not match");
      }
      const { rows } =
        await db.execute(sql`INSERT INTO experiment_runs(project,id,dataset,version,body,checksum)
 VALUES(${project},${run.runId},${run.datasetId},${run.datasetVersion},${body},${digest(body)})
 ON CONFLICT(project,id) DO NOTHING RETURNING id`);
      if (!rows.length) throw Error("Duplicate run ID");
    },
    loadRun,
  };
}

function predictions(run: Run) {
  return {
    experimentId: run.experimentId,
    datasetId: run.datasetId,
    datasetVersion: run.datasetVersion,
    variantId: run.variantId,
    variantVersion: run.variantVersion,
    parameters: run.parameters,
    maxAttempts: run.maxAttempts,
    results: run.results.map((r) => ({
      item: r.item,
      status: r.status,
      attempts: r.attempts,
      output: r.status === "completed" ? r.output : undefined,
    })),
  };
}
