import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { ExperimentClient, importDataset, type Dataset } from "@eval/sdk";
import { buildApp } from "./app.js";
import { projectKeys } from "./routes.js";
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
    expect((await post({})).statusCode).toBe(413);
    await db.exec(
      "INSERT INTO sdk_experiments SELECT project, 'x'||i, dataset,version,'{}',checksum FROM (SELECT * FROM sdk_experiments LIMIT 1) a CROSS JOIN generate_series(1,101) i",
    );
    expect((await post({})).statusCode).toBe(413);
  } finally {
    await app.close();
  }
}, 30000);
