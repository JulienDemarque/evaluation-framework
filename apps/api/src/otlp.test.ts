import { decode } from "./otlp.js";
import { it, expect } from "vitest";
import { openStore } from "./store.js";
import { buildApp } from "./app.js";
import { projectKeys } from "./routes.js";
const traceId = "A".repeat(32),
  spanId = "b".repeat(16);
const span = {
  traceId,
  spanId,
  name: "root",
  startTimeUnixNano: "1700000000000000001",
  endTimeUnixNano: "1700000000000000010",
  attributes: [{ key: "secret", value: { stringValue: "sensitive" } }],
};
const batch = (...spans: unknown[]) => ({
  resourceSpans: [
    {
      resource: {
        attributes: [{ key: "service.name", value: { stringValue: "demo" } }],
      },
      scopeSpans: [{ spans }],
    },
  ],
});
it("authenticates before parsing, rejects whole invalid exports and stores only allowed fields", async () => {
  const app = buildApp({
    store: await openStore(),
    keys: projectKeys(JSON.stringify({ one: traceId, two: "c".repeat(32) })),
  });
  const headers = {
    authorization: "Bearer " + traceId,
    "content-type": "application/json",
  };
  const post = (payload: object | string) =>
    app.inject({ url: "/v1/traces", method: "POST", headers, payload });
  const url = "/api/v1/traces/" + traceId;
  try {
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/traces",
          payload: "{",
          headers: { "content-type": "application/json" },
        })
      ).statusCode,
    ).toBe(401);
    expect((await post("{")).statusCode).toBe(400);
    expect((await post({ extra: "x".repeat(1048576) })).statusCode).toBe(413);
    expect((await post(batch(...Array(501).fill(span)))).statusCode).toBe(413);
    for (const invalid of [
      { traceId: "0".repeat(32) },
      { endTimeUnixNano: "1" },
      { startTimeUnixNano: "bad" },
    ]) {
      expect(
        (await post(batch(span, { ...span, ...invalid }))).statusCode,
      ).toBe(400);
    }
    expect((await app.inject({ url, headers })).statusCode).toBe(404);
    const child = {
      ...span,
      parentSpanId: spanId,
      spanId: "c".repeat(16),
      status: { code: 2, message: "sensitive" },
    };
    expect((await post(batch(span, child, span))).json()).toEqual({});
    const result = await app.inject({ url, headers });
    expect(result.body).not.toContain("sensitive");
    const rows = result.json().spans;
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      parentSpanId: spanId,
      status: 2,
      service: "demo",
      traceId: traceId.toLowerCase(),
      startTimeUnixNano: span.startTimeUnixNano,
    });
    expect(
      (
        await app.inject({
          url,
          headers: { authorization: "Bearer " + "c".repeat(32) },
        })
      ).statusCode,
    ).toBe(404);
  } finally {
    await app.close();
  }
}, 30000);

it("discards unknown, malformed and conflicting kinds", () => {
  const kind = (stringValue: string) => ({
    key: "openinference.span.kind",
    value: { stringValue },
  });
  const decodeAttributes = (attributes: unknown) =>
    decode(batch({ ...span, attributes }));
  const baseline = decodeAttributes(undefined);
  expect(baseline).toEqual([expect.objectContaining({ name: "root" })]);
  for (const attributes of [
    null,
    [null],
    [kind("sensitive")],
    [kind("TOOL"), kind("LLM")],
    [
      {
        key: "openinference.span.kind",
        value: { stringValue: "LLM", intValue: "1" },
      },
    ],
    [{ key: "openinference.span.kind" }],
  ]) {
    expect(decodeAttributes(attributes)).toEqual(baseline);
  }
  const result = decodeAttributes([kind("LLM"), ...span.attributes]);
  expect(result).toEqual([expect.objectContaining({ kind: "LLM" })]);
  expect(JSON.stringify(result)).not.toMatch(/sensitive|attributes/);
});
