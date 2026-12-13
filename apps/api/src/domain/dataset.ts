import { createHash } from "node:crypto";

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

export interface Item {
  readonly id: string;
  readonly input: Json;
  readonly reference: Json;
}

export interface Dataset {
  readonly datasetId: string;
  readonly version: string;
  readonly items: readonly Item[];
}

function invalid(): never {
  throw new TypeError("Expected lossless JSON");
}

// Serialize directly: JSON.stringify on a sorted object still reorders integer keys.
export function canonical(value: Json): string {
  const path = new Set<object>();
  function encode(v: Json): string {
    if (v === null || typeof v === "boolean" || typeof v === "string")
      return JSON.stringify(v);
    if (typeof v === "number") {
      if (
        !Number.isFinite(v) ||
        Object.is(v, -0) ||
        (Number.isInteger(v) && !Number.isSafeInteger(v))
      )
        invalid();
      return JSON.stringify(v);
    }
    if (typeof v !== "object" || path.has(v)) invalid();
    path.add(v);
    const array = Array.isArray(v);
    const prototype = Object.getPrototypeOf(v);
    if (
      array
        ? prototype !== Array.prototype
        : prototype !== Object.prototype && prototype !== null
    )
      invalid();
    const keys = Object.keys(v);
    if (Reflect.ownKeys(v).length !== keys.length + Number(array)) invalid();
    if (array && keys.length !== v.length) invalid();
    const entries = (array ? keys : keys.sort()).map((key, index) => {
      if (array && key !== String(index)) invalid();
      const descriptor = Object.getOwnPropertyDescriptor(v, key);
      if (!descriptor || !("value" in descriptor)) invalid();
      const text = encode(descriptor.value);
      return array ? text : JSON.stringify(key) + ":" + text;
    });
    path.delete(v);
    return array
      ? "[" + entries.join(",") + "]"
      : "{" + entries.join(",") + "}";
  }
  return encode(value);
}

function validId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id === id.trim();
}

// Compare decimal values independent of notation, before rounding can alias
// two different input literals to the same snapshot.
function decimal(token: string) {
  const [mantissa, exponent = "0"] = token.split(/[eE]/);
  const [integer, fraction = ""] = mantissa.split(".");
  const digits = (integer + fraction).replace(/^-?0*/, "");
  if (!digits) return "0";
  let end = digits.length;
  while (digits[end - 1] === "0") end--;
  const significant = digits.slice(0, end);
  return (
    significant +
    "e" +
    (Number(exponent) - fraction.length + digits.length - significant.length)
  );
}

function parseItem(line: string): Item {
  let parsedKeys = 0;
  const item = JSON.parse(line, (_key, value) => {
    if (value && typeof value === "object") {
      if (!Array.isArray(value)) parsedKeys += Object.keys(value).length;
      Object.freeze(value);
    }
    return value;
  });
  if (
    !item ||
    !Object.hasOwn(item, "id") ||
    !validId(item.id) ||
    Object.keys(item).length !== 3 ||
    !Object.hasOwn(item, "input") ||
    !Object.hasOwn(item, "reference")
  )
    invalid();

  // JSON.parse collapses duplicate properties. Count original keys and check
  // numeric literals outside strings on the already syntax-checked row.
  let sourceKeys = 0;
  const tokens = /"(?:[^"\\]|\\.)*"\s*:?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  for (const [token] of line.matchAll(tokens)) {
    if (token.startsWith('"')) {
      if (token.endsWith(":")) sourceKeys++;
    } else if (decimal(token) !== decimal(String(Number(token)))) invalid();
  }
  if (sourceKeys !== parsedKeys) invalid();
  return item;
}

function serialize(item: Item) {
  return (
    canonical({ id: item.id, input: item.input, reference: item.reference }) +
    "\n"
  );
}

export function importDataset(datasetId: string, jsonl: string): Dataset {
  if (!validId(datasetId)) throw new TypeError("Invalid dataset ID");
  const lines = jsonl.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  if (!lines.length) throw new TypeError("Dataset is empty");
  const seen = new Set<string>();
  const hash = createHash("sha256");
  const items = lines.map((line, index) => {
    try {
      const item = parseItem(line);
      if (seen.has(item.id)) invalid();
      seen.add(item.id);
      hash.update(serialize(item));
      return item;
    } catch {
      throw new TypeError(
        `Invalid or duplicate dataset item on line ${index + 1}`,
      );
    }
  });
  return Object.freeze({
    datasetId,
    version: hash.digest("hex"),
    items: Object.freeze(items),
  });
}

export function exportDataset(dataset: Dataset): string {
  return dataset.items.map(serialize).join("");
}
