import { ExperimentClient } from "@eval/sdk";
import { definition, task } from "@eval/contracts/example";
import { compileDefinition } from "@eval/contracts/compile";
import { importDataset } from "./domain/dataset.js";
import { evaluate } from "./domain/experiment.js";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { openPostgresStore } from "./postgres.js";
import type { Span } from "./store.js";

// Supply a fresh, disposable database. Startup applies migrations and purges expired rows.
const url = process.env.EVAL_DISPOSABLE_POSTGRES_URL;

it.skipIf(!url)(
  "starts two PostgreSQL stores concurrently and preserves scoped spans across restarts",
  async () => {
    const project = randomUUID();
    const other = randomUUID();
    const traceId = "a".repeat(32);
    const first: Span = {
      traceId,
      spanId: "b".repeat(16),
      service: "synthetic",
      name: "first",
      startTimeUnixNano: "1700000000000000001",
      endTimeUnixNano: "1700000000000000002",
      status: 1,
    };
    const second = { ...first, name: "second" };
    const isolated = { ...first, name: "other project" };
    let time = Date.now();
    const expiresAt = time + 7 * 86400000;
    const open = () => openPostgresStore(url!, () => time);
    const startup = await Promise.allSettled([open(), open()]);
    let winner: Span;
    try {
      const [left, right] = startup.map((result) => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
      });
      await Promise.all([
        left.save(project, [first]),
        right.save(project, [second]),
      ]);
      const snapshot = importDataset(
        "test",
        '{"id":"a","input":1,"reference":1}',
      );
      const run = await evaluate(
        {
          projectId: project,
          experimentId: "e",
          runId: "shared",
          variantId: "test",
          variantVersion: "1",
          parameters: null,
        },
        snapshot,
        async () => 1,
      );
      await Promise.all(
        [left, right].map((store) =>
          store.history.saveDataset(project, snapshot),
        ),
      );
      const sdk = new ExperimentClient();
      const produce = (name: string) =>
        sdk.runExperiment({
          name,
          dataset: snapshot,
          taskVersion: "1",
          task: () => 1,
          repetitions: 2,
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
      const a = await produce("a"),
        b = await produce("b");
      const x = a.manifest.id,
        y = b.manifest.id;
      const stores = [left, right];
      let dispatches = 0;
      const journals = stores.map((store) => store.checkpoint(project, "race"));
      const invoke = (journal: (typeof journals)[number]) =>
        sdk.runExperiment(
          {
            name: "concurrent",
            dataset: snapshot,
            taskVersion: "1",
            repetitions: 1,
            task: () => ++dispatches,
            evaluators: [
              {
                id: "metric",
                version: "v1",
                direction: "higher",
                min: 0,
                max: 1,
                evaluate: () => 1,
              },
            ],
          },
          journal,
        );
      const runs = await Promise.allSettled(journals.map(invoke));
      expect(runs.some((r) => r.status === "fulfilled")).toBe(true);
      const resumed = await invoke(journals[0]);
      for (const result of runs) {
        if (result.status === "fulfilled")
          expect(result.value).toEqual(resumed);
        else
          expect(result.reason.message).toMatch(/already claimed|Unresolved/);
      }
      expect(dispatches).toBe(1);
      const copies = await Promise.all(
        stores.map((s) => s.experiments.save(project, a)),
      );
      expect(copies).toEqual([a, a]);
      await left.experiments.save(project, b);
      const analyses = await Promise.all(
        stores.map((s) => s.experiments.analyze(project, "paired", x, y)),
      );
      expect(analyses[0]).toEqual(analyses[1]);
      const competing = await Promise.allSettled([
        left.experiments.analyze(project, "race", x, y),
        right.experiments.analyze(project, "race", y, x),
      ]);
      expect(competing.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(competing.filter((r) => r.status === "rejected")).toMatchObject([
        {
          reason: expect.objectContaining({ message: "Analysis ID conflict" }),
        },
      ]);
      const writes = await Promise.allSettled(
        [left, right].map((store) => store.history.saveRun(project, run)),
      );
      expect(writes.filter((w) => w.status === "fulfilled")).toHaveLength(1);
      expect(await left.history.loadRun(project, "shared")).toStrictEqual(run);
      expect(await right.history.loadRun(other, "shared")).toBeUndefined();
      const stored = await right.read(project, traceId);
      expect(stored).toHaveLength(1);
      winner = stored[0];
      expect([first, second]).toContainEqual(winner);
      expect(await left.list(project)).toEqual([{ traceId, spanCount: 1 }]);
      expect(await left.read(other, traceId)).toEqual([]);
      expect(await right.list(other)).toEqual([]);
      time += 1000;
      await right.save(other, [isolated]);
      await left.save(project, [{ ...first, name: "retry" }]);
      expect(await right.read(project, traceId)).toEqual([winner]);
      expect(await left.read(other, traceId)).toEqual([isolated]);
    } finally {
      await Promise.all(
        startup.map((s) => s.status === "fulfilled" && s.value.close()),
      );
    }

    const reopened = await open();
    try {
      time = expiresAt - 1;
      expect(await reopened.read(project, traceId)).toEqual([winner]);
      time = expiresAt;
      expect(await reopened.read(project, traceId)).toEqual([]);
      expect(await reopened.list(project)).toEqual([]);
      expect(await reopened.read(other, traceId)).toEqual([isolated]);
      await reopened.save(project, [second]);
      expect(await reopened.read(project, traceId)).toEqual([second]);
    } finally {
      await reopened.close();
    }
  },
  30000,
);

const unmanaged = process.env.EVAL_DISPOSABLE_UNMANAGED_URL;
it.skipIf(!unmanaged)(
  "rejects an unmanaged view before retention and rolls back the ledger",
  async () => {
    const { Client } = await import("pg");
    const db = new Client({ connectionString: unmanaged });
    await db.connect();
    try {
      await db.query(`CREATE SCHEMA eval_traces;
 CREATE TABLE eval_traces.original(received timestamptz);
 INSERT INTO eval_traces.original VALUES(now()-interval '30 days');
 CREATE VIEW eval_traces.spans AS SELECT * FROM eval_traces.original`);
      await expect(openPostgresStore(unmanaged!)).rejects.toThrow(
        "Unmanaged spans table",
      );
      expect(
        (await db.query("SELECT count(*)::int AS n FROM eval_traces.original"))
          .rows,
      ).toEqual([{ n: 1 }]);
      expect(
        (
          await db.query(
            "SELECT to_regclass('eval_traces.trace_migrations') AS ledger",
          )
        ).rows,
      ).toEqual([{ ledger: null }]);
    } finally {
      await db.end();
    }
  },
);

it.skipIf(!url)(
  "JOB-02 fences competing workers and rejects a stale prediction after resolution",
  async () => {
    const projectId = randomUUID();
    const runId = "race";
    const data = importDataset(
      "shared",
      '{"id":"one","input":1,"reference":1}',
    );
    const first = await openPostgresStore(url!);
    try {
      const second = await openPostgresStore(url!);
      try {
        await first.history.saveDataset(projectId, data);
        await first.jobs.submit(
          projectId,
          {
            projectId,
            runId,
            experimentId: "e",
            variantId: "fixture",
            variantVersion: "1",
            parameters: null,
          },
          data,
        );
        let release!: () => void;
        const barrier = new Promise<void>((resolve) => {
          release = resolve;
        });
        let entered!: () => void;
        const started = new Promise<void>((resolve) => {
          entered = resolve;
        });
        let calls = 0;
        const predict = async () => {
          calls++;
          entered();
          await barrier;
          return 1;
        };
        const workers = [first, second].map((store) =>
          store.jobs.step(projectId, runId, predict).then(
            () => "accepted",
            () => "rejected",
          ),
        );
        try {
          await started;
          expect(await Promise.race(workers)).toBe("rejected");
          expect(calls).toBe(1);
          const active = await second.jobs.inspect(projectId, runId);
          expect(active?.state).toBe("uncertain");
          const resolved = await second.jobs.resolve(
            projectId,
            runId,
            active!.claim!,
            "operator",
          );
          expect(resolved.state).toBe("complete");
        } finally {
          release();
        }
        expect(await Promise.all(workers)).toEqual(["rejected", "rejected"]);
        expect(calls).toBe(1);
        const saved = await first.history.loadRun(projectId, runId);
        expect(saved?.results).toMatchObject([
          {
            status: "failed",
            score: null,
            attempts: [{ status: "uncertain", operator: "operator" }],
          },
        ]);
      } finally {
        await second.close();
      }
    } finally {
      await first.close();
    }
  },
);

it.skipIf(!url)(
  "ANNOTATE-01 permits one concurrent revision per assigned reviewer",
  async () => {
    const project = randomUUID();
    const reviewer = { project, actor: "alice" };
    const first = await openPostgresStore(url!);
    try {
      const second = await openPostgresStore(url!);
      try {
        await first.reviews.assign(
          { project, actor: "owner" },
          {
            id: "returns",
            queue: "support",
            target: "example",
            reviewers: ["alice", "bob"],
            adjudicator: "judge",
            definition,
            task,
          },
        );
        const results = await Promise.allSettled(
          [first, second].map((db, i) =>
            db.reviews.submit(reviewer, "returns", {
              kind: "review",
              expectedRevision: 0,
              versions: compileDefinition(definition).versions,
              annotation: {
                supported: true,
                reason: "Complete",
                quality: i + 1,
              },
            }),
          ),
        );
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        expect(results.find((r) => r.status === "rejected")).toMatchObject({
          reason: { status: 409 },
        });
        const winner = results.findIndex((r) => r.status === "fulfilled");
        for (const db of [first, second]) {
          expect(
            (await db.reviews.read(reviewer, "returns")).events,
          ).toMatchObject([
            {
              actor: "alice",
              revision: 1,
              annotation: { quality: winner + 1 },
            },
          ]);
        }
      } finally {
        await second.close();
      }
    } finally {
      await first.close();
    }
  },
);

it.skipIf(!url)(
  "ESCALATE-01 GOLD-01 deliver review tasks and publish adjudicated snapshots once across restarts",
  async () => {
    const project = randomUUID();
    const owner = { project, actor: "owner" };
    const alice = { project, actor: "alice" };
    const dataset = importDataset(
      "support",
      '{"id":"returns","input":"Return window?","reference":"30 days"}',
    );
    const result = await new ExperimentClient().runExperiment({
      name: "returns",
      dataset,
      taskVersion: "1",
      repetitions: 3,
      task: ({ repetition }) => (repetition === 1 ? "14 days" : "30 days"),
      evaluators: [
        {
          id: "prob",
          version: "1",
          min: 0,
          max: 1,
          direction: "higher",
          evaluate: ({ repetition }) => [0.4, 0.6, 0.9][repetition - 1],
        },
      ],
    });
    const first = await openPostgresStore(url!);
    const plan: Parameters<typeof first.escalate>[1] = {
      invocation: "run1",
      experimentId: result.manifest.id,
      datasetVersion: dataset.version,
      evaluatorId: "prob",
      evaluatorVersion: "1",
      mode: "probability",
      policyVersion: "1",
      low: 0.4,
      high: 0.6,
      reviewers: ["alice", "bob"],
      adjudicator: "judge",
      disclosure: "input-output-v1",
    };
    let original: Awaited<ReturnType<typeof first.escalate>>;
    let review: Awaited<ReturnType<typeof first.reviews.submit>>;
    let correctedId: string;
    try {
      await first.history.saveDataset(project, dataset);
      await first.experiments.save(project, result);
      const second = await openPostgresStore(url!);
      try {
        const [left, right] = await Promise.all([
          first.escalate(owner, plan),
          second.escalate(owner, plan),
        ]);
        expect(left).toEqual(right);
        expect(left).toMatchObject({ total: 3, selected: 2, outside: 1 });
        expect(new Set(left.taskIds).size).toBe(2);
        expect(left.taskIds).toHaveLength(2);
        const tasks = await Promise.all(
          left.taskIds.map((id) => second.reviews.read(alice, id)),
        );
        expect(tasks.map((t) => t.target).sort()).toEqual(
          result.executions
            .filter((e) => e.repetition <= 2)
            .map((e) => "sdk/" + plan.experimentId + "/" + e.traceId)
            .sort(),
        );
        original = left;
        correctedId = tasks.find((t) => t.task.output === "14 days")!.id;
        review = await second.reviews.submit(alice, correctedId, {
          kind: "review",
          expectedRevision: 0,
          versions: left.versions,
          annotation: { correct: false, correction: "30 days" },
        });
      } finally {
        await second.close();
      }
    } finally {
      await first.close();
    }

    const judge = { project, actor: "judge" };
    const selection: Parameters<typeof first.curate>[1] = {
      curationId: "one",
      invocation: plan.invocation,
      destinationDatasetId: "gold",
      mapping: "corrected-text-v1",
      taskIds: [correctedId],
    };
    let published: Awaited<ReturnType<typeof first.curate>>;
    const reopened = await openPostgresStore(url!);
    try {
      await expect(
        reopened.escalate(owner, { ...plan, high: 0.95 }),
      ).rejects.toThrow("Escalation invocation conflict");
      expect(await reopened.escalate(owner, plan)).toEqual(original);
      const queue = await reopened.reviews.list(alice);
      expect(queue.map((task) => task.id).sort()).toEqual(
        [...original.taskIds].sort(),
      );
      const saved = await reopened.reviews.read(alice, correctedId);
      expect(saved.events).toEqual([review]);
      await reopened.reviews.submit({ project, actor: "bob" }, correctedId, {
        kind: "review",
        expectedRevision: 0,
        versions: original.versions,
        annotation: { correct: true },
      });
      await reopened.reviews.submit(judge, correctedId, {
        kind: "resolution",
        expectedRevisions: { alice: 1, bob: 1 },
        versions: original.versions,
        annotation: { correct: false, correction: "28 days" },
        rationale: "Updated synthetic policy",
      });
      const peer = await openPostgresStore(url!);
      try {
        const [winner, replay] = await Promise.all([
          reopened.curate(judge, selection),
          peer.curate(judge, selection),
        ]);
        expect(replay).toEqual(winner);
        expect(winner.dataset.items).toEqual([
          { id: "returns", input: "Return window?", reference: "28 days" },
        ]);
        expect(winner.provenance.items).toMatchObject([
          {
            taskId: correctedId,
            traceId: result.executions.find((e) => e.repetition === 1)!.traceId,
            reviewerRevisions: { alice: 1, bob: 1 },
            source: "correction",
          },
        ]);
        published = winner;
      } finally {
        await peer.close();
      }
    } finally {
      await reopened.close();
    }
    const restored = await openPostgresStore(url!);
    try {
      const { version } = published.dataset;
      expect(
        await restored.history.loadDataset(project, "gold", version),
      ).toEqual(published.dataset);
      await expect(
        restored.curate(judge, { ...selection, destinationDatasetId: "other" }),
      ).rejects.toThrow();
      expect(
        await restored.history.loadDataset(project, "other", version),
      ).toBeUndefined();
      expect(await restored.curate(judge, selection)).toEqual(published);
      expect(
        await restored.history.loadDataset(
          project,
          dataset.datasetId,
          dataset.version,
        ),
      ).toEqual(dataset);
    } finally {
      await restored.close();
    }
  },
  30000,
);

it.skipIf(!url)(
  "BRIDGE-01 preserves the private mapping across concurrent dispatch and restart",
  async () => {
    const project = randomUUID();
    const owner = { project, actor: "comparison" };
    const data = {
      id: "pair_test",
      queue: "comparisons",
      target: "Paired outputs",
      definition,
      task,
      reviewers: ["alice", "bob"],
      adjudicator: "judge",
    };
    const mapping = {
      baselineTrace: "private-a",
      candidateTrace: "private-b",
      flip: true,
    };
    const first = await openPostgresStore(url!);
    try {
      const second = await openPostgresStore(url!);
      try {
        expect(
          await Promise.all([
            first.reviews.assignPair(owner, data, mapping),
            second.reviews.assignPair(owner, data, mapping),
          ]),
        ).toEqual([true, true]);
      } finally {
        await second.close();
      }
    } finally {
      await first.close();
    }
    const fresh = await openPostgresStore(url!);
    try {
      expect(await fresh.reviews.assignPair(owner, data, mapping)).toBe(true);
      expect(
        await fresh.reviews.assignPair(owner, data, {
          ...mapping,
          flip: false,
        }),
      ).toBe(false);
      const alice = { project, actor: "alice" };
      expect(await fresh.reviews.list(alice)).toHaveLength(1);
      expect(
        JSON.stringify(await fresh.reviews.read(alice, data.id)),
      ).not.toContain("private-a");
    } finally {
      await fresh.close();
    }
  },
);
