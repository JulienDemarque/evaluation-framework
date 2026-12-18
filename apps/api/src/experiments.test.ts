import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { ExperimentClient, importDataset } from "@eval/sdk";
import { it, expect } from "vitest";
import { createStore } from "./store.js";
import { digest } from "./history.js";
const dataset = importDataset(
  "d",
  '{"id":"one","input":0,"reference":1}\n{"id":"two","input":1,"reference":2}',
);
const run = () =>
  new ExperimentClient().runExperiment({
    dataset,
    name: "demo",
    taskVersion: "1",
    repetitions: 1,
    task: ({ input }) => input,
    evaluators: [
      {
        id: "m",
        version: "1",
        min: 0,
        max: 1,
        direction: "higher",
        evaluate: () => 1,
      },
    ],
  });
it("archives exact evidence and rejects conflicts, corrupt bytes and substituted identities", async () => {
  const db = new PGlite();
  const store = await createStore(drizzle(db), () => db.close(), Date.now);
  const { save, load, analyze, readAnalysis } = store.experiments;
  try {
    const a = await run(),
      b = await run();
    const x = a.manifest.id,
      y = b.manifest.id;
    expect(await load("p", x)).toBeUndefined();
    await expect(save("p", a)).rejects.toThrow("Dataset");
    await store.history.saveDataset("p", dataset);
    const first = a.executions[0];
    for (const bad of [
      { spanId: "0".repeat(16) },
      { traceId: "invalid" },
      { traceId: a.executions[1].traceId },
      { status: "unknown" },
      { output: undefined },
    ]) {
      const input = structuredClone(a);
      Object.assign(input.executions[0], bad);
      await expect(save("p", input)).rejects.toThrow();
    }
    const missing = structuredClone(a);
    Reflect.deleteProperty(missing.executions[0], "output");
    await expect(save("p", missing)).rejects.toThrow("prediction");
    expect(await save("p", a)).toEqual(a);
    expect(await save("p", a)).toEqual(a);
    await expect(
      save("p", {
        ...a,
        executions: [
          { ...first, status: "completed", output: 2 },
          a.executions[1],
        ],
      }),
    ).rejects.toThrow("conflict");
    await expect(analyze("p", " ", x, y)).rejects.toThrow("Invalid");
    await expect(analyze("p", "t", x, y)).rejects.toThrow("unavailable");
    await expect(analyze("p", "t", y, x)).rejects.toThrow("unavailable");
    await save("p", b);
    const original = await analyze("p", "t", x, y);
    expect(await analyze("p", "t", x, y)).toEqual(original);
    await expect(analyze("p", "t", y, x)).rejects.toThrow("conflict");
    await expect(analyze("p", "t", x, x)).rejects.toThrow("conflict");
    expect(await readAnalysis("q", "t")).toBeUndefined();
    for (const table of ["paired_analyses", "sdk_experiments"]) {
      const id = table === "paired_analyses" ? "t" : x;
      const read = () =>
        table === "paired_analyses" ? readAnalysis("p", id) : load("p", id);
      const row = (
        await db.query<{ body: string }>(
          "SELECT body FROM " + table + " WHERE id=$1",
          [id],
        )
      ).rows[0];
      await db.query("UPDATE " + table + " SET body='{}' WHERE id=$1", [id]);
      await expect(read()).rejects.toThrow("integrity");
      const wrong = JSON.parse(row.body);
      wrong.project = "elsewhere";
      const body = JSON.stringify(wrong);
      await db.query(
        "UPDATE " + table + " SET body=$2,checksum=$3 WHERE id=$1",
        [id, body, digest(body)],
      );
      await expect(read()).rejects.toThrow("identity");
    }
  } finally {
    await store.close();
  }
});
