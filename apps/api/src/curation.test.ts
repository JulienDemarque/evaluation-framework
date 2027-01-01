import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { ExperimentClient, importDataset } from "@eval/sdk";
import { it, expect } from "vitest";
import { createStore } from "./store.js";
import { digest } from "./history.js";
import type { CurationPlan } from "./curation.js";

it("binds adjudications, verifies the source and rolls back conflicting publication", async () => {
  const client = new PGlite();
  const store = await createStore(
    drizzle(client),
    () => client.close(),
    Date.now,
  );
  const project = "demo",
    judge = { project, actor: "judge" };
  try {
    const dataset = importDataset(
      "source",
      ["b", "a", "n"]
        .map((id) => JSON.stringify({ id, input: id, reference: "old" }))
        .join("\n"),
    );
    const run = await new ExperimentClient().runExperiment({
      name: "source",
      taskVersion: "v1",
      dataset,
      repetitions: 1,
      task: ({ exampleId }) => (exampleId === "n" ? null : "text"),
      evaluators: [
        {
          id: "p",
          version: "1",
          min: 0,
          max: 1,
          direction: "higher",
          evaluate: () => 0.5,
        },
      ],
    });
    await store.history.saveDataset(project, dataset);
    await store.experiments.save(project, run);
    const { taskIds, versions } = await store.escalate(
      { project, actor: "owner" },
      {
        invocation: "round",
        experimentId: run.manifest.id,
        datasetVersion: dataset.version,
        evaluatorId: "p",
        evaluatorVersion: "1",
        mode: "probability",
        policyVersion: "1",
        low: 0.4,
        high: 0.6,
        reviewers: ["alice", "bob"],
        adjudicator: "judge",
        disclosure: "input-output-v1",
      },
    );
    const [first, second, number] = taskIds;
    const plan: CurationPlan = {
      curationId: "one",
      invocation: "round",
      destinationDatasetId: "gold",
      mapping: "corrected-text-v1",
      taskIds: [second, first],
    };
    const publish = (changes: Partial<CurationPlan> = {}) =>
      store.curate(judge, { ...plan, ...changes });
    await expect(publish()).rejects.toThrow("final");
    await expect(publish({ taskIds: [number] })).rejects.toThrow("text");
    await expect(publish({ taskIds: ["foreign"] })).rejects.toThrow("outside");
    await expect(publish({ destinationDatasetId: "source" })).rejects.toThrow(
      "distinct",
    );
    await expect(
      store.curate({ ...judge, project: "other" }, plan),
    ).rejects.toThrow("unavailable");
    await expect(
      store.curate({ ...judge, actor: "alice" }, plan),
    ).rejects.toThrow("mismatch");
    for (const id of [first, second]) {
      for (const actor of ["alice", "bob"])
        await store.reviews.submit({ project, actor }, id, {
          kind: "review",
          versions,
          expectedRevision: 0,
          annotation: { correct: true },
        });
      await store.reviews.submit(judge, id, {
        kind: "resolution",
        versions,
        expectedRevisions: { alice: 1, bob: 1 },
        annotation:
          id === first
            ? { correct: true }
            : { correct: false, correction: "fixed" },
        rationale: "internal",
      });
    }
    await expect(publish({ taskIds: [first, first] })).rejects.toThrow(
      "one task",
    );
    const report = await publish();
    expect(
      report.dataset.items.map((item) => [item.id, item.reference]),
    ).toEqual([
      ["b", "text"],
      ["a", "fixed"],
    ]);
    expect(JSON.stringify(report.provenance)).not.toContain("internal");
    expect(await publish({ taskIds: [first, second] })).toEqual(report);
    await expect(publish({ destinationDatasetId: "rollback" })).rejects.toThrow(
      "conflict",
    );
    expect(
      await store.history.loadDataset(
        project,
        "rollback",
        report.dataset.version,
      ),
    ).toBeUndefined();
    const {
      rows: [task],
    } = await client.query<{ body: string }>(
      "SELECT body FROM review_tasks WHERE id=$1",
      [first],
    );
    const changed = JSON.parse(task.body);
    changed.task.input = "substitution";
    const body = JSON.stringify(changed);
    await client.query(
      "UPDATE review_tasks SET body=$1,checksum=$2 WHERE id=$3",
      [body, digest(body), first],
    );
    await expect(publish()).rejects.toThrow("mismatch");
    await client.exec("UPDATE review_escalations SET checksum='invalid'");
    await expect(publish()).rejects.toThrow("mismatch");
  } finally {
    await store.close();
  }
}, 30000);
