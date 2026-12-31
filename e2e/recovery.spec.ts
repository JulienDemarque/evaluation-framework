import { expect, test } from "@playwright/test";
import {
  ExperimentClient,
  importDataset,
  type ExperimentOptions,
} from "@eval/sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openStore } from "../apps/api/src/store.js";

test("RECOVER-01 recover repeated SDK executions without replaying completed or uncertain work", async () => {
  const dataset = importDataset(
    "support",
    '{"id":"delivery","input":"when","reference":3}\n{"id":"pickup","input":"where","reference":null}',
  );
  const calls: string[] = [],
    grades: string[] = [];
  const options: ExperimentOptions = {
    dataset,
    name: "support",
    taskVersion: "1",
    parameters: { k: 3 },
    repetitions: 2,
    task: ({ exampleId, repetition }) => {
      calls.push(exampleId + repetition);
      return exampleId === "delivery" ? 3 : null;
    },
    evaluators: [
      {
        id: "exact",
        version: "1",
        direction: "higher",
        min: 0,
        max: 1,
        evaluate: ({ exampleId, repetition, output, reference }) => {
          grades.push(exampleId + repetition);
          if (exampleId === "delivery" && repetition === 1)
            throw Error("missing judgment");
          return Number(output === reference);
        },
      },
    ],
  };
  const client = new ExperimentClient();
  const dir = await mkdtemp(join(tmpdir(), "sdk-recovery-"));
  const key = "support-invocation";
  try {
    const initial = await openStore(dir);
    let experimentId!: string;
    try {
      const journal = initial.checkpoint("demo", key);
      await expect(client.runExperiment(options, journal)).rejects.toThrow();
      expect(calls).toEqual([]);
      await initial.history.saveDataset("demo", dataset);
      // Commit the result but deny the caller its acknowledgement.
      await expect(
        client.runExperiment(options, {
          ...journal,
          begin: async (...args) => {
            const start = await journal.begin(...args);
            experimentId = start.id;
            return start;
          },
          finish: async (...args) => {
            await journal.finish(...args);
            throw Error("acknowledgement lost");
          },
        }),
      ).rejects.toThrow("acknowledgement lost");
      expect(experimentId).toBeTruthy();
      expect(calls).toEqual(["delivery1"]);
      expect(grades).toEqual(calls);
      expect(
        await initial.experiments.load("demo", experimentId),
      ).toBeUndefined();
    } finally {
      await initial.close();
    }
    const reopened = await openStore(dir);
    try {
      const journal = reopened.checkpoint("demo", key);
      const [saved] = await journal.inspect();
      expect(saved).toMatchObject({
        exampleId: "delivery",
        repetition: 1,
        completed: true,
      });
      const other = reopened.checkpoint("other", key);
      expect(await other.inspect()).toEqual([]);
      for (const change of [
        { taskVersion: "2" },
        { parameters: { k: 4 } },
        { repetitions: 1 },
        { evaluators: [{ ...options.evaluators[0], version: "2" }] },
      ]) {
        await expect(
          client.runExperiment({ ...options, ...change }, journal),
        ).rejects.toThrow();
      }
      expect(calls).toEqual(["delivery1"]);
      let late!: () => Promise<unknown>;
      // Simulate a delayed worker that has not yet committed its result.
      await expect(
        client.runExperiment(options, {
          ...journal,
          finish: async (...args) => {
            late = () => journal.finish(...args);
            throw Error("worker disconnected");
          },
        }),
      ).rejects.toThrow("worker disconnected");
      const pending = (await journal.inspect()).filter((row) => !row.completed);
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({
        exampleId: "delivery",
        repetition: 2,
      });
      const trace = pending[0].traceId;
      await expect(client.runExperiment(options, journal)).rejects.toThrow();
      expect(calls).toEqual(["delivery1", "delivery2"]);
      expect(grades).toEqual(calls);
      expect(
        await reopened.experiments.load("demo", experimentId),
      ).toBeUndefined();
      const operator = "alice",
        reason = "Provider confirmed failure";
      await expect(
        other.confirmFailure(trace, operator, reason),
      ).rejects.toThrow();
      await expect(
        journal.confirmFailure(saved.traceId, operator, reason),
      ).rejects.toThrow();
      await journal.confirmFailure(trace, operator, reason);
      await expect(late()).rejects.toThrow();
      const result = await client.runExperiment(options, journal);
      expect(result.manifest.id).toBe(experimentId);
      expect(result.executions).toMatchObject([
        {
          status: "completed",
          output: 3,
          traceId: saved.traceId,
          spanId: saved.spanId,
          scores: [{ score: null, status: "evaluator_failed" }],
        },
        {
          status: "failed",
          traceId: trace,
          scores: [{ score: null, status: "task_failed" }],
        },
        { status: "completed", output: null, scores: [{ score: 1 }] },
        { status: "completed", output: null, scores: [{ score: 1 }] },
      ]);
      expect(await reopened.experiments.save("demo", result)).toStrictEqual(
        result,
      );
      expect(await client.runExperiment(options, journal)).toStrictEqual(
        result,
      );
      expect(
        (await journal.inspect()).find((row) => row.traceId === trace),
      ).toMatchObject({ completed: true, operator, reason });
      expect(calls).toEqual(["delivery1", "delivery2", "pickup1", "pickup2"]);
      expect(grades).toEqual(calls);
      await reopened.history.saveDataset("other", dataset);
      const isolated = await client.runExperiment(options, {
        ...other,
        claim: async (...args) => {
          await other.claim(...args);
          // A second caller arrives after the claim but before task dispatch.
          if (calls.length === 4) {
            await expect(
              new ExperimentClient().runExperiment(options, other),
            ).rejects.toThrow("Unresolved execution");
            expect(calls).toHaveLength(4);
          }
        },
      });
      expect(isolated.manifest.id).not.toBe(experimentId);
      expect(calls).toHaveLength(8);
      expect(
        await reopened.experiments.load("other", experimentId),
      ).toBeUndefined();
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("RECOVER-01 reject malformed restored prefixes before work, then resume only remaining slots", async () => {
  const client = new ExperimentClient();
  const dataset = importDataset(
    "demo",
    '{"id":"a","input":1,"reference":1}\n{"id":"b","input":2,"reference":2}',
  );
  const calls: string[] = [];
  const options: ExperimentOptions = {
    name: "resume",
    dataset,
    repetitions: 2,
    taskVersion: "1",
    task: ({ exampleId, repetition, input }) => {
      calls.push("task " + exampleId + repetition);
      return input;
    },
    evaluators: [
      {
        id: "exact",
        version: "1",
        min: 0,
        max: 1,
        direction: "higher",
        evaluate: ({ reference, output }) => {
          calls.push("grade");
          return Number(reference === output);
        },
      },
    ],
  };
  const { manifest, executions } = await client.runExperiment(options);
  calls.length = 0;
  const [a, b, c] = executions;
  const sparse = executions.slice();
  delete sparse[1];
  const resume = (completed: typeof executions) =>
    client.runExperiment(options, {
      begin: async () => ({ id: manifest.id, completed }),
      claim: async () => {
        calls.push("claim");
      },
      finish: async () => {
        calls.push("finish");
      },
    });
  for (const invalid of [
    sparse,
    [...executions, a],
    [a, c, b],
    [
      { ...a, traceId: "a".repeat(32) },
      { ...b, traceId: "A".repeat(32) },
    ],
    [{ ...a, spanId: "A".repeat(16) }],
    [a, b, { ...c, traceId: a.traceId }],
  ]) {
    await expect(resume(invalid)).rejects.toThrow("checkpoint");
    expect(calls).toEqual([]);
  }
  const result = await resume([a, b, c]);
  expect(result.manifest.id).toBe(manifest.id);
  expect(result.executions.slice(0, 3)).toEqual([a, b, c]);
  expect(calls).toEqual(["claim", "task b2", "grade", "finish"]);
});
