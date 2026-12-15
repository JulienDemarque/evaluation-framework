import { it, expect } from "vitest";
import { buildApp } from "./app.js";
import { openStore } from "./store.js";
import { projectKeys } from "./routes.js";
import { importDataset } from "./domain/dataset.js";
import { evaluate } from "./domain/experiment.js";
import { judgeRun } from "./domain/judge.js";

it("scopes completed summaries and compares only compatible project runs", async () => {
  const store = await openStore();
  const key = "a".repeat(32),
    other = "b".repeat(32);
  const app = buildApp({
    store,
    keys: projectKeys(JSON.stringify({ p: key, q: other })),
  });
  const headers = {
    authorization: "Bearer " + key,
    "content-type": "application/json",
  };
  const url = "/api/v1/compare";
  const compare = (baseline: string, candidate: string) =>
    app.inject({
      method: "POST",
      url,
      headers,
      payload: { baseline, candidate },
    });
  const list = "/api/v1/runs";
  try {
    const dataset = importDataset(
      "demo",
      '{"id":"a","input":0,"reference":null}\n{"id":"b","input":1,"reference":1}',
    );
    const exp = {
      experimentId: "e",
      variantId: "model",
      variantVersion: "1",
      parameters: { private: true },
    };
    for (const projectId of ["p", "q"]) {
      await store.history.saveDataset(projectId, dataset);
      for (const runId of ["a", projectId === "p" ? "b" : "private"]) {
        const run = await evaluate(
          { ...exp, projectId, runId },
          dataset,
          async ({ id }) => {
            if (projectId === "q") return "other project";
            if (runId === "b") return id === "a" ? 7 : 1;
            if (id === "b") throw Error("unavailable");
            return null;
          },
        );
        await store.history.saveRun(projectId, run);
        const judged = await judgeRun(
          run,
          {
            runId: "j" + runId,
            provider: "fixture",
            modelRevision: "1",
            rubric: { id: "r", text: "private", version: "1" },
          },
          async () => ({ judgment: { score: 0, rationale: "private" } }),
        );
        await store.history.saveRun(projectId, judged);
      }
    }
    await store.jobs.submit(
      "p",
      { ...exp, projectId: "p", runId: "pending" },
      dataset,
    );
    expect((await app.inject({ url: list })).statusCode).toBe(401);
    expect((await app.inject({ url, method: "POST" })).statusCode).toBe(401);
    const response = await app.inject({ url: list, headers });
    expect(response.headers["cache-control"]).toBe("no-store");
    const { runs } = response.json();
    expect(runs.map((r: { runId: string }) => r.runId)).toEqual([
      "a",
      "b",
      "ja",
      "jb",
    ]);
    expect(runs[0]).toEqual({
      experimentId: "e",
      runId: "a",
      variantId: "model",
      variantVersion: "1",
      datasetId: "demo",
      datasetVersion: dataset.version,
      evaluator: { id: "exact-json", version: "1" },
    });
    expect(response.body).not.toContain("private");
    for (const payload of [
      "{",
      { baseline: "", candidate: "b" },
      { baseline: "a", candidate: "b", project: "q" },
    ]) {
      expect(
        (await app.inject({ url, method: "POST", headers, payload }))
          .statusCode,
      ).toBe(400);
    }
    for (const [type, payload, status] of [
      ["application/xml", "<runs/>", 415],
      ["application/json", "x".repeat(1048577), 413],
    ] as const) {
      const rejected = await app.inject({
        url,
        method: "POST",
        headers: { ...headers, "content-type": type },
        payload,
      });
      expect(rejected.statusCode).toBe(status);
      expect(rejected.json()).toEqual({ error: { code: "invalid_request" } });
    }
    expect((await compare("private", "b")).statusCode).toBe(404);
    expect((await compare("a", "pending")).statusCode).toBe(404);
    expect((await compare("a", "a")).statusCode).toBe(409);
    expect((await compare("a", "jb")).statusCode).toBe(409);
    // Simulate an alternate loader returning candidate rows in reverse order.
    const load = store.history.loadRun;
    store.history.loadRun = async (project, id) => {
      const run = await load(project, id);
      return run && id === "b"
        ? { ...run, results: [...run.results].reverse() }
        : run;
    };
    expect((await compare("a", "b")).json()).toEqual({
      pairs: [
        {
          item: dataset.items[0],
          baseline: { status: "completed", score: 1, output: null },
          candidate: { status: "completed", score: 0, output: 7 },
        },
        {
          item: dataset.items[1],
          baseline: { status: "failed", score: null },
          candidate: { status: "completed", score: 1, output: 1 },
        },
      ],
    });
    const judged = await compare("ja", "jb");
    expect(judged.json().pairs[1].baseline).toEqual({
      status: "failed",
      score: null,
      judgment: { status: "skipped" },
    });
    expect(judged.body).not.toContain("private");
  } finally {
    await app.close();
  }
}, 30000);
