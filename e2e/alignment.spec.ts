import type { Answers } from "@eval/contracts/review";
import { expect, test } from "@playwright/test";
import { compileDefinition } from "@eval/contracts/compile";
import { definition, task } from "@eval/contracts/example";
import { ExperimentClient, importDataset } from "@eval/sdk";
import { openStore } from "../apps/api/src/store.js";

test("ALIGN-01 compare independent reviewer revisions and archived judge probabilities against final decisions", async () => {
  const store = await openStore("memory://");
  try {
    const project = "demo";
    const owner = { project, actor: "owner" };
    const judge = { project, actor: "judge" };
    const dataset = importDataset(
      "policy",
      [0, 1, 2, 3]
        .map((i) =>
          JSON.stringify({ id: "item" + i, input: i, reference: null }),
        )
        .join("\n"),
    );
    const scores = [0, 0.5, 1, 0.25, null, 0.9, 0.8, 0.2];
    const result = await new ExperimentClient().runExperiment({
      name: "policy",
      taskVersion: "1",
      dataset,
      repetitions: 2,
      task: () => task.answer,
      evaluators: [
        {
          id: "support",
          version: "2",
          direction: "higher",
          min: 0,
          max: 1,
          evaluate: ({ input, repetition }) => {
            const value = scores[Number(input) * 2 + repetition - 1];
            if (value === null) throw Error("Unavailable");
            return value;
          },
        },
      ],
    });
    await store.history.saveDataset(project, dataset);
    await store.experiments.save(project, result);
    const experimentId = result.manifest.id;
    const { versions } = compileDefinition(definition);
    const taskIds = scores.slice(0, 7).map((_, i) => "case" + i);
    const plan = {
      experimentId,
      evaluatorId: "support",
      evaluatorVersion: "2",
      field: "supported",
      annotationVersion: versions.annotation,
      reviewers: ["alice", "bob"] as [string, string],
      taskIds: [...taskIds].reverse(),
      mode: "probability" as const,
      threshold: 0.5,
    };
    const target = (i: number) =>
      "sdk/" + experimentId + "/" + result.executions[i].traceId;
    const assign = (id: string, binding: string) =>
      store.reviews.assign(owner, {
        id,
        target: binding,
        definition,
        task,
        reviewers: plan.reviewers,
        adjudicator: judge.actor,
        queue: "quality",
      });
    const annotation = (value: boolean): Answers =>
      value
        ? { supported: true, reason: "Complete", quality: 5 }
        : {
            supported: false,
            reason: "Contradiction",
            quality: 1,
            correction: "30 days",
          };
    const review = (
      id: string,
      actor: string,
      value: boolean,
      expectedRevision = 0,
    ) =>
      store.reviews.submit({ project, actor }, id, {
        kind: "review",
        expectedRevision,
        versions,
        annotation: annotation(value),
      });
    for (const [i, id] of taskIds.entries()) {
      await assign(id, target(i));
      if (i === 6) continue;
      if (i === 0) await review(id, "alice", true);
      const alice = [false, true, false, true, true, true][i];
      await review(id, "alice", alice, i === 0 ? 1 : 0);
      if (i === 5) continue;
      await review(id, "bob", i >= 3);
      await store.reviews.submit(judge, id, {
        kind: "resolution",
        versions,
        annotation: annotation(alice),
        expectedRevisions: { alice: i === 0 ? 2 : 1, bob: 1 },
        rationale: "Synthetic policy decision",
      });
    }
    const report = await store.alignment(judge, plan);
    expect(report.total).toBe(8);
    expect(report.selected).toBe(7);
    // Five pairs. Observed agreement 4/5, independent chance 12/25.
    expect(report.agreement.paired).toBe(5);
    expect(report.agreement.observed).toBeCloseTo(0.8, 12);
    expect(report.agreement.kappa).toBeCloseTo(8 / 13, 12);
    expect(report.judge).toMatchObject({
      paired: 4,
      tp: 1,
      fp: 1,
      tn: 1,
      fn: 1,
      precision: 0.5,
      recall: 0.5,
    });
    expect(report.judge.brier).toBeCloseTo((0 + 0.25 + 1 + 0.5625) / 4, 12);
    expect(report.judge.bins).toHaveLength(10);
    for (const [bin, mean, frequency] of [
      [0, 0, 0],
      [2, 0.25, 1],
      [5, 0.5, 1],
      [9, 1, 0],
    ])
      expect(report.judge.bins?.[bin]).toMatchObject({
        count: 1,
        mean,
        frequency,
      });
    expect(report.caveats.join(" ")).toMatch(/selected tasks/i);
    expect(report.caveats.join(" ")).toMatch(/dependent/i);
    expect(report.plan).toEqual(plan);
    expect(report.datasetVersion).toBe(dataset.version);
    expect(report.taskVersion).toBe("1");
    const row = (i: number) => report.rows.find((x) => x.taskId === taskIds[i]);
    expect(row(0)).toMatchObject({
      exampleId: "item0",
      repetition: 1,
      traceId: result.executions[0].traceId,
      first: { value: false, revision: 2 },
      second: { value: false, revision: 1 },
      resolution: false,
      score: 0,
    });
    expect(row(4)).toMatchObject({
      score: null,
      scoreStatus: "evaluator_failed",
      resolution: true,
    });
    expect(row(5)).toMatchObject({
      first: { value: true },
      second: null,
      resolution: null,
    });
    expect(row(6)).toMatchObject({
      first: null,
      second: null,
      resolution: null,
    });
    const negative = await store.alignment(judge, {
      ...plan,
      taskIds: ["case0"],
      mode: "binary",
    });
    expect(negative.agreement).toMatchObject({
      paired: 1,
      observed: 1,
      kappa: null,
    });
    expect(negative.judge).toMatchObject({
      paired: 1,
      tn: 1,
      precision: null,
      recall: null,
      brier: null,
      bins: null,
    });
    const unresolved = await store.alignment(judge, {
      ...plan,
      taskIds: ["case5", "case6"],
    });
    expect(unresolved.judge).toMatchObject({ paired: 0, brier: null });
    expect(unresolved.agreement).toMatchObject({
      paired: 0,
      observed: null,
      kappa: null,
    });
    await assign("duplicate", target(0));
    await assign("foreign", target(1).replace(experimentId, "wrong"));
    await assign("invalid", "sdk/" + experimentId + "/" + "a".repeat(32));
    for (const invalid of [
      { field: "quality" },
      { annotationVersion: "0".repeat(64) },
      { evaluatorVersion: "1" },
      { reviewers: ["alice", "carol"] as [string, string] },
      { taskIds: ["case0", "duplicate"] },
      { taskIds: ["foreign"] },
      { taskIds: ["invalid"] },
    ])
      await expect(
        store.alignment(judge, { ...plan, ...invalid }),
      ).rejects.toThrow();
    for (const identity of [
      { project, actor: "alice" },
      { project, actor: "outsider" },
      { project: "other", actor: "judge" },
    ])
      await expect(store.alignment(identity, plan)).rejects.toThrow();
  } finally {
    await store.close();
  }
});
