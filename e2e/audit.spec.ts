import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { ExperimentClient, importDataset } from "@eval/sdk";
import { definition, task } from "@eval/contracts/example";
import { test, expect } from "@playwright/test";
import { createStore } from "../apps/api/src/store.js";
import { buildApp } from "../apps/api/src/app.js";

test("[AUDIT-01] reject changed decisions before review, alignment and first gold publication, then recover", async () => {
  const client = new PGlite();
  const store = await createStore(
    drizzle(client),
    () => client.close(),
    Date.now,
  );
  const project = "demo",
    judge = { project, actor: "judge" };
  const credentials = ["alice", "bob", "judge", "outsider"].map((actor) => ({
    project,
    actor,
    key: randomBytes(32).toString("hex"),
  }));
  const other = {
    project: "other",
    actor: "judge",
    key: randomBytes(32).toString("hex"),
  };
  const app = buildApp({
    store,
    keys: new Map(),
    reviewerKeys: JSON.stringify([...credentials, other]),
  });
  try {
    const dataset = importDataset(
      "source",
      '{"id":"return","input":"return policy?","reference":"old"}',
    );
    const run = await new ExperimentClient().runExperiment({
      name: "returns",
      taskVersion: "v1",
      dataset,
      repetitions: 1,
      task: () => "14 days",
      evaluators: [
        {
          id: "p",
          version: "1",
          min: 0,
          max: 1,
          direction: "higher",
          evaluate: () => 0.5,
        },
      ],
    });
    await store.history.saveDataset(project, dataset);
    await store.experiments.save(project, run);
    const source = {
      experimentId: run.manifest.id,
      evaluatorId: "p",
      evaluatorVersion: "1",
      mode: "probability" as const,
    };
    const { taskIds, versions } = await store.escalate(
      { project, actor: "owner" },
      {
        ...source,
        invocation: "round",
        datasetVersion: dataset.version,
        policyVersion: "1",
        low: 0.4,
        high: 0.6,
        reviewers: ["alice", "bob"],
        adjudicator: "judge",
        disclosure: "input-output-v1",
      },
    );
    expect(taskIds).toHaveLength(1);
    const [id] = taskIds;
    await store.reviews.assign(
      { project: other.project, actor: "owner" },
      {
        id,
        queue: "qa",
        target: "independent",
        definition,
        task,
        reviewers: ["alice", "bob"],
        adjudicator: "judge",
      },
    );
    const url = "/api/v1/reviews/" + id;
    const request = (actor: string, payload?: object) =>
      app.inject({
        method: payload ? "POST" : "GET",
        url,
        payload,
        headers: {
          authorization:
            "Bearer " + credentials.find((c) => c.actor === actor)!.key,
        },
      });
    const changeCorrection = async (actor: string) => {
      const {
        rows: [{ body }],
      } = await client.query<{ body: string }>(
        "SELECT body FROM review_events WHERE project=$1 AND task=$2 AND actor=$3",
        [project, id, actor],
      );
      const replace = (value: string) =>
        client.query(
          "UPDATE review_events SET body=$1 WHERE project=$2 AND task=$3 AND actor=$4",
          [value, project, id, actor],
        );
      const changed = JSON.parse(body);
      changed.annotation.correction = "90 days";
      await replace(JSON.stringify(changed));
      return () => replace(body);
    };
    const unavailable = async (actor: string, payload?: object) => {
      const response = await request(actor, payload);
      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        error: { code: "review_unavailable" },
      });
    };
    const annotation = { correct: false, correction: "30 days" };
    const vote = { kind: "review", versions, expectedRevision: 0, annotation };
    expect((await request("alice", vote)).statusCode).toBe(200);
    const restoreVote = await changeCorrection("alice");
    await unavailable("bob", vote);
    await restoreVote();
    expect((await request("bob", vote)).statusCode).toBe(200);
    const decision = {
      kind: "resolution",
      versions,
      expectedRevisions: { alice: 1, bob: 1 },
      annotation,
      rationale: "policy",
    };
    expect((await request("judge", decision)).statusCode).toBe(200);
    const restoreFinal = await changeCorrection("judge");
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    expect((await request("outsider")).statusCode).toBe(404);
    const isolated = await app.inject({
      method: "GET",
      url,
      headers: { authorization: "Bearer " + other.key },
    });
    expect(isolated.statusCode).toBe(200);
    expect(isolated.json()).toMatchObject({
      target: "independent",
      events: [],
    });
    await unavailable("judge");
    await unavailable("alice");
    await unavailable("judge", decision);
    const align = () =>
      store.alignment(judge, {
        ...source,
        threshold: 0.5,
        field: "correct",
        annotationVersion: versions.annotation,
        reviewers: ["alice", "bob"],
        taskIds,
      });
    const publish = () =>
      store.curate(judge, {
        curationId: "one",
        invocation: "round",
        destinationDatasetId: "gold",
        mapping: "corrected-text-v1",
        taskIds,
      });
    await expect(align()).rejects.toThrow(/integrity/);
    await expect(publish()).rejects.toThrow(/integrity/);
    expect(
      (
        await client.query(
          "SELECT 1 FROM dataset_versions WHERE dataset='gold' UNION ALL SELECT 1 FROM gold_curations",
        )
      ).rows,
    ).toEqual([]);
    await restoreFinal();
    const recovered = await request("judge");
    expect(recovered.statusCode).toBe(200);
    expect(recovered.json().events).toHaveLength(3);
    expect((await align()).rows[0].resolution).toBe(false);
    expect((await publish()).dataset.items[0].reference).toBe("30 days");
  } finally {
    await app.close();
  }
});

test("[AUDIT-01] embedded migration errors keep review text out of startup logs", async () => {
  const directory = test.info().outputPath("legacy");
  const client = new PGlite(directory);
  try {
    await client.exec(`
      CREATE TABLE trace_migrations(version integer PRIMARY KEY);
      INSERT INTO trace_migrations SELECT generate_series(1,8);
      CREATE TABLE review_events(actor text,revision integer,kind text,body text);
      INSERT INTO review_events VALUES('one',1,'review','{"actor":AUDIT_PRIVATE_SENTINEL}');`);
  } finally {
    await client.close();
  }
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "apps/api/src/server.ts"],
    {
      encoding: "utf8",
      timeout: 15000,
      env: {
        PATH: process.env.PATH,
        TRACE_KEYS: JSON.stringify({ demo: randomBytes(32).toString("hex") }),
        TRACE_DIR: directory,
        PORT: "0",
      },
    },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Trace database startup failed");
  expect(result.stdout + result.stderr).not.toContain("AUDIT_PRIVATE_SENTINEL");
});
