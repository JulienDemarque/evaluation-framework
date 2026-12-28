import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { ExperimentClient, importDataset, type Dataset } from "@eval/sdk";
import { buildApp } from "./app.js";
import { projectKeys } from "./routes.js";
import { digest } from "./history.js";
import { createStore } from "./store.js";

it("DASH-01 projects only requested project evidence and enforces pilot limits", async () => {
  const db = new PGlite();
  const store = await createStore(drizzle(db), () => db.close(), Date.now);
  const key = "a".repeat(32);
  const app = buildApp({
    keys: projectKeys(JSON.stringify({ demo: key })),
    store,
    dashboard: store.dashboard,
  });
  const post = (payload: object) =>
    app.inject({
      method: "POST",
      url: "/api/v1/experiments",
      headers: { authorization: "Bearer " + key },
      payload,
    });
  const data = (name: string, n: number) =>
    importDataset(
      name,
      Array.from({ length: n }, (_, i) =>
        JSON.stringify({ id: String(i), input: i, reference: null }),
      ).join("\n"),
    );
  const save = async (dataset: Dataset, repetitions = 1, version = "1") => {
    await store.history.saveDataset("demo", dataset);
    const result = await new ExperimentClient().runExperiment({
      name: "trial",
      parameters: { token: "private" },
      dataset,
      repetitions,
      taskVersion: "1",
      task: ({ input }) => {
        if (input) throw Error("private");
        return null;
      },
      evaluators: [
        {
          id: "exact",
          version,
          min: 0,
          max: 1,
          direction: "higher",
          evaluate: () => 0,
        },
      ],
    });
    await store.experiments.save("demo", result);
    return result.manifest.id;
  };
  try {
    expect((await post({ project: "other" })).statusCode).toBe(400);
    expect((await post({ id: "x".repeat(5000) })).statusCode).toBe(413);
    expect((await post({ id: "missing" })).statusCode).toBe(404);
    const dataset = data("d", 2);
    const baseline = await save(dataset),
      candidate = await save(dataset);
    const list = await post({});
    expect(list.json().experiments).toHaveLength(2);
    expect(list.body).not.toMatch(/private|parameters|executions/);
    const detail = await post({ id: baseline });
    expect(detail.body).not.toContain("private");
    expect(detail.json().executions[0].output).toBeNull();
    expect(detail.json().executions[1]).not.toHaveProperty("output");
    const result = await post({ baseline, candidate });
    expect(result.json().evaluations[0]).toMatchObject({
      paired: 1,
      baseline: 0,
      candidate: 0,
      interval: null,
    });
    expect(result.body).not.toMatch(/private|parameters|executions|exampleId/);
    expect(
      (await post({ baseline, candidate: await save(dataset, 1, "2") })).json()
        .evaluations,
    ).toEqual([{ id: "exact", status: "incompatible" }]);
    const expanded = await post({ baseline, candidate, includeExamples: true });
    expect(expanded.json()).toMatchObject({
      exampleIds: ["0", "1"],
      evaluations: [
        {
          rows: [
            { baseline: 0, candidate: 0 },
            {
              baseline: null,
              candidate: null,
              baselineMissing: { repetition: 1, status: "task_failed" },
              candidateMissing: { repetition: 1, status: "task_failed" },
            },
          ],
        },
      ],
    });
    expect(expanded.body).not.toMatch(
      /private|parameters|executions|input|output|reference|traceId/,
    );
    expect(
      (await post({ baseline, candidate, includeExamples: "true" })).statusCode,
    ).toBe(400);
    for (const id of [
      baseline,
      await save(data("other", 2)),
      await save(data("d", 3)),
      await save(dataset, 2),
    ])
      expect((await post({ baseline, candidate: id })).statusCode).toBe(409);
    const large = data("many", 1025);
    expect(
      (
        await post({
          baseline: await save(large),
          candidate: await save(large),
        })
      ).statusCode,
    ).toBe(413);
    await db.exec("UPDATE dataset_versions SET body=repeat('x',4194305)");
    expect((await post({ id: baseline })).statusCode).toBe(413);
    await db.exec("UPDATE sdk_experiments SET body='private'");
    expect((await post({})).json()).toEqual({ error: { code: "internal" } });
    await db.query(
      "UPDATE sdk_experiments SET body=repeat('x',8388609) WHERE id=$1",
      [baseline],
    );
    expect((await post({ id: baseline })).statusCode).toBe(413);
    await db.exec("UPDATE sdk_experiments SET summary=repeat('x',65537)");
    expect((await post({})).statusCode).toBe(413);
  } finally {
    await app.close();
  }
}, 30000);

