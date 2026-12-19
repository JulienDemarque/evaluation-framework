import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { it, expect, vi } from "vitest";
import {
  ExperimentClient,
  importDataset,
  type ExperimentOptions,
} from "@eval/sdk";
import { createStore } from "./store.js";

it("only dispatches unclaimed work and fences stale operators and writers", async () => {
  const db = new PGlite();
  const store = await createStore(drizzle(db), () => db.close(), Date.now);
  try {
    const dataset = importDataset(
      "support",
      '{"id":"one","input":0,"reference":1}',
    );
    const task = vi.fn(() => 1);
    const client = new ExperimentClient();
    const plan: ExperimentOptions = {
      name: "test",
      dataset,
      repetitions: 2,
      taskVersion: "v1",
      task,
      evaluators: [
        {
          id: "score",
          version: "1",
          min: 0,
          max: 1,
          direction: "higher",
          evaluate: () => 1,
        },
      ],
    };
    const ids = ["a\u0000b", "a\ud800b", "a�b", "🚀", "a".repeat(5000)];
    const unusual = importDataset(
      "edge",
      ids
        .map((id) => JSON.stringify({ id, input: 0, reference: null }))
        .join("\n"),
    );
    await store.history.saveDataset("demo", unusual);
    const journal = store.checkpoint("demo", "edge");
    const execute = () =>
      client.runExperiment(
        { ...plan, dataset: unusual, task: () => null, repetitions: 1 },
        journal,
      );
    const initial = await execute();
    expect(await execute()).toEqual(initial);
    expect((await journal.inspect()).map((r) => r.exampleId)).toEqual(ids);
    expect(() => store.checkpoint("demo", "a\ud800b")).toThrow();
    expect(() => store.checkpoint("demo", "a\u0000b")).toThrow();
    const cp = store.checkpoint("demo", "run");
    const run = () => client.runExperiment(plan, cp);
    await expect(run()).rejects.toThrow("Dataset");
    await expect(cp.confirmFailure("a", "ops", "never ran")).rejects.toThrow(
      "registration",
    );
    await store.history.saveDataset("demo", dataset);
    let late!: () => Promise<void>;
    await expect(
      client.runExperiment(plan, {
        ...cp,
        async finish(id, execution) {
          late = () => cp.finish(id, execution);
          throw Error("disconnect");
        },
      }),
    ).rejects.toThrow("disconnect");
    const [first] = await cp.inspect();
    expect(first.completed).toBe(false);
    await expect(run()).rejects.toThrow("Unresolved");
    await expect(
      client.runExperiment({ ...plan, repetitions: 3 }, cp),
    ).rejects.toThrow("Conflicting");
    await expect(
      cp.confirmFailure("unknown", "ops", "checked"),
    ).rejects.toThrow("Unknown");
    await expect(cp.confirmFailure(first.traceId, "ops", " ")).rejects.toThrow(
      "Missing",
    );
    await cp.confirmFailure(first.traceId, "ops", "confirmed failed");
    await expect(late()).rejects.toThrow("Stale");
    const saved = await run();
    await expect(cp.claim(saved.manifest.id, first)).rejects.toThrow("claimed");
    expect(saved.executions[0].status).toBe("failed");
    expect(await run()).toEqual(saved);
    expect(task).toHaveBeenCalledTimes(2);
    expect((await cp.inspect())[0]).toMatchObject({
      completed: true,
      operator: "ops",
      reason: "confirmed failed",
    });
    await db.exec("UPDATE sdk_slots SET reason='changed'");
    await expect(cp.inspect()).rejects.toThrow("Corrupt");
    await expect(run()).rejects.toThrow("Corrupt");
    await db.exec("UPDATE sdk_invocations SET plan='{}'");
    await expect(run()).rejects.toThrow("registration");
    expect(task).toHaveBeenCalledTimes(2);
  } finally {
    await store.close();
  }
});
