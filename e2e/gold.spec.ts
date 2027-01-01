import { expect, test } from "@playwright/test";
import {
  ExperimentClient,
  compareExperiments,
  importDataset,
  type Dataset,
} from "@eval/sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../apps/api/src/store.js";

test("GOLD-01 curate final text decisions and compare new SDK predictions after restart", async () => {
  test.setTimeout(90000);
  const project = "demo",
    judge = { project, actor: "judge" };
  const original = importDataset(
    "policy",
    [
      { id: "returns", input: { question: "Window?" }, reference: "30 days" },
      { id: "delivery", input: { question: "Shipping?" }, reference: "5 days" },
    ]
      .map((row) => JSON.stringify(row))
      .join("\n"),
  );
  const client = new ExperimentClient();
  const archived = await client.runExperiment({
    dataset: original,
    name: "source",
    taskVersion: "1",
    repetitions: 3,
    task: ({ exampleId, repetition }) =>
      exampleId === "returns"
        ? ["14 days", "30 days", 30][repetition - 1]
        : ["9 days", "5 days", "4 days"][repetition - 1],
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
  const experimentId = archived.manifest.id;
  const dir = await mkdtemp(join(tmpdir(), "gold-story-"));
  try {
    const store = await openStore(dir);
    let saved: Awaited<ReturnType<typeof store.curate>>;
    let plan: Parameters<typeof store.curate>[1];
    try {
      await store.history.saveDataset(project, original);
      await store.experiments.save(project, archived);
      const { versions, taskIds } = await store.escalate(
        { project, actor: "owner" },
        {
          invocation: "batch",
          experimentId,
          datasetVersion: original.version,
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
      const [other, accepted, number, corrected, legacy, open] = taskIds;
      for (const id of taskIds) {
        for (const actor of ["alice", "bob"])
          await store.reviews.submit({ project, actor }, id, {
            kind: "review",
            versions,
            expectedRevision: 0,
            annotation: { correct: true },
          });
        if (id === open) continue;
        await store.reviews.submit({ project, actor: "alice" }, id, {
          kind: "review",
          versions,
          expectedRevision: 1,
          annotation: { correct: false, correction: "Reviewer draft" },
        });
        await store.reviews.submit(judge, id, {
          kind: "resolution",
          versions,
          expectedRevisions: { alice: 2, bob: 1 },
          annotation:
            id === corrected
              ? { correct: false, correction: "3 days" }
              : { correct: true },
          rationale: "Verified against policy",
        });
      }
      plan = {
        curationId: "selection",
        invocation: "batch",
        destinationDatasetId: "gold",
        mapping: "corrected-text-v1",
        taskIds: [corrected, accepted],
      };
      for (const invalid of [
        [],
        [accepted, other],
        [accepted, accepted],
        [accepted, open],
        [accepted, "foreign"],
        [number],
      ]) {
        await expect(
          store.curate(judge, { ...plan, taskIds: invalid }),
        ).rejects.toThrow();
      }
      for (const actor of [
        { project, actor: "alice" },
        { project: "foreign", actor: "judge" },
      ]) {
        await expect(store.curate(actor, plan)).rejects.toThrow();
      }
      await expect(
        store.curate(judge, { ...plan, mapping: "unapproved" as never }),
      ).rejects.toThrow();
      await expect(
        store.curate(judge, { ...plan, destinationDatasetId: "policy" }),
      ).rejects.toThrow();
      const expected = importDataset(
        "gold",
        original.items
          .map((item, i) =>
            JSON.stringify({
              ...item,
              reference: i === 0 ? "30 days" : "3 days",
            }),
          )
          .join("\n"),
      );
      expect(
        await store.history.loadDataset(project, "gold", expected.version),
      ).toBeUndefined();
      const [first, retry] = await Promise.all([
        store.curate(judge, plan),
        store.curate(judge, plan),
      ]);
      saved = first;
      expect(retry).toEqual(first);
      expect(first.dataset).toEqual(expected);
      expect(first.provenance).toMatchObject({
        project,
        curationId: "selection",
        invocation: "batch",
        adjudicator: "judge",
        mapping: plan.mapping,
        experimentId,
        datasetId: original.datasetId,
        datasetVersion: original.version,
        destinationDatasetId: "gold",
        items: [1, 3].map((i) => {
          const { traceId, exampleId, repetition } = archived.executions[i];
          return {
            taskId: taskIds[i],
            traceId,
            exampleId,
            repetition,
            revision: 1,
            reviewerRevisions: { alice: 2, bob: 1 },
            decisionDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
            source: i === 1 ? "output" : "correction",
          };
        }),
      });
      await expect(
        store.curate(judge, { ...plan, taskIds: [accepted] }),
      ).rejects.toThrow();
      const same = await store.curate(judge, {
        ...plan,
        curationId: "same",
        destinationDatasetId: "copy",
        taskIds: [accepted, legacy],
      });
      expect(same.dataset.version).toBe(original.version);
      const clone = await client.runExperiment({
        dataset: same.dataset,
        name: "copy",
        taskVersion: "1",
        repetitions: 3,
        task: () => null,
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
      expect(() => compareExperiments(original, archived, clone)).toThrow();
    } finally {
      await store.close();
    }
    const reopened = await openStore(dir);
    try {
      expect(await reopened.curate(judge, plan)).toEqual(saved);
      expect(await reopened.experiments.load(project, experimentId)).toEqual(
        archived,
      );
      expect(
        await reopened.history.loadDataset(
          project,
          original.datasetId,
          original.version,
        ),
      ).toEqual(original);
      const gold = (await reopened.history.loadDataset(
        project,
        "gold",
        saved.dataset.version,
      ))!;
      expect(gold).toEqual(saved.dataset);
      const run = (dataset: Dataset, version: string) =>
        client.runExperiment({
          dataset,
          name: "policy",
          taskVersion: version,
          repetitions: 2,
          task: ({ exampleId }) =>
            exampleId === "returns"
              ? "30 days"
              : version === "1"
                ? "5 days"
                : "3 days",
          evaluators: [
            {
              id: "exact",
              version: "1",
              min: 0,
              max: 1,
              direction: "higher",
              evaluate: ({ reference, output }) => Number(output === reference),
            },
          ],
        });
      const baseline = await run(gold, "1"),
        candidate = await run(gold, "2");
      const comparison = compareExperiments(gold, baseline, {
        ...candidate,
        executions: [...candidate.executions].reverse(),
      });
      expect(comparison.evaluations[0]).toMatchObject({
        id: "exact",
        paired: 2,
        difference: 0.5,
        examples: [
          { exampleId: "returns", baseline: 1, candidate: 1 },
          { exampleId: "delivery", baseline: 0, candidate: 1 },
        ],
      });
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
