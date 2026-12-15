import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { sql } from "drizzle-orm";
import { digest, history } from "./history.js";
import {
  evaluate,
  initializeRun,
  type Experiment,
  type Run,
  type Attempt,
} from "./domain/experiment.js";
import type { Dataset } from "./domain/dataset.js";

type Pending = {
  claim: string;
  startedAt: string;
  attempts: readonly Attempt[];
};
type Snapshot = {
  run: Run;
  state: "ready" | "complete" | "uncertain";
  claim: string | null;
};
type RecordRow = {
  body: string;
  checksum: string;
  job: string;
  dataset: string;
  version: string;
};

// Completed jobs use the same checksum as ordinary history records.
function checkpoint(body: string, job: string) {
  return digest(job === "complete" ? body : JSON.stringify([job, body]));
}

export function jobs(db: Parameters<typeof history>[0]) {
  const { loadDataset } = history(db);
  async function read(project: string, id: string) {
    const { rows } =
      await db.execute<RecordRow>(sql`SELECT body,checksum,job,dataset,version FROM experiment_runs
   WHERE project=${project} AND id=${id} AND job IS NOT NULL`);
    if (!rows.length) return undefined;
    const { body, checksum, job, dataset, version } = rows[0];
    const run: Run = JSON.parse(body, (_, value) => Object.freeze(value));
    if (
      checkpoint(body, job) !== checksum ||
      run.projectId !== project ||
      run.runId !== id ||
      run.datasetId !== dataset ||
      run.datasetVersion !== version
    )
      throw Error("Job integrity check failed");
    const pending: Pending | null =
      job === "ready" || job === "complete" ? null : JSON.parse(job);
    const snapshot: Snapshot = {
      run,
      state: pending ? "uncertain" : (job as "ready" | "complete"),
      claim: pending?.claim ?? null,
    };
    return { snapshot, job, checksum, pending };
  }
  async function inspect(project: string, id: string) {
    return (await read(project, id))?.snapshot;
  }
  async function advance(
    project: string,
    id: string,
    action:
      | { predict: Parameters<typeof evaluate>[2] }
      | { claim: string; operator: string },
  ): Promise<Snapshot> {
    const current = await read(project, id);
    if (!current) throw Error("Unknown job");
    const { snapshot, pending, checksum } = current;
    const { run } = snapshot;
    if ("predict" in action) {
      if (pending) throw Error("Uncertain prediction requires resolution");
      if (snapshot.state === "complete") return snapshot;
    } else if (
      !pending ||
      pending.claim !== action.claim ||
      !action.operator.trim()
    )
      throw Error("Invalid recovery decision");
    const dataset = await loadDataset(
      project,
      run.datasetId,
      run.datasetVersion,
    );
    // The composite foreign key keeps this immutable dataset present.
    const item = dataset!.items[run.results.length];
    let expected = current.job;
    let previous = checksum;
    async function transition(job: string, body: string) {
      const next = checkpoint(body, job);
      const { rows } =
        await db.execute(sql`UPDATE experiment_runs SET job=${job},body=${body},checksum=${next}
     WHERE project=${project} AND id=${id} AND checksum=${previous} AND job=${expected} RETURNING id`);
      if (!rows.length) throw Error("Stale job claim");
      previous = next;
      expected = job;
    }
    let result: Run["results"][number];
    if ("predict" in action) {
      const partial = await evaluate(
        run,
        { ...dataset!, items: [item] },
        action.predict,
        {
          maxAttempts: run.maxAttempts,
          // Persist every claim before calling user code, including retries.
          beforeAttempt: (startedAt, attempts) =>
            transition(
              JSON.stringify({ claim: randomUUID(), startedAt, attempts }),
              JSON.stringify(run),
            ),
        },
      );
      result = partial.results[0];
    } else {
      const { attempts, startedAt } = pending!;
      const last: Attempt = {
        number: attempts.length + 1,
        status: "uncertain",
        startedAt,
        finishedAt: new Date().toISOString(),
        operator: action.operator.trim(),
      };
      result = {
        item,
        status: "failed",
        score: null,
        attempts: [...attempts, last],
      };
    }
    const results = [...run.results, result];
    await transition(
      results.length === dataset!.items.length ? "complete" : "ready",
      JSON.stringify({ ...run, results }),
    );
    return (await inspect(project, id))!;
  }
  return {
    inspect,
    async submit(
      project: string,
      experiment: Experiment,
      dataset: Dataset,
      maxAttempts = 1,
    ) {
      const run = initializeRun(experiment, dataset, maxAttempts);
      if (project !== run.projectId) throw Error("Job project mismatch");
      const body = JSON.stringify(run);
      await db.execute(sql`INSERT INTO experiment_runs(project,id,dataset,version,body,checksum,job)
   VALUES(${project},${run.runId},${run.datasetId},${run.datasetVersion},${body},${checkpoint(body, "ready")},'ready' )
   ON CONFLICT DO NOTHING`);
      const existing = await inspect(project, run.runId);
      if (
        !existing ||
        !isDeepStrictEqual({ ...existing.run, results: [] }, run)
      )
        throw Error("Conflicting job");
      return existing;
    },
    step: (
      project: string,
      id: string,
      predict: Parameters<typeof evaluate>[2],
    ) => advance(project, id, { predict }),
    resolve: (project: string, id: string, claim: string, operator: string) =>
      advance(project, id, { claim, operator }),
  };
}
