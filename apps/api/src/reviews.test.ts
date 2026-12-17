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
