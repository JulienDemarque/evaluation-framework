import { it, expect, vi } from "vitest";
import { alignment } from "./alignment.js";
import { alignmentMetrics, type Observation } from "./domain/alignment.js";

const vote = (value: boolean) => ({ value, revision: 1 });
const row = (
  resolution: boolean | null,
  score: number | null,
): Observation => ({ resolution, score, first: null, second: null });
it("matches the binary Brier reference and reports separate denominators", () => {
  const rows = [
    row(false, 0.1),
    row(true, 0.9),
    row(true, 0.8),
    row(false, 0.3),
    row(null, 0),
    row(true, null),
  ];
  const report = alignmentMetrics(rows, "probability", 0.5);
  expect(report.judge.brier).toBeCloseTo(0.0375, 12);
  expect(report.judge).toMatchObject({
    tp: 2,
    tn: 2,
    fp: 0,
    fn: 0,
    precision: 1,
    recall: 1,
    paired: 4,
  });
  expect(report.agreement).toEqual({ paired: 0, observed: null, kappa: null });
  expect(report.judge.bins?.[3]).toMatchObject({
    lower: 0.3,
    upper: 0.4,
    mean: 0.3,
    frequency: 0,
    count: 1,
  });
});
it("keeps endpoints, threshold ties and empty bins distinct", () => {
  const { judge } = alignmentMetrics(
    [row(true, 0), row(false, 1), row(true, 0.5), row(false, 0.51)],
    "probability",
    0.5,
  );
  expect(judge).toMatchObject({
    tp: 1,
    tn: 0,
    fp: 2,
    fn: 1,
    precision: 1 / 3,
    recall: 0.5,
  });
  expect(judge.bins?.[5]).toMatchObject({
    frequency: 0.5,
    count: 2,
    mean: 0.505,
  });
  expect(judge.bins?.[9]).toMatchObject({ frequency: 0, count: 1, mean: 1 });
  expect(judge.bins?.[1]).toMatchObject({
    frequency: null,
    count: 0,
    mean: null,
  });
  expect(alignmentMetrics([row(false, 0)], "binary", 0.5).judge).toMatchObject({
    brier: null,
    bins: null,
    recall: null,
    precision: null,
  });
  expect(
    alignmentMetrics([row(null, 1)], "probability", 0.5).judge.brier,
  ).toBeNull();
  for (const invalid of [NaN, -1, 1.01, 0.5])
    expect(() => alignmentMetrics([row(true, invalid)], "binary", 0.5)).toThrow(
      "score",
    );
});
it("counts paired raters using both marginal distributions and handles degenerate labels", () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({
    ...row(null, null),
    first: vote(i < 25),
    second: vote(i < 20 || i >= 40),
  }));
  expect(alignmentMetrics(rows, "binary", 0.5).agreement).toEqual({
    paired: 50,
    observed: 0.7,
    kappa: 0.4,
  });
  expect(
    alignmentMetrics(rows.slice(0, 20), "binary", 0.5).agreement.kappa,
  ).toBeNull();
  expect(
    alignmentMetrics([{ ...row(true, 1), first: vote(true) }], "binary", 0.5)
      .agreement.paired,
  ).toBe(0);
});
it("requires compatible archived evidence and the assigned adjudicator", async () => {
  const load = vi.fn(),
    read = vi.fn();
  const assess = alignment({ load } as never, { read } as never);
  const selection = {
    experimentId: "e",
    taskIds: ["a"],
    reviewers: ["alice", "bob"] as [string, string],
    field: "ok",
    annotationVersion: "v",
    evaluatorId: "judge",
    evaluatorVersion: "2",
    mode: "probability" as const,
    threshold: 0.5,
  };
  const execute = () => assess({ project: "demo", actor: "judge" }, selection);
  await expect(execute()).rejects.toThrow("unavailable");
  const evaluator = {
    id: "judge",
    version: "2",
    direction: "higher",
    min: 0,
    max: 1,
  };
  const result = {
    manifest: { evaluators: [evaluator] },
    executions: [
      {
        exampleId: "x",
        traceId: "span",
        scores: [{ id: "other" }, { id: "judge", status: "scored", score: 0 }],
      },
    ],
  };
  for (const bad of [
    { id: "x" },
    { version: "1" },
    { direction: "lower" },
    { min: -1 },
    { max: 5 },
  ]) {
    load.mockResolvedValueOnce({
      ...result,
      manifest: { evaluators: [{ ...evaluator, ...bad }] },
    });
    await expect(execute()).rejects.toThrow("judge");
  }
  load.mockResolvedValue(result);
  const field = { name: "ok", required: true, type: "boolean" };
  const task = {
    target: "sdk/e/span",
    reviewers: ["bob", "alice"],
    role: "adjudicator",
    definition: { versions: { annotation: "v" }, annotation: [field] },
    events: [],
  };
  for (const bad of [
    { role: "reviewer" },
    { reviewers: ["alice"] },
    { target: "other" },
    { reviewers: ["alice", "other"] },
    { reviewers: ["other", "bob"] },
  ]) {
    read.mockResolvedValueOnce({ ...task, ...bad });
    await expect(execute()).rejects.toThrow("review");
  }
  read.mockResolvedValue(task);
  await expect(
    assess(
      { project: "demo", actor: "judge" },
      { ...selection, reviewers: ["alice", "alice"] },
    ),
  ).rejects.toThrow("review");
  await expect(
    assess(
      { project: "demo", actor: "judge" },
      { ...selection, annotationVersion: "stale" },
    ),
  ).rejects.toThrow("annotation");
  for (const bad of [
    { name: "missing" },
    { required: false },
    { type: "rating" },
  ]) {
    read.mockResolvedValueOnce({
      ...task,
      definition: { ...task.definition, annotation: [{ ...field, ...bad }] },
    });
    await expect(execute()).rejects.toThrow("annotation");
  }
  expect((await execute()).rows[0]).toMatchObject({
    first: null,
    second: null,
    resolution: null,
  });
  read.mockResolvedValue({
    ...task,
    events: [
      { actor: "alice", revision: 1, annotation: { ok: false } },
      { actor: "bob", revision: 1, annotation: { ok: false } },
      { actor: "alice", revision: 2, annotation: { ok: true } },
      { actor: "judge", kind: "resolution", annotation: { ok: false } },
    ],
  });
  expect((await execute()).rows[0]).toMatchObject({
    first: { value: true, revision: 2 },
    second: { value: false, revision: 1 },
    resolution: false,
  });
});