it("DASH-02 backfills legacy metadata atomically, verifies page boundaries and rejects altered projections", async () => {
  const client = new PGlite();
  const open = () => createStore(drizzle(client), async () => {}, Date.now);
  try {
    await client.exec(`
      CREATE TABLE trace_migrations(version integer PRIMARY KEY);
      INSERT INTO trace_migrations SELECT generate_series(1,9);
      CREATE TABLE spans(received timestamptz);
      CREATE TABLE review_tasks(project text,id text,body text);
      CREATE TABLE dataset_versions(project text,dataset text,version text,body text,PRIMARY KEY(project,dataset,version));
      CREATE TABLE sdk_experiments(project text,id text,dataset text,version text,
        body text,checksum text,PRIMARY KEY(project,id));`);
    const dataset = importDataset(
      "support",
      '{"id":"a","input":"input","reference":"private"}',
    );
    const run = await new ExperimentClient().runExperiment({
      dataset,
      name: "trial\0x\ud800",
      taskVersion: "🌐".repeat(260),
      repetitions: 2,
      task: () => "private".repeat(14000),
      evaluators: [
        {
          id: "e",
          version: "1",
          direction: "higher",
          min: 0,
          max: 1,
          evaluate: () => 1,
        },
      ],
    });
    const legacy = (id: string) =>
      JSON.stringify({
        project: "p",
        result: { ...run, manifest: { ...run.manifest, id } },
      });
    const ids = Array.from({ length: 50 }, (_, i) =>
      String(i).padStart(2, "0"),
    );
    // Even a page-sized subset can span megabytes of stored predictions.
    expect(Buffer.byteLength(legacy("00")) * ids.length).toBeGreaterThan(
      8388608,
    );
    for (const id of ids) {
      const body = legacy(id);
      await client.query(
        "INSERT INTO sdk_experiments VALUES ('p',$1,'support',$2,$3,$4)",
        [id, dataset.version, body, id === "49" ? "corrupt" : digest(body)],
      );
    }
    await expect(open()).rejects.toThrow("integrity");
    expect(
      (await client.query("SELECT max(version) AS v FROM trace_migrations"))
        .rows,
    ).toEqual([{ v: 9 }]);
    expect(
      (
        await client.query(
          "SELECT column_name FROM information_schema.columns WHERE table_name='sdk_experiments' AND column_name='summary'",
        )
      ).rows,
    ).toEqual([]);
    await client.query("UPDATE sdk_experiments SET checksum=$1 WHERE id='49'", [
      digest(legacy("49")),
    ]);
    const store = await open();
    try {
      await store.history.saveDataset("p", dataset);
      const pages = store.dashboard;
      const expected = ids.map((id) => ({
        id,
        datasetId: "support",
        datasetVersion: dataset.version,
        name: run.manifest.name,
        taskVersion: "🌐".repeat(256) + "… [truncated]",
        examples: 1,
        repetitions: 2,
      }));
      expect(await pages("p", {})).toEqual({
        experiments: expected.slice(0, 25),
        next: "24",
      });
      expect(await pages("p", { after: "24" })).toEqual({
        experiments: expected.slice(25),
      });
      expect(await pages("p", { after: "49" })).toEqual({ experiments: [] });
      expect(await pages("q", { after: "24" })).toEqual({ experiments: [] });
      expect(
        (await client.query("SELECT body FROM sdk_experiments WHERE id='49'"))
          .rows,
      ).toEqual([{ body: legacy("49") }]);
      await client.exec(
        "UPDATE sdk_experiments SET summary='{}' WHERE id='25'",
      );
      expect(await pages("p", {})).toMatchObject({ next: "24" });
      await expect(pages("p", { after: "24" })).rejects.toThrow("integrity");
      await client.exec("UPDATE sdk_experiments SET body='{}' WHERE id='00'");
      await expect(pages("p", {})).rejects.toThrow("integrity");
      await expect(pages("p", { id: "00" })).rejects.toThrow("integrity");
    } finally {
      await store.close();
    }
  } finally {
    await client.close();
  }
}, 30000);
