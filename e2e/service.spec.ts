import { expect, test, type TestInfo } from "@playwright/test";

const api = "http://127.0.0.1:4311";
const list = api + "/api/v1/traces";
const ingest = api + "/v1/traces";

function traceId(prefix: string, info: TestInfo) {
  return (
    prefix +
    info.repeatEachIndex.toString(16).padStart(23, "0") +
    info.retry.toString(16).padStart(8, "0")
  );
}

function auth(name: "SERVICE_TEST_KEY" | "OTHER_TEST_KEY") {
  const key = process.env[name];
  if (!key) throw new Error(`Missing ${name} in Playwright configuration`);
  return { Authorization: "Bearer " + key };
}

function span(traceId: string, name: string) {
  return {
    traceId,
    spanId: "a".repeat(16),
    name,
    startTimeUnixNano: "100",
    endTimeUnixNano: "120",
  };
}

function batch(...spans: ReturnType<typeof span>[]) {
  return { resourceSpans: [{ scopeSpans: [{ spans }] }] };
}

test("OPS-01 health is public and exposes only liveness", async ({
  request,
}) => {
  const response = await request.get(api + "/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({
    status: "ok",
    service: "evaluation-api",
  });
});

test("AUTH-02 project credentials isolate lists, reads and colliding IDs", async ({
  request,
}, info) => {
  const owner = auth("SERVICE_TEST_KEY");
  const other = auth("OTHER_TEST_KEY");
  const id = traceId("c", info);
  const detail = list + "/" + id;
  const summary = { traceId: id, spanCount: 1 };
  const write = await request.post(ingest, {
    headers: owner,
    data: batch(span(id, "owner.lookup")),
  });
  expect(write.status()).toBe(200);
  const visible = await request.get(list, { headers: owner });
  expect(visible.status()).toBe(200);
  expect((await visible.json()).traces).toContainEqual(summary);
  const hidden = await request.get(list, { headers: other });
  expect(hidden.status()).toBe(200);
  expect((await hidden.json()).traces).not.toContainEqual(
    expect.objectContaining({ traceId: id }),
  );
  const denied = await request.get(detail, { headers: other });
  expect(denied.status()).toBe(404);
  expect(await denied.json()).toEqual({ error: { code: "not_found" } });

  const collision = await request.post(ingest, {
    headers: other,
    data: batch(span(id, "other.lookup")),
  });
  expect(collision.status()).toBe(200);
  for (const [headers, name] of [
    [owner, "owner.lookup"],
    [other, "other.lookup"],
  ] as const) {
    const result = await request.get(detail, { headers });
    expect(result.status()).toBe(200);
    expect((await result.json()).spans).toEqual([
      expect.objectContaining(span(id, name)),
    ]);
  }
});

test("OTLP-01 reject a mixed export atomically and accept its corrected retry", async ({
  request,
}, info) => {
  const headers = auth("SERVICE_TEST_KEY");
  const id = traceId("d", info);
  const detail = list + "/" + id;
  const root = span(id, "synthetic.root");
  const child = {
    ...span(id, "synthetic.child"),
    spanId: "b".repeat(16),
    parentSpanId: root.spanId,
    startTimeUnixNano: "110",
  };
  const data = batch(root, child);
  expect((await request.post(ingest, { data })).status()).toBe(401);
  const failure = await request.post(ingest, {
    headers,
    data: batch(root, { ...child, endTimeUnixNano: "1" }),
  });
  expect(failure.status()).toBe(400);
  expect(await failure.json()).toEqual({
    code: 3,
    message: "Invalid span batch",
  });
  expect((await request.get(detail, { headers })).status()).toBe(404);
  const accepted = await request.post(ingest, { headers, data });
  expect(accepted.status()).toBe(200);
  expect(await accepted.json()).toEqual({});
  const result = await request.get(detail, { headers });
  expect(result.status()).toBe(200);
  expect((await result.json()).spans).toEqual([
    expect.objectContaining(root),
    expect.objectContaining(child),
  ]);
});
