import { describe, expect, it, vi } from "vitest";
import { decode } from "../otlp.js";
import { canonical, importDataset, type Json } from "./dataset.js";
import { evaluate, pairRuns } from "./experiment.js";

describe("lossless snapshots", () => {
  it("normalizes equivalent decimal literals including trailing zeroes", () => {
    const snapshot = (n: string) =>
      importDataset("demo", `{"id":"a","input":${n},"reference":0}`);
    expect(snapshot("10.000e-1")).toEqual(snapshot("1"));
    expect(snapshot("10.0001e-1").version).not.toBe(snapshot("1").version);
  });

  it("accepts repeated plain objects but rejects circular paths", () => {
    const shared: Record<string, Json> = Object.create(null);
    shared.x = 1;
    expect(canonical([shared, shared])).toBe('[{"x":1},{"x":1}]');
    shared.self = shared;
    expect(() => canonical(shared)).toThrow(TypeError);
  });

  it("rejects getters without invoking them", () => {
    const getter = vi.fn(() => 42);
    const input = Object.defineProperty({}, "score", {
      enumerable: true,
      get: getter,
    });
    expect(() => canonical(input)).toThrow(TypeError);
    expect(getter).not.toHaveBeenCalled();
  });

  it("rejects hidden metadata, inherited values and sparse arrays even when extra keys mask the hole", () => {
    const sparse = new Array<Json>(1);
    const substituted = Object.assign(new Array<Json>(1), { extra: 0 });
    for (const value of [
      Object.defineProperty({}, "hidden", { value: 1 }),
      Object.create({ inherited: true }),
      sparse,
      substituted,
    ]) {
      expect(() => canonical(value)).toThrow(TypeError);
    }
  });
});

it("rejects equal-length run results with a substituted item ID", async () => {
  const dataset = importDataset("demo", '{"id":"a","input":0,"reference":0}');
  const left = await evaluate(
    {
      projectId: "demo",
      experimentId: "exp",
      runId: "left",
      variantId: "baseline",
      variantVersion: "1",
      parameters: null,
    },
    dataset,
    async () => 0,
  );
  const result = left.results[0];
  const right = {
    ...left,
    runId: "right",
    results: [{ ...result, item: { ...result.item, id: "b" } }],
  };
  expect(() => pairRuns(left, right)).toThrow("Mismatched or duplicate items");
});

describe("OTLP protocol boundaries", () => {
  const span = {
    traceId: "a".repeat(32),
    spanId: "b".repeat(16),
    name: "synthetic",
    startTimeUnixNano: 0,
    endTimeUnixNano: "18446744073709551615",
  };
  const group = { scopeSpans: [{ spans: [span] }] };
  it("allows omitted repeated fields and retains spans from populated siblings", () => {
    expect(decode({})).toEqual([]);
    expect(
      decode({ resourceSpans: [{}, { scopeSpans: [{}] }, group] }),
    ).toEqual([
      {
        ...span,
        startTimeUnixNano: "0",
        service: "unknown_service",
        status: 0,
      },
    ]);
  });
  it("rejects timestamps beyond uint64 and self-parented spans", () => {
    for (const change of [
      { endTimeUnixNano: "18446744073709551616" },
      { parentSpanId: span.spanId },
    ]) {
      expect(
        decode({
          resourceSpans: [
            { scopeSpans: [{ spans: [{ ...span, ...change }] }] },
          ],
        }),
      ).toBe(400);
    }
  });
  it("rejects the entire export if one resource has an invalid service label", () => {
    const resource = {
      attributes: [
        { key: "service.name", value: { stringValue: "broken\0name" } },
      ],
    };
    expect(decode({ resourceSpans: [group, { ...group, resource }] })).toBe(
      400,
    );
  });
});
