import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importDataset } from "../apps/api/src/domain/dataset.js";
import { openStore } from "../apps/api/src/store.js";

const experiment = {
  projectId: "demo",
  experimentId: "exp",
  runId: "run",
  variantId: "increment",
  variantVersion: "1",
  parameters: { offset: 1 },
};
const dataset = importDataset(
  "test",
  [1, 2, 3]
    .map((input) =>
      JSON.stringify({ id: String(input), input, reference: input + 1 }),
    )
    .join("\n"),
);
const { projectId: p, runId: id } = experiment;
const dir = () => mkdtemp(join(tmpdir(), "job-restart-"));

test("JOB-01 resume a partial run without replaying successful or failed items", async () => {
  const path = await dir();
  let store = await openStore(path);
  try {
    for (const projectId of [p, "other"]) {
      await store.history.saveDataset(projectId, dataset);
      await store.jobs.submit(
        projectId,
        { ...experiment, projectId },
        dataset,
        2,
      );
    }
    const changed = importDataset(
      "test",
      '{"id":"1","input":1,"reference":100}',
    );
    await store.history.saveDataset(p, changed);
    await expect(
      store.jobs.submit(p, experiment, changed, 2),
    ).rejects.toThrow();
    await expect(
      store.jobs.submit(p, experiment, dataset, 1),
    ).rejects.toThrow();
    for (const patch of [
      { projectId: "other" },
      { variantVersion: "2" },
      { variantId: "new" },
      { parameters: { offset: 2 } },
      { experimentId: "other" },
    ]) {
      await expect(
        store.jobs.submit(p, { ...experiment, ...patch }, dataset, 2),
      ).rejects.toThrow();
    }
    const seen: string[] = [];
    const predict = async ({ id }: { id: string }) => {
      seen.push(id);
      if (id === "2") throw Error("unavailable");
      return 2;
    };
    await store.jobs.step(p, id, predict);
    const partial = await store.jobs.step(p, id, predict);
    expect(partial.run.results).toMatchObject([
      {
        status: "completed",
        score: 1,
        attempts: [
          { startedAt: expect.any(String), finishedAt: expect.any(String) },
        ],
      },
      {
        status: "failed",
        score: null,
        attempts: [
          { number: 1, status: "failed" },
          { number: 2, status: "failed" },
        ],
      },
    ]);
    expect(await store.history.loadRun(p, id)).toBeUndefined();
    await store.close();
    store = await openStore(path);
    expect(await store.jobs.inspect(p, id)).toStrictEqual(partial);
    expect((await store.jobs.inspect("other", id))?.run.results).toEqual([]);
    const done = await store.jobs.step(p, id, predict);
    expect(done.state).toBe("complete");
    expect(done.run.results.slice(0, 2)).toStrictEqual(partial.run.results);
    expect(done.run.results[2]).toMatchObject({ item: { id: "3" }, score: 0 });
    expect(done.run.results).toHaveLength(3);
    expect(await store.jobs.submit(p, experiment, dataset, 2)).toStrictEqual(
      done,
    );
    expect(await store.jobs.step(p, id, predict)).toStrictEqual(done);
    expect(await store.history.loadRun(p, id)).toStrictEqual(done.run);
    expect(await store.history.loadRun("other", id)).toBeUndefined();
    expect(seen).toEqual(["1", "2", "2", "3"]);
  } finally {
    await store.close();
    await rm(path, { recursive: true, force: true });
  }
});

test("JOB-02 retain unresolved claims and operator decisions across restarts", async () => {
  const path = await dir();
  let store = await openStore(path);
  try {
    await store.history.saveDataset(p, dataset);
    await store.jobs.submit(p, experiment, dataset);
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pending = store.jobs.step(p, id, async () => {
      entered();
      return new Promise<never>(() => {});
    });
    await Promise.race([started, pending]);
    await store.close();
    store = await openStore(path);
    const job = await store.jobs.inspect(p, id);
    expect(job).toMatchObject({
      state: "uncertain",
      claim: expect.any(String),
    });
    expect(await store.jobs.inspect("other", id)).toBeUndefined();
    const seen: string[] = [];
    const predict = async ({ id }: { id: string }) => {
      seen.push(id);
      return 0;
    };
    await expect(store.jobs.step(p, id, predict)).rejects.toThrow();
    await expect(
      store.jobs.resolve("other", id, job!.claim!, "reviewer"),
    ).rejects.toThrow();
    await expect(
      store.jobs.resolve(p, id, "obsolete", "reviewer"),
    ).rejects.toThrow();
    const decision = await store.jobs.resolve(p, id, job!.claim!, "reviewer");
    expect(decision.run.results).toMatchObject([
      {
        status: "failed",
        score: null,
        attempts: [{ status: "uncertain", operator: "reviewer" }],
      },
    ]);
    await store.close();
    store = await openStore(path);
    expect(await store.jobs.inspect(p, id)).toStrictEqual(decision);
    expect(await store.jobs.inspect("other", id)).toBeUndefined();
    await store.jobs.step(p, id, predict);
    await store.jobs.step(p, id, predict);
    expect(seen).toEqual(["2", "3"]);
    expect((await store.history.loadRun(p, id))?.results[0]).toStrictEqual(
      decision.run.results[0],
    );
  } finally {
    await store.close();
    await rm(path, { recursive: true, force: true });
  }
});
