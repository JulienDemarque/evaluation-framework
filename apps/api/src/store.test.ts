import { it, expect } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./store.js";
import { buildApp } from "./app.js";
import { projectKeys } from "./routes.js";
const a = "a".repeat(32),
  b = "b".repeat(32);
it("rejects ambiguous credentials", () => {
  expect(() => projectKeys(JSON.stringify({ a, b: a }))).toThrow();
  expect(() => projectKeys('{"a":"short"}')).toThrow();
});
it("persists, isolates and expires synthetic spans", async () => {
  const dir = await mkdtemp(join(tmpdir(), "eval-"));
  let time = Date.now();
  const span = {
    traceId: a,
    spanId: b.slice(0, 16),
    service: "test",
    name: "first",
    startTimeUnixNano: "1",
    endTimeUnixNano: "2",
    status: 1,
  };
  const first = await openStore(dir, () => time);
  await first.save("a", [span]);
  await first.close();
  const store = await openStore(dir, () => time);
  const app = buildApp({ store, keys: projectKeys(JSON.stringify({ a, b })) });
  const get = (key: string, path = "/" + a) =>
    app.inject({
      url: "/api/v1/traces" + path,
      headers: { authorization: "Bearer " + key },
    });
  try {
    expect((await get("invalid")).statusCode).toBe(401);
    expect((await get(b)).statusCode).toBe(404);
    expect((await get(b, "")).json()).toEqual({ traces: [] });
    await store.save("b", [{ ...span, name: "second" }]);
    await store.save("a", [{ ...span, name: "retry" }]);
    expect((await get(a)).json().spans).toEqual([span]);
    expect((await get(b)).json().spans[0].name).toBe("second");
    time += 7 * 86400000;
    expect((await get(a)).statusCode).toBe(404);
    expect((await get(a, "")).json().traces).toEqual([]);
  } finally {
    await app.close();
    await rm(dir, { recursive: true });
  }
}, 30000);

it("adopts the original pilot table and refuses a newer schema before purging", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = await mkdtemp(join(tmpdir(), "eval-upgrade-"));
  try {
    const legacy = new PGlite(dir);
    await legacy.exec(`CREATE TABLE spans(project text NOT NULL, trace text NOT NULL, id text NOT NULL, received timestamptz NOT NULL, data jsonb NOT NULL, PRIMARY KEY(project,trace,id));
 INSERT INTO spans VALUES('demo','trace','id',now(),'{"name":"before","startTimeUnixNano":"12"}')`);
    await legacy.close();
    const store = await openStore(dir);
    try {
      expect(await store.read("demo", "trace")).toEqual([
        { name: "before", startTimeUnixNano: "12" },
      ]);
    } finally {
      await store.close();
    }
    const newer = new PGlite(dir);
    await newer.exec("INSERT INTO trace_migrations(version) VALUES(11)");
    await newer.close();
    await expect(
      openStore(dir, () => Date.now() + 8 * 86400000),
    ).rejects.toThrow("Unsupported trace schema");
    const check = new PGlite(dir);
    try {
      expect((await check.query("SELECT project FROM spans")).rows).toEqual([
        { project: "demo" },
      ]);
    } finally {
      await check.close();
    }
  } finally {
    await rm(dir, { recursive: true });
  }
}, 30000);
