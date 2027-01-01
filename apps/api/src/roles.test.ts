import { it, expect } from "vitest";
import { buildApp } from "./app.js";
import { openStore } from "./store.js";
import { digest, projectKeys } from "./routes.js";
import { parseReviewKeys } from "./review-routes.js";

const read = "a".repeat(32),
  ingest = "b".repeat(32);

it("ACCESS-01 validates single roles and rejects ambiguous configuration privately", () => {
  for (const config of [
    {},
    { p: {} },
    { p: { write: ingest } },
    { p: { read, admin: ingest } },
    { p: { read: "short" } },
    { p: { ingest: null } },
    { ["__proto__"]: { ingest: read }, p: { read } },
    { ["__proto__"]: { ingest: "short" }, p: { read } },
    { p: { read, ["__proto__"]: ingest } },
    { p: { read, ingest: read } },
    { p: { ingest }, q: ingest },
    { p: { read }, q: { ingest: read } },
  ])
    expect(() => projectKeys(JSON.stringify(config))).toThrow(
      /^Invalid TRACE_KEYS$/,
    );
  const keys = projectKeys(JSON.stringify({ p: { read }, q: { ingest } }));
  expect(keys.get(digest(read))).toEqual({ project: "p", role: "read" });
  expect(keys.get(digest(ingest))).toEqual({ project: "q", role: "ingest" });
  for (const key of [read, ingest]) {
    expect(() =>
      parseReviewKeys(
        JSON.stringify([{ project: "other", actor: "alice", key }]),
        keys,
      ),
    ).toThrow(/^Invalid REVIEW_KEYS$/);
  }
});

it("ACCESS-01 blocks unauthorised operations before parsing and permits reads via POST", async () => {
  const store = await openStore();
  const app = buildApp({
    store,
    dashboard: store.dashboard,
    keys: projectKeys(JSON.stringify({ p: { read, ingest } })),
  });
  const post = (url: string, key: string, payload: string) =>
    app.inject({
      url,
      method: "POST",
      headers: {
        authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      payload,
    });
  try {
    expect((await post("/v1/traces", read, "{")).json()).toEqual({
      code: 16,
      message: "Unauthorized",
    });
    for (const url of ["/api/v1/experiments", "/api/v1/compare"]) {
      expect((await post(url, ingest, "{")).statusCode).toBe(401);
      expect((await post(url, read, "{")).statusCode).toBe(400);
    }
    expect((await post("/api/v1/experiments", read, "{}")).json()).toEqual({
      experiments: [],
    });
    expect((await post("/v1/traces", ingest, "{")).statusCode).toBe(400);
  } finally {
    await app.close();
  }
});

it("ACCESS-01 denies unclassified project routes even with a legacy key", async () => {
  const { default: Fastify } = await import("fastify");
  const { traceRoutes } = await import("./routes.js");
  const app = Fastify();
  traceRoutes(
    app,
    await openStore(),
    projectKeys(JSON.stringify({ demo: read })),
  );
  app.get("/unclassified", async () => "unexpected");
  try {
    expect(
      (
        await app.inject({
          url: "/unclassified",
          headers: { authorization: "Bearer " + read },
        })
      ).statusCode,
    ).toBe(401);
  } finally {
    await app.close();
  }
});
