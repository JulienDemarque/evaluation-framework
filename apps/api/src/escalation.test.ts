import { expect, it } from "vitest";
import { ExperimentClient, importDataset } from "@eval/sdk";
import { openStore } from "./store.js";
import type { EscalationPlan } from "./escalation.js";

it("binds a probability policy to immutable evidence and accounts for each outcome", async () => {
  const owner = { project: "demo", actor: "owner" };
  const dataset = importDataset(
    "support",
    '{"id":"x","input":{"question":"why?"},"reference":"private reference"}',
  );
  const result = await new ExperimentClient().runExperiment({
    name: "pilot",
    dataset,
    taskVersion: "task",
    parameters: { secret: "private" },
    repetitions: 8,
    task: ({ repetition }) => {
      if (repetition === 7) throw Error();
      return "answer";
    },
    evaluators: [
      {
        id: "prob",
        version: "v1",
        min: 0,
        max: 1,
        direction: "higher",
        evaluate: ({ repetition }) => {
          if (repetition === 8) throw Error();
          return [0, 0.4, 0.5, 0.6, 1, 2][repetition - 1];
        },
      },
      ...[
        { min: -1, max: 1, direction: "higher" as const },
        { min: 0, max: 2, direction: "higher" as const },
        { min: 0, max: 1, direction: "lower" as const },
      ].map((def, i) => ({
        ...def,
        id: "wrong" + i,
        version: "v1",
        evaluate: () => 0,
      })),
    ],
  });
  const plan: EscalationPlan = {
    invocation: "first",
    experimentId: result.manifest.id,
    datasetVersion: dataset.version,
    evaluatorId: "prob",
    evaluatorVersion: "v1",
    mode: "probability",
    policyVersion: "v1",
    low: 0.4,
    high: 0.6,
    reviewers: ["alice", "bob"],
    adjudicator: "judge",
    disclosure: "input-output-v1",
  };
  const store = await openStore("memory://");
  const alice = { project: owner.project, actor: "alice" };
  try {
    await store.history.saveDataset(owner.project, dataset);
    await store.experiments.save(owner.project, result);
    await expect(
      store.escalate({ ...owner, project: "other" }, plan),
    ).rejects.toThrow("unavailable");
    for (const change of [
      { datasetVersion: "wrong" },
      { evaluatorId: "other" },
      { evaluatorVersion: "v2" },
      { evaluatorId: "wrong0" },
      { evaluatorId: "wrong1" },
      { evaluatorId: "wrong2" },
      { mode: "binary" },
      { low: 0.8 },
      { high: 1.1 },
      { low: -1 },
      { reviewers: ["bob", "bob"] },
      { adjudicator: "alice" },
      { reviewers: ["alice", "constructor"] },
      { policyVersion: "" },
      { disclosure: "all" },
      { reference: "forged" },
    ])
      await expect(
        store.escalate(owner, { ...plan, ...change } as EscalationPlan),
      ).rejects.toThrow();
    expect(await store.reviews.list(alice)).toEqual([]);
    const report = await store.escalate(owner, plan);
    expect(report).toMatchObject({
      plan,
      owner,
      total: 8,
      selected: 3,
      outside: 2,
      missing: { invalid_score: 1, task_failed: 1, evaluator_failed: 1 },
    });
    expect(report.caveat).toContain("dependent");
    const tasks = await Promise.all(
      report.taskIds.map((id) => store.reviews.read(alice, id)),
    );
    expect(tasks.map((t) => t.task.repetition)).toEqual([2, 3, 4]);
    expect(tasks[0].task).toEqual({
      input: { question: "why?" },
      exampleId: "x",
      output: "answer",
      repetition: 2,
    });
    expect(tasks[0].definition.versions).toEqual(report.versions);
    expect(JSON.stringify(tasks)).not.toMatch(
      /private|probability|evaluatorVersion|policyVersion/,
    );
    await expect(
      store.escalate({ ...owner, actor: "second" }, plan),
    ).rejects.toThrow("conflict");
    await expect(
      store.escalate(owner, { ...plan, policyVersion: "v2" }),
    ).rejects.toThrow("conflict");
    expect(await store.escalate(owner, plan)).toEqual(report);
    const none = { ...plan, invocation: "empty", low: 0.7, high: 0.7 };
    expect(await store.escalate(owner, none)).toMatchObject({
      taskIds: [],
      selected: 0,
      outside: 5,
    });
    await expect(store.escalate(owner, { ...none, low: 0 })).rejects.toThrow(
      "conflict",
    );
    expect(await store.reviews.list(alice)).toHaveLength(3);
  } finally {
    await store.close();
  }
}, 30000);
