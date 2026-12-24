import { sql } from "drizzle-orm";
import {
  compareExperiments,
  validateExperiment,
  type ExperimentResult,
} from "@eval/sdk";
import { canonical, type Json } from "@eval/contracts/json";
import { digest, history } from "./history.js";

type Row = { body: string; checksum: string };
type StoredAnalysis = {
  project: string;
  id: string;
  createdAt: string;
  report: ReturnType<typeof compareExperiments>;
};
function encode(value: unknown) {
  return canonical(value as Json);
}
function decode<T>(row: Row): T {
  if (digest(row.body) !== row.checksum)
    throw Error("Archive integrity check failed");
  return JSON.parse(row.body);
}
function identity(id: string) {
  if (!id.trim() || id.trim() !== id) throw Error("Invalid archive ID");
}

export type ExperimentRow = Row & { dataset: string; version: string };
export function decodeExperiment(
  project: string,
  id: string,
  row: ExperimentRow,
) {
  const value = decode<{ project: string; result: ExperimentResult }>(row);
  const m = value.result.manifest;
  if (
    value.project !== project ||
    m.id !== id ||
    m.datasetId !== row.dataset ||
    m.datasetVersion !== row.version
  )
    throw Error("Experiment identity mismatch");
  return value.result;
}

// Limit display text without splitting a surrogate pair or copying a huge label.
function displayLabel(value: string) {
  const prefix = Array.from(value.slice(0, 512)).slice(0, 256).join("");
  return prefix === value ? value : prefix + "… [truncated]";
}

export function summarize(
  project: string,
  result: ExperimentResult,
  checksum: string,
) {
  const { id, name, datasetId, datasetVersion, taskVersion, repetitions } =
    result.manifest;
  const summary = JSON.stringify({
    id,
    name: displayLabel(name),
    datasetId,
    datasetVersion,
    taskVersion: displayLabel(taskVersion),
    repetitions,
    examples: result.executions.length / repetitions,
  });
  return {
    summary,
    stamp: summaryDigest(
      project,
      id,
      datasetId,
      datasetVersion,
      checksum,
      summary,
    ),
  };
}

export function summaryDigest(
  project: string,
  id: string,
  dataset: string,
  version: string,
  checksum: string,
  summary: string,
) {
  return digest(
    JSON.stringify([project, id, dataset, version, checksum, summary]),
  );
}

// Only accept locally produced results from a trusted project-scoped caller.
// One immutable INSERT is the publication point. Never overwrite a winner.
export function experiments(
  db: Parameters<typeof history>[0],
  now: () => number,
) {
  const { loadDataset } = history(db);
  async function load(project: string, id: string) {
    const { rows } = await db.execute<
      Row & { dataset: string; version: string }
    >(
      sql`SELECT body,checksum,dataset,version FROM sdk_experiments WHERE project=${project} AND id=${id}`,
    );
    if (!rows.length) return undefined;
    const row = rows[0];
    return decodeExperiment(project, id, row);
  }
  async function datasetFor(project: string, result: ExperimentResult) {
    const { datasetId, datasetVersion } = result.manifest;
    const dataset = await loadDataset(project, datasetId, datasetVersion);
    if (!dataset) throw Error("Dataset unavailable");
    return dataset;
  }
  async function save(project: string, input: ExperimentResult) {
    const body = encode({ project, result: input });
    const result: ExperimentResult = JSON.parse(body).result;
    const { id, datasetId, datasetVersion } = result.manifest;
    identity(id);
    validateExperiment(await datasetFor(project, result), result);
    const checksum = digest(body);
    const { summary, stamp } = summarize(project, result, checksum);
    const { rows } =
      await db.execute(sql`INSERT INTO sdk_experiments(project,id,dataset,version,body,checksum,summary,summary_checksum)
 VALUES(${project},${id},${datasetId},${datasetVersion},${body},${checksum},${summary},${stamp}) ON CONFLICT(project,id) DO NOTHING RETURNING id`);
    if (!rows.length && encode(await load(project, id)) !== encode(result))
      throw Error("Experiment ID conflict");
    return result;
  }
  async function readAnalysis(project: string, id: string) {
    const { rows } = await db.execute<
      Row & { baseline: string; candidate: string }
    >(
      sql`SELECT body,checksum,baseline,candidate FROM paired_analyses WHERE project=${project} AND id=${id}`,
    );
    if (!rows.length) return undefined;
    const row = rows[0];
    const value = decode<StoredAnalysis>(row);
    if (
      value.project !== project ||
      value.id !== id ||
      value.report.baseline.manifest.id !== row.baseline ||
      value.report.candidate.manifest.id !== row.candidate
    )
      throw Error("Analysis identity mismatch");
    return { ...value, checksum: row.checksum };
  }
  async function analyze(
    project: string,
    id: string,
    baseline: string,
    candidate: string,
  ) {
    identity(id);
    const [a, b] = await Promise.all([
      load(project, baseline),
      load(project, candidate),
    ]);
    if (!a || !b) throw Error("Experiment unavailable");
    const existing = await readAnalysis(project, id);
    if (!existing) {
      const report = compareExperiments(await datasetFor(project, a), a, b);
      const body = encode({
        project,
        id,
        createdAt: new Date(now()).toISOString(),
        report,
      });
      await db.execute(sql`INSERT INTO paired_analyses(project,id,baseline,candidate,body,checksum)
 VALUES(${project},${id},${baseline},${candidate},${body},${digest(body)}) ON CONFLICT(project,id) DO NOTHING`);
    }
    const saved = existing ?? (await readAnalysis(project, id))!;
    if (
      saved.report.baseline.checksum !== digest(encode(a)) ||
      saved.report.candidate.checksum !== digest(encode(b))
    )
      throw Error("Analysis ID conflict");
    return saved;
  }
  return { save, load, analyze, readAnalysis };
}
