import { it, expect, vi } from "vitest";
import { buildApp } from "./app.js";
import { projectKeys } from "./routes.js";
import { openPostgresStore } from "./postgres.js";
import { createStore } from "./store.js";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { Pool } from "pg";

it("sanitizes failed storage operations and rejects unsupported media", async () => {
  const fail = async () => {
    throw Error("sensitive");
  };
  const token = "a".repeat(32);
  const app = buildApp({
    keys: projectKeys(JSON.stringify({ demo: token })),
    store: {
      reviews: { list: fail, read: fail, submit: fail },
      history: { loadRun: fail, listRuns: fail },
      read: fail,
      list: fail,
      save: fail,
      close: async () => {},
    },
  });
  const headers = { authorization: "Bearer " + token };
  try {
    expect(
      (await app.inject({ url: "/api/v1/traces", headers })).json(),
    ).toEqual({ error: { code: "internal" } });
    expect(
      (await app.inject({ url: "/api/v1/traces/no", headers })).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/compare",
          headers,
          payload: { baseline: "a", candidate: "b" },
        })
      ).json(),
    ).toEqual({ error: { code: "internal" } });
    const url = "/v1/traces";
    for (const extra of [
      { "content-type": "text/plain" },
      { "content-type": "application/json", "content-encoding": "gzip" },
      { "content-type": "application/xml" },
    ]) {
      expect(
        (
          await app.inject({
            method: "POST",
            url,
            headers: { ...headers, ...extra },
            payload: "{}",
          })
        ).statusCode,
      ).toBe(415);
    }
    expect(
      (await app.inject({ method: "POST", url, headers, payload: {} })).json(),
    ).toEqual({ code: 13, message: "Storage failure" });
  } finally {
    await app.close();
  }
});
it("rejects custom search paths and reports idle disconnects without including secrets", async () => {
  await expect(openPostgresStore("invalid")).rejects.toThrow("PostgreSQL URL");
  await expect(
    openPostgresStore("postgres://localhost/test?options=x"),
  ).rejects.toThrow("options");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const listener = vi.spyOn(Pool.prototype, "on");
  try {
    await expect(
      openPostgresStore(
        "postgresql://localhost/test?host=%2Fnonexistent-eval-socket",
      ),
    ).rejects.toThrow();
    const pool = listener.mock.contexts.find(
      (_, i) => listener.mock.calls[i][0] === "error",
    );
    if (!(pool instanceof Pool)) throw Error("Expected database pool");
    pool.emit("error", Error("sensitive"));
    expect(log).toHaveBeenCalledWith("Idle trace database connection failed");
  } finally {
    vi.restoreAllMocks();
  }
});
it("fails closed on unexpected schemas and logs periodic retention failure", async () => {
  const client = new PGlite();
  const db = drizzle(client);
  await expect(createStore(db, async () => {}, Date.now, true)).rejects.toThrow(
    "Unexpected trace schema",
  );
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const timer = vi.spyOn(globalThis, "setInterval");
  try {
    const store = await createStore(db, () => client.close(), Date.now);
    await store.save("demo", []);
    const callback = timer.mock.calls.find(
      (c) => c[1] === 3600000,
    )![0] as () => void;
    vi.spyOn(db, "execute").mockRejectedValueOnce(Error("private"));
    callback();
    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith("Trace purge failed"),
    );
    await store.close();
  } finally {
    vi.restoreAllMocks();
  }
}, 30000);
