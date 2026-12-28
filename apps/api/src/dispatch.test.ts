import { it, expect } from "vitest";
import { comparisonReviewUI, ExperimentClient, importDataset } from "@eval/sdk";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { buildApp } from "./app.js";
import { projectKeys } from "./routes.js";
import { createStore } from "./store.js";
import { configureDispatch, type Dispatch } from "./dispatch.js";
import { parseReviewKeys } from "./review-routes.js";

it("BRIDGE-01 resolves immutable project evidence, authorizes dispatch separately and verifies durable retries", async () => {
  const db = new PGlite();
  const store = await createStore(drizzle(db), () => db.close(), Date.now);
  const read = "a".repeat(32),
    foreign = "b".repeat(32),
    key = "d".repeat(32);
  const keys = projectKeys(
    JSON.stringify({ demo: { read, ingest: "e".repeat(32) }, other: foreign }),
  );
  const reviewerKeys = JSON.stringify(
    ["alice", "bob", "judge", "someone"].map((actor, i) => ({
      actor,
      project: i === 3 ? "other" : "demo",
      key: String(i).repeat(32),
    })),
  );
  const dispatch: Dispatch = {
    key,
    project: "demo",
    ui: comparisonReviewUI,
    assign: store.reviews.assignPair,
    reviewers: ["alice", "bob"],
    adjudicator: "judge",
  };
  const config = { keys, store, reviewerKeys, dashboard: store.dashboard };
  const app = buildApp({ ...config, dispatch });
  const disabled = buildApp({
    ...config,
    store: { ...store, close: async () => {} },
  });
  const post = (payload: object, token = read, server = app) =>
    server.inject({
      method: "POST",
      url: "/api/v1/experiments",
      headers: { authorization: "Bearer " + token },
      payload,
    });
  try {
    const ids = parseReviewKeys(reviewerKeys, keys);
    for (const changes of [
      { key: read },
      { key: "0".repeat(32) },
      { key: "short" },
      { adjudicator: "someone" },
      { adjudicator: "bob" },
    ])
      expect(() =>
        configureDispatch({ ...dispatch, ...changes }, keys, ids),
      ).toThrow("Invalid comparison");
    const dataset = importDataset(
      "cases",
      '{"id":"case","input":"Q","reference":"private"}',
    );
    await store.history.saveDataset("demo", dataset);
    async function save(name: string) {
      const result = await new ExperimentClient().runExperiment({
        dataset,
        name,
        taskVersion: "1",
        parameters: {},
        repetitions: 2,
        task: ({ repetition }) => {
          if (repetition === 2 && name === "B") throw Error("private");
          return name === "A" ? null : "B";
        },
        evaluators: [
          {
            id: "exact",
            version: "1",
            min: 0,
            max: 1,
            direction: "higher",
            evaluate: () => 1,
          },
        ],
      });
      await store.experiments.save("demo", result);
      return result.manifest.id;
    }
    const selection = {
      baseline: await save("A"),
      candidate: await save("B"),
      exampleId: "case",
    };
    const selected = {
      ...selection,
      baselineRepetition: 2,
      candidateRepetition: 1,
      dispatchKey: key,
    };
    const preview = await post(selection);
    expect(preview.json()).toEqual({
      input: "Q",
      baseline: [1, 2].map((repetition) => ({
        repetition,
        status: "completed",
        output: null,
      })),
      candidate: [
        { repetition: 1, status: "completed", output: "B" },
        { repetition: 2, status: "failed" },
      ],
    });
    expect((await post(selected, read, disabled)).statusCode).toBe(403);
    expect((await post(selected, foreign)).statusCode).toBe(403);
    expect((await post(selected, "e".repeat(32))).statusCode).toBe(401);
    expect(
      (await post({ ...selected, reviewers: ["someone"] })).statusCode,
    ).toBe(400);
    expect((await post(selected, key)).statusCode).toBe(401);
    expect((await post({ ...selected, dispatchKey: read })).statusCode).toBe(
      403,
    );
    expect((await post({ ...selected, exampleId: "other" })).statusCode).toBe(
      404,
    );
    expect(
      (await post({ ...selected, candidate: "elsewhere" })).statusCode,
    ).toBe(404);
    expect(
      (await post({ ...selected, baseline: selection.candidate })).statusCode,
    ).toBe(409);
    expect((await post({ ...selected, task: {} })).statusCode).toBe(400);
    expect(
      (await post({ ...selected, baselineRepetition: 0 })).statusCode,
    ).toBe(400);
    expect(
      (await post({ ...selected, baselineRepetition: 3 })).statusCode,
    ).toBe(422);
    expect(
      (await post({ ...selected, candidateRepetition: 2 })).statusCode,
    ).toBe(422);
    const alice = { project: "demo", actor: "alice" };
    expect(await store.reviews.list(alice)).toEqual([]);
    const [a, b] = await Promise.all([post(selected), post(selected)]);
    expect(a.statusCode).toBe(200);
    expect(b.json()).toEqual(a.json());
    expect(await store.reviews.list(alice)).toHaveLength(1);
    await expect(
      store.reviews.read({ project: "other", actor: "alice" }, a.json().taskId),
    ).rejects.toMatchObject({ status: 404 });
    const review = await store.reviews.read(alice, a.json().taskId);
    expect(Object.values(review.task)).toEqual(
      expect.arrayContaining([null, "B", "Q"]),
    );
    expect(review.definition.versions).toEqual(comparisonReviewUI.versions);
    expect(JSON.stringify(review)).not.toMatch(
      /baselineTrace|candidateTrace|flip|private|scores/,
    );
    const source = (
      await db.query<{ body: string }>(
        "SELECT pair_source AS body FROM review_tasks",
      )
    ).rows[0].body;
    expect(JSON.parse(source)).toMatchObject({
      ...selection,
      baselineRepetition: 2,
      candidateRepetition: 1,
    });
    expect(source.includes(key)).toBe(false);
    await db.exec("UPDATE review_tasks SET pair_source='{}'");
    expect((await post(selected)).statusCode).toBe(409);
    await db.query("UPDATE review_tasks SET creator='other',pair_source=$1", [
      source,
    ]);
    expect((await post(selected)).statusCode).toBe(409);
    const send = configureDispatch(dispatch, keys, ids)("demo", key)!;
    const pair = {
      baseline: "one",
      candidate: "two",
      exampleId: "case",
      baselineRepetition: 2,
      candidateRepetition: 1,
    };
    const exec = {
      status: "completed" as const,
      output: "A",
      exampleId: "case",
      repetition: 2,
      traceId: "1",
      spanId: "2",
      scores: [],
    };
    const both = new Set();
    for (let i = 0; i < 16; i++) {
      const result = await send(
        pair,
        "Q",
        [{ ...exec, traceId: String(i) }],
        [{ ...exec, repetition: 1, output: "B" }],
      );
      if (typeof result === "number") throw Error("Unexpected rejection");
      both.add((await store.reviews.read(alice, result.taskId)).task.left);
    }
    expect(both).toEqual(new Set(["A", "B"]));
    expect(
      await send(
        pair,
        "Q".repeat(1048576),
        [exec],
        [{ ...exec, repetition: 1 }],
      ),
    ).toBe(413);
  } finally {
    await app.close();
    await disabled.close();
  }
});
