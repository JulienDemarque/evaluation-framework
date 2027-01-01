import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";

const origin = "http://127.0.0.1:4311";
const traces = origin + "/v1/traces";
const api = origin + "/api/v1";
const read = process.env.COMPARE_TEST_KEY!;
const ingest = process.env.COMPARE_INGEST_KEY!;
const reviewer = process.env.ALICE_REVIEW_KEY!;
const headers = (key: string) => ({
  authorization: "Bearer " + key,
  "content-type": "application/json",
});

async function denied(response: APIResponse, otlp = false) {
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(await response.json()).toEqual(
    otlp
      ? { code: 16, message: "Unauthorized" }
      : { error: { code: "unauthorized" } },
  );
}

test("ACCESS-01 separate collection, analysis and review before parsing request bodies", async ({
  request,
}) => {
  const span = {
    traceId: randomBytes(16).toString("hex"),
    spanId: "a".repeat(16),
    name: "roles.lookup",
    startTimeUnixNano: "100",
    endTimeUnixNano: "120",
  };
  const data = { resourceSpans: [{ scopeSpans: [{ spans: [span] }] }] };
  const write = (key: string) =>
    request.post(traces, { headers: headers(key), data });
  const get = (path: string, key: string) =>
    request.get(api + path, { headers: headers(key) });
  const detail = "/traces/" + span.traceId;

  for (const key of [read, reviewer]) {
    await denied(await write(key), true);
    await denied(
      await request.post(traces, { headers: headers(key), data: "{" }),
      true,
    );
  }
  expect((await get(detail, read)).status()).toBe(404);
  expect((await write(ingest)).status()).toBe(200);
  expect((await get(detail, process.env.OTHER_TEST_KEY!)).status()).toBe(404);

  for (const [path, expected] of [
    [
      "/traces",
      {
        traces: expect.arrayContaining([
          expect.objectContaining({ traceId: span.traceId }),
        ]),
      },
    ],
    [detail, { spans: [span] }],
    [
      "/runs",
      {
        runs: expect.arrayContaining([
          expect.objectContaining({ runId: "baseline" }),
        ]),
      },
    ],
  ] as const) {
    for (const key of [ingest, reviewer]) await denied(await get(path, key));
    const result = await get(path, read);
    expect(result.status()).toBe(200);
    expect(await result.json()).toMatchObject(expected);
  }

  for (const [path, payload, field] of [
    ["/compare", { baseline: "baseline", candidate: "candidate" }, "pairs"],
    ["/experiments", {}, "experiments"],
  ] as const) {
    const post = (key: string, body: object | string) =>
      request.post(api + path, { headers: headers(key), data: body });
    for (const key of [ingest, reviewer]) {
      await denied(await post(key, payload));
      await denied(await post(key, "{"));
    }
    const result = await post(read, payload);
    expect(result.status()).toBe(200);
    expect((await result.json())[field].length).toBeGreaterThan(0);
  }

  for (const key of [read, ingest]) {
    await denied(await get("/reviews", key));
    await denied(await get("/reviews/returns-errors", key));
    await denied(
      await request.post(api + "/reviews/returns-errors", {
        headers: headers(key),
        data: "{",
      }),
    );
  }
  expect((await get("/reviews/returns-errors", reviewer)).status()).toBe(200);
});

test("ACCESS-01 recover from collector denial with the read key by keyboard", async ({
  page,
}) => {
  await page.goto("/experiments");
  const key = page.getByLabel("Project key");
  const load = page.getByRole("button", { name: "Load experiments" });
  const hybrid = page.getByRole("button", {
    name: "Hybrid retrieval",
    exact: true,
  });
  await key.fill(ingest);
  await load.press("Enter");
  await expect(page.getByText("Access denied.", { exact: true })).toBeVisible();
  await expect(hybrid).toHaveCount(0);
  await key.fill(read);
  await load.press("Enter");
  await hybrid.press("Enter");
  await page
    .getByRole("button", { name: "returns", exact: true })
    .press("Enter");
  await expect(page.getByTestId("repetition")).toHaveCount(3);
});

test("ACCESS-01 rotate a legacy key without losing stored spans", async () => {
  const { buildApp } = await import("../apps/api/src/app.js");
  const { projectKeys } = await import("../apps/api/src/routes.js");
  const { openStore } = await import("../apps/api/src/store.js");
  const dir = test.info().outputPath("roles");
  const old = randomBytes(32).toString("hex");
  const start = async (demo: string | { read: string; ingest: string }) =>
    buildApp({
      keys: projectKeys(JSON.stringify({ demo })),
      store: await openStore(dir),
    });
  const span = {
    traceId: "d".repeat(32),
    spanId: "b".repeat(16),
    name: "prior",
    startTimeUnixNano: "100",
    endTimeUnixNano: "120",
  };
  const url = "/api/v1/traces/" + span.traceId;
  const legacy = await start(old);
  try {
    expect(
      (
        await legacy.inject({
          url: "/v1/traces",
          method: "POST",
          headers: headers(old),
          payload: { resourceSpans: [{ scopeSpans: [{ spans: [span] }] }] },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await legacy.inject({ url, headers: headers(old) })).statusCode,
    ).toBe(200);
  } finally {
    await legacy.close();
  }
  const updated = await start({ read, ingest });
  try {
    for (const key of [old, ingest])
      expect(
        (await updated.inject({ url, headers: headers(key) })).statusCode,
      ).toBe(401);
    expect(
      (
        await updated.inject({
          url: "/v1/traces",
          method: "POST",
          headers: headers(old),
          payload: "{",
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await updated.inject({ url, headers: headers(read) })).json(),
    ).toMatchObject({ spans: [span] });
  } finally {
    await updated.close();
  }
});

test("ACCESS-01 refuse ambiguous project credentials before server startup", () => {
  const key = randomBytes(32).toString("hex");
  const config = { demo: { read: key }, ["__proto__"]: { ingest: key } };
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "apps/api/src/server.ts"],
    {
      env: {
        TRACE_KEYS: JSON.stringify(config),
        TRACE_DIR: "memory://",
        PORT: "0",
      },
      encoding: "utf8",
      timeout: 10000,
    },
  );
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Invalid TRACE_KEYS");
  expect(result.stderr + result.stdout).not.toContain(key);
  expect(result.stdout).not.toContain("Server listening");
});
