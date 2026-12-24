import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { definition, task } from "@eval/contracts/example";
import { compileDefinition } from "@eval/contracts/compile";
import { createStore } from "./store.js";
import type { Assignment, Submission } from "./review-types.js";

const owner = { project: "p", actor: "owner" };
const first = { ...owner, actor: "one" };
const second = { ...owner, actor: "two" };
const final = { ...owner, actor: "judge" };
const assignment: Assignment = {
  id: "case1",
  queue: "qa",
  target: "example1",
  task,
  definition,
  reviewers: ["one", "two"],
  adjudicator: "judge",
};
const annotation = { supported: true, quality: 4, reason: "Complete" };
const versions = compileDefinition(definition).versions;
const review: Submission = {
  kind: "review",
  annotation,
  versions,
  expectedRevision: 0,
};
const decision: Submission = {
  kind: "resolution",
  annotation,
  versions,
  expectedRevisions: { one: 1, two: 1 },
  rationale: "Evidence checked",
};
const id = assignment.id;
it("isolates reviewer revisions and locks a separate adjudication to the inspected revisions", async () => {
  const client = new PGlite();
  const store = await createStore(
    drizzle(client),
    () => client.close(),
    Date.now,
  );
  const q = store.reviews;
  try {
    await expect(
      q.assign(owner, { ...assignment, reviewers: ["judge"] }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      q.assign(owner, { ...assignment, reviewers: ["constructor"] }),
    ).rejects.toThrow();
    await q.assign(owner, assignment);
    await expect(q.assign(owner, assignment)).rejects.toMatchObject({
      status: 409,
    });
    expect((await q.read(final, id)).reviewers).toEqual(["one", "two"]);
    expect(await q.read(first, id)).not.toHaveProperty("reviewers");
    expect(await q.list(owner)).toEqual([]);
    expect(await q.list(first)).toMatchObject([
      { id, role: "reviewer", submitted: false, closed: false },
    ]);
    await expect(q.read(owner, id)).rejects.toMatchObject({ status: 404 });
    await expect(q.submit(owner, id, review)).rejects.toMatchObject({
      status: 404,
    });
    await expect(q.submit(first, id, decision)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      q.submit(first, id, {
        ...review,
        versions: { ...versions, layout: "changed" },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      q.submit(first, id, {
        ...review,
        annotation: { ...annotation, correction: "hidden" },
      }),
    ).rejects.toMatchObject({ status: 422 });
    const original = await q.submit(first, id, review);
    expect((await q.read(second, id)).events).toEqual([]);
    await expect(q.submit(first, id, review)).rejects.toMatchObject({
      status: 409,
    });
    await expect(q.submit(final, id, decision)).rejects.toMatchObject({
      status: 409,
    });
    const next = await q.submit(second, id, review);
    await expect(
      q.submit(final, id, { ...decision, rationale: " " }),
    ).rejects.toMatchObject({ status: 400 });
    const edited = await q.submit(first, id, {
      ...review,
      expectedRevision: 1,
      annotation: { ...annotation, quality: 3 },
    });
    await expect(q.submit(final, id, decision)).rejects.toMatchObject({
      status: 409,
    });
    const end = await q.submit(final, id, {
      ...decision,
      rationale: "legacy\0text\ud800",
      expectedRevisions: { one: 2, two: 1 },
    });
    expect(await q.read(final, id)).toMatchObject({
      closed: true,
      role: "adjudicator",
      events: [original, next, edited, end],
    });
    expect((await q.read(first, id)).events).toEqual([original, edited]);
    await expect(
      q.submit(first, id, { ...review, expectedRevision: 2 }),
    ).rejects.toMatchObject({ status: 409 });
    await client.exec("UPDATE review_tasks SET checksum='invalid'");
    await expect(q.read(first, id)).rejects.toThrow("integrity");
  } finally {
    await store.close();
  }
}, 30000);

it("AUDIT-01 upgrades matching v8 history atomically and detects later drift", async () => {
  const client = new PGlite();
  const reopen = () => createStore(drizzle(client), async () => {}, Date.now);
  const oldEvent = {
    ...review,
    annotation: { ...annotation, correction: "legacy\0text\ud800" },
    actor: "one",
    revision: 1,
    at: "2026-12-17T01:00:00.000Z",
  };
  const body = JSON.stringify(oldEvent);
  try {
    await client.exec(`
 CREATE TABLE trace_migrations(version integer PRIMARY KEY);
 INSERT INTO trace_migrations SELECT generate_series(1,8);
 CREATE TABLE spans(received timestamptz);
 CREATE TABLE sdk_experiments(project text,id text,dataset text,version text,body text,checksum text);
 CREATE TABLE review_tasks(project text,id text,queue text,creator text,created_at timestamptz DEFAULT now(),
 reviewers text[],adjudicator text,body text,checksum text,PRIMARY KEY(project,id));
 CREATE TABLE review_events(project text,task text,actor text,revision integer,kind text,
 sequence bigint GENERATED ALWAYS AS IDENTITY,body text,PRIMARY KEY(project,task,actor,revision));`);
    await client.query(
      "INSERT INTO review_events(project,task,actor,revision,kind,body) VALUES('p','case1','one',1,'review',$1)",
      [body],
    );
    for (const invalid of [
      { actor: "two" },
      { revision: "1" },
      { kind: "resolution" },
    ]) {
      await client.query("UPDATE review_events SET body=$1", [
        JSON.stringify({ ...oldEvent, ...invalid }),
      ]);
      await expect(reopen()).rejects.toThrow();
      expect(
        (await client.query("SELECT max(version) AS v FROM trace_migrations"))
          .rows,
      ).toEqual([{ v: 8 }]);
      expect(
        (
          await client.query(
            "SELECT column_name FROM information_schema.columns WHERE table_name='review_events' AND column_name='checksum'",
          )
        ).rows,
      ).toEqual([]);
    }
    await client.query("UPDATE review_events SET body=$1", [body]);
    const store = await reopen();
    try {
      const q = store.reviews;
      await q.assign(owner, assignment);
      expect((await q.read(final, id)).events).toEqual([oldEvent]);
      const original = await client.query<{ checksum: string }>(
        "SELECT checksum FROM review_events",
      );
      expect(original.rows[0].checksum).toMatch(/^[a-f0-9]{64}$/);
      await client.exec("UPDATE review_events SET sequence=DEFAULT");
      await expect(q.read(first, id)).rejects.toThrow("integrity");
      await expect(q.read(owner, id)).rejects.toMatchObject({ status: 404 });
      await expect(q.submit(second, id, review)).rejects.toThrow("integrity");
      expect(
        (await client.query("SELECT body FROM review_events")).rows,
      ).toEqual([{ body }]);
    } finally {
      await store.close();
    }
  } finally {
    await client.close();
  }
}, 30000);
