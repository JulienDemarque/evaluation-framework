import { judgeRun } from "./domain/judge.js";
import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { createStore } from "./store.js";
import { importDataset } from "./domain/dataset.js";
import { evaluate } from "./domain/experiment.js";

it("upgrades v1, scopes references to a project, and rejects inconsistent history", async () => {
  const client = new PGlite();
  await client.exec(`CREATE TABLE trace_migrations(version integer PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now());
 INSERT INTO trace_migrations(version) VALUES (1);
 CREATE TABLE spans(project text,trace text,id text,received timestamptz,data jsonb,PRIMARY KEY(project,trace,id));
 INSERT INTO spans VALUES ('demo','a','b',now(),'{"startTimeUnixNano":"1"}');`);
  const store = await createStore(
    drizzle(client),
    () => client.close(),
    Date.now,
  );
  const h = store.history;
  try {
    expect(await store.list("demo")).toEqual([{ traceId: "a", spanCount: 1 }]);
    const set = importDataset("set", '{"id":"one","input":1,"reference":1}');
    const run = await evaluate(
      {
        projectId: "demo",
        runId: "r",
        experimentId: "e",
        variantId: "v",
        variantVersion: "1",
        parameters: null,
      },
      set,
      async () => 1,
    );
    await expect(
      h.saveDataset("demo", { ...set, version: "bad" }),
    ).rejects.toThrow("version");
    await h.saveDataset("other", set);
    await expect(h.saveRun("demo", run)).rejects.toThrow();
    await expect(h.saveRun("other", run)).rejects.toThrow("project");
    await h.saveDataset("demo", set);
    await h.saveDataset("demo", set);
    expect(await h.loadDataset("demo", "set", set.version)).toEqual(set);
    expect(await h.loadDataset("demo", "else", set.version)).toBeUndefined();
    await expect(
      h.saveRun("demo", { ...run, datasetVersion: "bad" }),
    ).rejects.toThrow("items");
    const judged = await judgeRun(
      run,
      {
        runId: "judged",
        provider: "fixture",
        modelRevision: "one",
        rubric: { id: "eq", version: "1", text: "Equal?" },
      },
      async () => ({ judgment: { score: 1, rationale: "equal" } }),
    );
    await expect(
      h.saveRun("demo", { ...judged, sourceRunId: undefined }),
    ).rejects.toThrow("Missing source");
    await expect(h.saveRun("demo", judged)).rejects.toThrow(
      "Source predictions",
    );
    await h.saveRun("demo", run);
    await expect(
      h.saveRun("demo", { ...judged, variantVersion: "other" }),
    ).rejects.toThrow("Source predictions");
    await h.saveRun("demo", judged);
    await expect(
      h.saveRun("demo", { ...judged, sourceRunId: "judged" }),
    ).rejects.toThrow("Source predictions");
    const failed = await evaluate(
      { ...run, runId: "failure" },
      set,
      async () => {
        throw Error("unavailable");
      },
    );
    await h.saveRun("demo", failed);
    const skipped = await judgeRun(
      failed,
      {
        runId: "skipped",
        provider: "fixture",
        modelRevision: "one",
        rubric: { id: "eq", version: "1", text: "Equal?" },
      },
      async () => null,
    );
    await h.saveRun("demo", skipped);
    expect(await h.loadRun("demo", "skipped")).toStrictEqual(skipped);
    await expect(h.saveRun("demo", run)).rejects.toThrow("Duplicate");
    expect(await h.loadRun("other", "r")).toBeUndefined();
    const loaded = await h.loadRun("demo", "r");
    expect(loaded).toStrictEqual(run);
    expect(Object.isFrozen(loaded?.results[0].attempts)).toBe(true);
    await client.exec("UPDATE experiment_runs SET id='s' WHERE id='r'");
    await expect(h.loadRun("demo", "s")).rejects.toThrow("identity");
    await client.exec("UPDATE experiment_runs SET checksum='bad'");
    await expect(h.loadRun("demo", "s")).rejects.toThrow("integrity");
    await client.exec(
      `UPDATE dataset_versions SET body='{"id":"one","input":2,"reference":1}'`,
    );
    await expect(h.loadDataset("demo", "set", set.version)).rejects.toThrow(
      "integrity",
    );
  } finally {
    await store.close();
  }
}, 30000);
