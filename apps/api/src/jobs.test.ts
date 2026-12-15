import { it, expect, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { createStore } from "./store.js";
import { importDataset } from "./domain/dataset.js";
import { evaluate } from "./domain/experiment.js";

const exp = {
  projectId: "p",
  runId: "r",
  experimentId: "e",
  variantId: "v",
  variantVersion: "1",
  parameters: { k: 1 },
};
const data = importDataset(
  "d",
  '{"id":"a","input":0,"reference":1}\n{"id":"b","input":1,"reference":2}',
);
it("reserves a run ID, checks checkpoint integrity and only exposes completed results", async () => {
  const client = new PGlite();
  const { jobs, history, close } = await createStore(
    drizzle(client),
    () => client.close(),
    Date.now,
  );
  try {
    const predict = vi.fn(async () => 1);
    await expect(jobs.submit("p", exp, data)).rejects.toThrow();
    await history.saveDataset("p", data);
    await expect(jobs.submit("other", exp, data)).rejects.toThrow();
    await jobs.submit("p", exp, data);
    await expect(jobs.submit("p", exp, data, 2)).rejects.toThrow("Conflicting");
    await expect(
      history.saveRun("p", await evaluate(exp, data, predict)),
    ).rejects.toThrow("Duplicate");
    expect(await jobs.inspect("other", "r")).toBeUndefined();
    await expect(jobs.step("other", "r", predict)).rejects.toThrow("Unknown");
    await expect(jobs.resolve("p", "r", "bogus", "op")).rejects.toThrow(
      "Invalid",
    );
    const partial = await jobs.step("p", "r", predict);
    expect(partial.state).toBe("ready");
    expect(await history.loadRun("p", "r")).toBeUndefined();
    const done = await jobs.step("p", "r", predict);
    expect(done.state).toBe("complete");
    expect(await jobs.step("p", "r", predict)).toEqual(done);
    expect(predict).toHaveBeenCalledTimes(4);
    expect(await history.loadRun("p", "r")).toStrictEqual(done.run);
    await client.exec("UPDATE experiment_runs SET job='ready'");
    await expect(jobs.inspect("p", "r")).rejects.toThrow("integrity");
  } finally {
    await close();
  }
});

it("fences late retries and preserves attempts before an operator decision", async () => {
  const client = new PGlite();
  const { jobs, history, close } = await createStore(
    drizzle(client),
    () => client.close(),
    Date.now,
  );
  try {
    await history.saveDataset("p", data);
    await jobs.submit("p", exp, data, 3);
    let count = 0;
    let first = "";
    const predict = async () => {
      const active = (await jobs.inspect("p", "r"))!;
      if (++count === 1) first = active.claim!;
      else {
        await expect(jobs.step("p", "r", predict)).rejects.toThrow("Uncertain");
        await expect(jobs.resolve("p", "r", first, "op")).rejects.toThrow(
          "Invalid",
        );
        await expect(
          jobs.resolve("p", "r", active.claim!, " "),
        ).rejects.toThrow("Invalid");
        await jobs.resolve("p", "r", active.claim!, "reviewer");
      }
      throw Error("transient");
    };
    await expect(jobs.step("p", "r", predict)).rejects.toThrow("Stale");
    expect(count).toBe(2);
    const result = await jobs.step("p", "r", async () => 2);
    expect(result.run.results[0].attempts).toMatchObject([
      { number: 1, status: "failed" },
      { number: 2, status: "uncertain", operator: "reviewer" },
    ]);
  } finally {
    await close();
  }
});

it("upgrades a version 2 completed run without adopting it as a job", async () => {
  const client = new PGlite();
  await client.exec(`CREATE TABLE trace_migrations(version integer PRIMARY KEY);
 INSERT INTO trace_migrations VALUES(1),(2);
 CREATE TABLE spans(received timestamptz);
 CREATE TABLE dataset_versions(project text,dataset text,version text,body text,PRIMARY KEY(project,dataset,version));
 CREATE TABLE experiment_runs(project text,id text,dataset text,version text,body text,checksum text,PRIMARY KEY(project,id))`);
  const run = await evaluate(exp, data, async () => 1);
  const { history } = await import("./history.js");
  const legacy = history(drizzle(client));
  await legacy.saveDataset("p", data);
  await legacy.saveRun("p", run);
  const store = await createStore(
    drizzle(client),
    () => client.close(),
    Date.now,
  );
  try {
    expect(await store.history.loadRun("p", "r")).toStrictEqual(run);
    expect(await store.jobs.inspect("p", "r")).toBeUndefined();
    await expect(store.jobs.submit("p", exp, data)).rejects.toThrow(
      "Conflicting",
    );
  } finally {
    await store.close();
  }
});
