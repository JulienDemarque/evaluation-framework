import assert from "node:assert/strict";
import { Client } from "pg";
import { ExperimentClient, importDataset } from "@eval/sdk";
import { openPostgresStore } from "../apps/api/src/postgres.js";
import { digest } from "../apps/api/src/history.js";

const project = "support";
const judge = { project, actor: "judge" };

function span(traceId: string, name: string) {
  return {
    traceId,
    spanId: "1".repeat(16),
    service: "support",
    name,
    startTimeUnixNano: "100",
    endTimeUnixNano: "200",
    status: 1,
  };
}

// curate() can recreate missing records. Check persisted lineage before replay.
async function lineage(url: string) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ body: string; checksum: string }>(
      "SELECT body, checksum FROM eval_traces.gold_curations WHERE project=$1 AND id=$2",
      [project, "gold-round"],
    );
    assert.equal(rows.length, 1);
    assert.equal(digest(rows[0].body), rows[0].checksum);
    return JSON.parse(rows[0].body);
  } finally {
    await client.end();
  }
}

export async function seed(url: string) {
  const dataset = importDataset(
    "source",
    '{"id":"returns","input":"Return window?","reference":"unknown"}',
  );
  const run = await new ExperimentClient().runExperiment({
    name: "policy",
    taskVersion: "v1",
    dataset,
    repetitions: 2,
    task: ({ repetition }) => (repetition === 1 ? "14 days" : "30 days"),
    evaluators: [
      {
        id: "confidence",
        version: "1",
        min: 0,
        max: 1,
        direction: "higher",
        evaluate: () => 0.5,
      },
    ],
  });
  const trace = span(run.executions[0].traceId, "policy.lookup");
  const other = span(trace.traceId, "other.lookup");
  const source = await openPostgresStore(url);
  try {
    await source.save(project, [trace]);
    await source.save("other", [other]);
    await source.history.saveDataset(project, dataset);
    await source.experiments.save(project, run);
    const { taskIds, versions } = await source.escalate(
      { project, actor: "owner" },
      {
        invocation: "round",
        experimentId: run.manifest.id,
        datasetVersion: dataset.version,
        evaluatorId: "confidence",
        evaluatorVersion: "1",
        mode: "probability",
        policyVersion: "1",
        low: 0.4,
        high: 0.6,
        reviewers: ["alice", "bob"],
        adjudicator: judge.actor,
        disclosure: "input-output-v1",
      },
    );
    const [id] = taskIds;
    for (const actor of ["alice", "bob"])
      await source.reviews.submit({ project, actor }, id, {
        kind: "review",
        versions,
        expectedRevision: 0,
        annotation: { correct: true },
      });
    await source.reviews.submit(judge, id, {
      kind: "resolution",
      versions,
      expectedRevisions: { alice: 1, bob: 1 },
      annotation: { correct: false, correction: "30 days" },
      rationale: "Verified policy",
    });
    const history = await source.reviews.read(judge, id);
    assert.equal(history.events.length, 3);
    const plan = {
      curationId: "gold-round",
      invocation: "round",
      destinationDatasetId: "gold",
      mapping: "corrected-text-v1" as const,
      taskIds: [id],
    };
    const gold = await source.curate(judge, plan);

    return async function verify(restoredUrl: string): Promise<void> {
      const later = span("b".repeat(32), "after.backup");
      const fresh = span("c".repeat(32), "after.restore");
      const original = await openPostgresStore(url);
      try {
        await original.save(project, [later]);
        assert.deepEqual(await original.read(project, later.traceId), [later]);
        assert.deepEqual(await original.read(project, trace.traceId), [trace]);
        assert.deepEqual(await lineage(restoredUrl), gold.provenance);
        const restored = await openPostgresStore(restoredUrl);
        try {
          assert.deepEqual(await restored.read(project, later.traceId), []);
          assert.deepEqual(await restored.read(project, trace.traceId), [
            trace,
          ]);
          assert.deepEqual(await restored.read("other", trace.traceId), [
            other,
          ]);
          assert.deepEqual(
            await restored.experiments.load(project, run.manifest.id),
            run,
          );
          assert.deepEqual(await restored.dashboard(project, {}), {
            experiments: [
              {
                id: run.manifest.id,
                name: run.manifest.name,
                datasetId: dataset.datasetId,
                datasetVersion: dataset.version,
                taskVersion: run.manifest.taskVersion,
                repetitions: 2,
                examples: 1,
              },
            ],
          });
          assert.deepEqual(await restored.reviews.read(judge, id), history);
          assert.deepEqual(
            await restored.history.loadDataset(
              project,
              "gold",
              gold.dataset.version,
            ),
            gold.dataset,
          );
          assert.deepEqual(await restored.curate(judge, plan), gold);
          await restored.save(project, [fresh]);
          assert.deepEqual(await restored.read(project, fresh.traceId), [
            fresh,
          ]);
          assert.deepEqual(await original.read(project, fresh.traceId), []);
        } finally {
          await restored.close();
        }
      } finally {
        await original.close();
      }
    };
  } finally {
    await source.close();
  }
}
