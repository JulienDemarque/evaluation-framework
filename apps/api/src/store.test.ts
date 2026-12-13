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
