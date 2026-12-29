import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonical, exportDataset, importDataset } from "./dataset.js";

const first = '{"id":"b","input":{"a":1,"z":[false,null]},"reference":"yes"}';
const second = '{"id":"a","input":0,"reference":null}';
const jsonl = `${first}\n${second}\n`;

describe("dataset snapshots", () => {
  it("normalizes exact negative exponents without changing numeric-looking strings", () => {
    const raw = '{"id":"a","input":-1.25e-1,"reference":"-1.25e-1"}';
    expect(exportDataset(importDataset("demo", raw))).toBe(
      '{"id":"a","input":-0.125,"reference":"-1.25e-1"}\n',
    );
  });

  it("hashes canonical UTF-8 rows and round-trips IDs in source order", () => {
    const raw = `{"reference":"yes", "input":{"z":[false,null],"a":1}, "id":"b"}\r\n${second}`;
    const snapshot = importDataset("demo", raw);
    expect(snapshot.datasetId).toBe("demo");
    expect(snapshot.items.map((item) => item.id)).toEqual(["b", "a"]);
    expect(exportDataset(snapshot)).toBe(jsonl);
    expect(snapshot.version).toBe(
      createHash("sha256").update(jsonl).digest("hex"),
    );
    expect(importDataset("demo", exportDataset(snapshot))).toEqual(snapshot);
    expect(importDataset("copy", jsonl).version).toBe(snapshot.version);
  });

  it("includes row order, pairing IDs, inputs and references in the version", () => {
    const original = importDataset("demo", jsonl);
    for (const changed of [
      `${second}\n${first}`,
      jsonl.replace('"b"', '"c"'),
      jsonl.replace("false", "true"),
      jsonl.replace("yes", "no"),
    ]) {
      expect(importDataset("demo", changed).version).not.toBe(original.version);
    }
    expect(exportDataset(original)).toBe(jsonl);
  });

  it("freezes the snapshot, rows, and nested values on both sides of a pair", () => {
    const snapshot = importDataset(
      "demo",
      '{"id":"a","input":{"x":[1]},"reference":[{"y":2}]}',
    );
    const row = snapshot.items[0];
    const input = row.input as { x: number[] };
    const reference = row.reference as { y: number }[];
    for (const value of [
      snapshot,
      snapshot.items,
      row,
      input,
      input.x,
      reference,
      reference[0],
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
    expect(() => input.x.push(3)).toThrow(TypeError);
    expect(() => {
      reference[0].y = 4;
    }).toThrow(TypeError);
  });

  it("preserves prototype-like keys as ordinary JSON data", () => {
    const raw =
      '{"id":"constructor","input":{"prototype":1,"__proto__":{"marker":true},"constructor":false},"reference":null}';
    const snapshot = importDataset("demo", raw);
    const input = snapshot.items[0].input;
    expect(canonical(input)).toBe(
      '{"__proto__":{"marker":true},"constructor":false,"prototype":1}',
    );
    expect(Object.hasOwn(input as object, "__proto__")).toBe(true);
    expect(Reflect.has(input as object, "marker")).toBe(false);
    expect(JSON.parse(exportDataset(snapshot))).toStrictEqual(JSON.parse(raw));
  });

  it.each(["", " ", " demo", "demo "])(
    "rejects invalid dataset ID %j",
    (id) => {
      expect(() => importDataset(id, first)).toThrow();
    },
  );

  it.each([
    ["empty", ""],
    ["whitespace only", "  \n"],
    ["blank row", `${first}\n\n${second}`],
    ["truncated second row", `${first}\n{`],
    ["duplicate pairing ID", `${first}\n${second.replace('"a"', '"b"')}`],
    ["array", "[]"],
    ["null", "null"],
    ["missing input", '{"id":"a","reference":false}'],
    ["missing reference", '{"id":"a","input":false}'],
    ["extra field", '{"id":"a","input":0,"reference":null,"extra":1}'],
    ["numeric ID", second.replace('"a"', "1")],
    ["empty ID", second.replace('"a"', '""')],
    ["padded ID", second.replace('"a"', '" a "')],
    ["duplicate nested key", second.replace("0", '{"x":1,"x":2}')],
    ["unsafe integer", second.replace("0", "9007199254740993")],
    ["lossy decimal", second.replace("0", "0.10000000000000001")],
    ["overflow", second.replace("0", "1e999")],
    ["negative zero", second.replace("0", "-0")],
  ])("rejects %s without accepting a partial snapshot", (_, raw) => {
    expect(() => importDataset("demo", raw)).toThrow();
  });
});
it("normalizes insignificant trailing decimal zeroes before hashing", () => {
  const raw = '{"id":"x","input":10.00,"reference":100}';
  expect(importDataset("cases", raw).version).toBe(
    importDataset("cases", raw.replace("10.00", "1e1")).version,
  );
});
