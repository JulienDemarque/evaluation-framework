import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importDataset } from "../apps/api/src/domain/dataset.js";
import { evaluate } from "../apps/api/src/domain/experiment.js";
import { openStore } from "../apps/api/src/store.js";

const rows =
  '{"id":"z","input":[1,2],"reference":3}\n{"id":"a","input":[0,1],"reference":1}';
const original = importDataset("sum", rows);
const project = "pilot";
const start = Date.UTC(2026, 0, 1);

async function withStore(
  dir: string,
  time: number,
  action: (store: Awaited<ReturnType<typeof openStore>>) => Promise<void>,
) {
  const store = await openStore(dir, () => time);
  try {
    await action(store);
  } finally {
    await store.close();
  }
}

test("DATA-02 reopen both snapshot versions without leaking across projects", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dataset-story-"));
  const revised = importDataset(
    "sum",
    rows.replace('"reference":3', '"reference":4'),
  );
  try {
    await withStore(dir, start, async ({ history }) => {
      for (const snapshot of [original, revised, original])
        await history.saveDataset(project, snapshot);
    });
    await withStore(dir, start, async ({ history }) => {
      for (const snapshot of [original, revised]) {
        expect(
          await history.loadDataset(project, "sum", snapshot.version),
        ).toStrictEqual(snapshot);
      }
      expect(
        await history.loadDataset("other", "sum", original.version),
      ).toBeUndefined();
      expect(
        await history.loadDataset(project, "other", original.version),
      ).toBeUndefined();
      expect(
        await history.loadDataset(project, "sum", "0".repeat(64)),
      ).toBeUndefined();
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("RUN-02 preserve audited predictions through retries, conflicts and trace expiry", async () => {
  const dir = await mkdtemp(join(tmpdir(), "run-story-"));
  const config = {
    projectId: project,
    experimentId: "arithmetic",
    runId: "run-1",
    variantId: "sum",
    variantVersion: "1",
    parameters: { seed: 13 },
  };
  let tick = start;
  const run = await evaluate(
    config,
    original,
    async ({ id }) => {
      if (id === "a") throw Error("Synthetic failure");
      return 3;
    },
    { maxAttempts: 2, now: () => new Date(tick++) },
  );
  const duplicate = await evaluate(
    { ...config, variantVersion: "2" },
    original,
    async () => 0,
  );
  const traceId = "a".repeat(32);
  try {
    await withStore(dir, start, async (store) => {
      await store.history.saveDataset(project, original);
      await store.history.saveRun(project, run);
      await expect(store.history.saveRun(project, duplicate)).rejects.toThrow();
      await store.save(project, [
        {
          traceId,
          spanId: "b".repeat(16),
          name: "sum",
          service: "test",
          status: 1,
          startTimeUnixNano: "1",
          endTimeUnixNano: "2",
        },
      ]);
      expect(await store.read(project, traceId)).toHaveLength(1);
    });
    await withStore(dir, start + 7 * 86400000, async (store) => {
      expect(await store.read(project, traceId)).toEqual([]);
      expect(await store.history.loadRun("other", run.runId)).toBeUndefined();
      expect(await store.history.loadRun(project, run.runId)).toStrictEqual(
        run,
      );
      expect(
        await store.history.loadDataset(
          project,
          run.datasetId,
          run.datasetVersion,
        ),
      ).toStrictEqual(original);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
