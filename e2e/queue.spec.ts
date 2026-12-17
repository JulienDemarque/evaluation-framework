import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { definition, task } from "@eval/contracts/example";
import { compileDefinition } from "@eval/contracts/compile";
import { buildApp } from "../apps/api/src/app.js";
import { openStore } from "../apps/api/src/store.js";
import { projectKeys } from "../apps/api/src/routes.js";
import type { Assignment, Submission } from "../apps/api/src/review-types.js";

const owner = { project: "demo", actor: "owner" };
const assignment: Assignment = {
  id: "returns",
  queue: "support",
  target: "item-1",
  definition,
  task,
  reviewers: ["alice", "bob"],
  adjudicator: "judge",
};
const projectKey = "p".repeat(32);
const keys = projectKeys(
  JSON.stringify({ demo: projectKey, other: "q".repeat(32) }),
);
const alice = "a".repeat(32),
  bob = "b".repeat(32),
  judge = "j".repeat(32),
  unknown = "x".repeat(32),
  other = "o".repeat(32),
  outsider = "c".repeat(32);
const credentials = [
  { project: "demo", actor: "alice", key: alice },
  { project: "demo", actor: "bob", key: bob },
  { project: "demo", actor: "judge", key: judge },
  { project: "demo", actor: "charlie", key: outsider },
  { project: "other", actor: "alice", key: other },
];
const { versions } = compileDefinition(definition);
const annotation = {
  supported: false,
  quality: 1,
  reason: "Contradiction",
  correction: "30 days",
};
const review: Submission = {
  kind: "review",
  expectedRevision: 0,
  versions,
  annotation,
};
const resolution: Submission = {
  kind: "resolution",
  expectedRevisions: { alice: 1, bob: 1 },
  versions,
  annotation,
  rationale: "The standard policy applies.",
};
const queue = "/api/v1/reviews",
  url = queue + "/returns";
async function start(path: string) {
  const store = await openStore(path);
  const app = buildApp({
    keys,
    store,
    reviewerKeys: JSON.stringify(credentials),
  });
  const headers = (key: string) => ({ authorization: "Bearer " + key });
  async function get(key: string, path = url, status = 200) {
    const res = await app.inject({ url: path, headers: headers(key) });
    expect(res.statusCode).toBe(status);
    return res.json();
  }
  async function submit(key: string, payload: object, status = 200) {
    const res = await app.inject({
      method: "POST",
      url,
      headers: headers(key),
      payload,
    });
    expect(res.statusCode).toBe(status);
    return res.json();
  }
  return { store, get, submit, close: () => app.close() };
}

test("QUEUE-01 authenticate and scope durable assignments across colliding project IDs", async () => {
  test.setTimeout(90000);
  const path = await mkdtemp(join(tmpdir(), "review-"));
  let db = await start(path);
  try {
    for (const key of [projectKey, alice]) {
      await expect(async () => {
        const app = buildApp({
          keys,
          store: db.store,
          reviewerKeys: JSON.stringify([
            ...credentials,
            { project: "demo", actor: "duplicate", key },
          ]),
        });
        await app.ready();
      }).rejects.toThrow();
    }
    await db.store.reviews.assign(owner, assignment);
    await expect(db.store.reviews.assign(owner, assignment)).rejects.toThrow();
    await expect(
      db.store.reviews.assign(owner, {
        ...assignment,
        id: "bad",
        adjudicator: "bob",
      }),
    ).rejects.toThrow();
    await db.store.reviews.assign(
      { ...owner, project: "other" },
      {
        ...assignment,
        target: "other-item",
        task: { ...task, answer: "private answer" },
      },
    );
    for (const key of [projectKey, unknown]) await db.get(key, queue, 401);
    expect((await db.get(outsider, queue)).tasks).toEqual([]);
    await db.get(outsider, url, 404);
    await db.submit(outsider, review, 404);
    expect((await db.get(other)).target).toBe("other-item");
    expect((await db.get(alice, queue)).tasks).toMatchObject([
      { id: "returns", queue: "support", role: "reviewer" },
    ]);
    const original = await db.get(alice);
    expect(original).toMatchObject({
      target: "item-1",
      creator: "owner",
      role: "reviewer",
      task,
      definition: { versions },
      events: [],
    });
    expect(original).not.toHaveProperty("reviewers");
    expect((await db.get(judge)).reviewers).toEqual(["alice", "bob"]);
    expect(Number.isFinite(Date.parse(original.createdAt))).toBe(true);
    await db.close();
    db = await start(path);
    expect(await db.get(alice)).toStrictEqual(original);
    expect((await db.get(judge)).role).toBe("adjudicator");
  } finally {
    await db.close();
    await rm(path, { recursive: true, force: true });
  }
});

test("ANNOTATE-01 ADJUDICATE-01 preserve independent revisions and freeze the exact adjudicated vector", async () => {
  test.setTimeout(90000);
  const path = await mkdtemp(join(tmpdir(), "decisions-"));
  let db = await start(path);
  try {
    await db.store.reviews.assign(owner, assignment);
    for (const name of Object.keys(versions))
      await db.submit(
        alice,
        { ...review, versions: { ...versions, [name]: "0".repeat(64) } },
        409,
      );
    for (const patch of [
      { supported: true },
      { reason: "unsupported" },
      { quality: 6 },
    ])
      await db.submit(
        alice,
        { ...review, annotation: { ...annotation, ...patch } },
        422,
      );
    await db.submit(alice, { ...review, actor: "bob" }, 400);
    await db.submit(judge, review, 404);
    expect((await db.get(judge)).events).toEqual([]);
    const first = await db.submit(alice, review);
    expect(first).toMatchObject({ ...review, actor: "alice", revision: 1 });
    expect(Number.isFinite(Date.parse(first.at))).toBe(true);
    await db.submit(alice, review, 409);
    await db.submit(
      judge,
      { ...resolution, expectedRevisions: { alice: 1 } },
      409,
    );
    const independent = await db.submit(bob, {
      ...review,
      annotation: { supported: true, quality: 4, reason: "Complete" },
    });
    await db.submit(alice, resolution, 404);
    expect((await db.get(judge)).events).toEqual([first, independent]);
    const correction = await db.submit(alice, {
      ...review,
      expectedRevision: 1,
      annotation: { ...annotation, quality: 2 },
    });
    expect(correction).toMatchObject({
      revision: 2,
      actor: "alice",
      annotation: { quality: 2 },
    });
    await db.close();
    db = await start(path);
    expect((await db.get(alice)).events).toEqual([first, correction]);
    expect((await db.get(bob)).events).toEqual([independent]);
    await db.submit(judge, resolution, 409);
    const decision = { ...resolution, expectedRevisions: { alice: 2, bob: 1 } };
    await db.submit(judge, { ...decision, annotation: {} }, 422);
    const final = await db.submit(judge, decision);
    expect(final).toMatchObject({ ...decision, actor: "judge" });
    await db.submit(judge, decision, 409);
    await db.submit(alice, { ...review, expectedRevision: 2 }, 409);
    await db.close();
    db = await start(path);
    const audit = await db.get(judge);
    expect(audit.closed).toBe(true);
    expect(audit.events).toEqual([first, independent, correction, final]);
    expect((await db.get(bob)).events).toEqual([independent]);
  } finally {
    await db.close();
    await rm(path, { recursive: true, force: true });
  }
});
