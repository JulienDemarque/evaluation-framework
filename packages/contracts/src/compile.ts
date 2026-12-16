import { createHash } from "node:crypto";
import { z } from "zod";
import { canonical } from "@eval/contracts/json";
import {
  reviewSnapshot,
  reviewLimit,
  type Compiled,
  type Widget,
} from "@eval/contracts/review";

const name = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/)
  .refine((s) => s !== "prototype" && !Object.hasOwn(Object.prototype, s));
const label = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => s.trim() === s);
const common = { name, label, required: z.boolean() };
const field = z.discriminatedUnion("type", [
  z.strictObject({ ...common, type: z.literal("boolean") }),
  z.strictObject({
    ...common,
    type: z.literal("category"),
    choices: z
      .array(label)
      .min(2)
      .max(64)
      .refine((values) => new Set(values).size === values.length),
  }),
  z.strictObject({
    ...common,
    type: z.literal("rating"),
    scale: z.int().min(2).max(10),
  }),
  z.strictObject({
    ...common,
    type: z.literal("correction"),
    maxLength: z.int().min(1).max(10000),
    when: z.strictObject({ field: name, equals: z.boolean() }).optional(),
  }),
]);
const definition = z.strictObject({
  task: z
    .array(z.strictObject({ name, type: z.enum(["text", "json"]) }))
    .min(1)
    .max(64),
  annotation: z.array(field).min(1).max(64),
  layout: z.unknown(),
});
const widget = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.enum(["columns", "stack"]),
    children: z.array(z.unknown()).min(1).max(128),
  }),
  z.strictObject({ type: z.enum(["markdown", "json"]), source: name, label }),
  z.strictObject({
    type: z.enum(["boolean", "category", "rating", "correction"]),
    name,
  }),
]);

function index<T extends { name: string }>(fields: T[]) {
  const map = new Map(fields.map((f) => [f.name, f]));
  if (map.size !== fields.length) throw Error("Duplicate field");
  return map;
}

export function compileDefinition(value: unknown): Compiled {
  const parsed = definition.parse(reviewSnapshot(value));
  const { task, annotation } = parsed;
  const sources = index(task);
  const controls = index(annotation);
  // Include braces, separators, keys and quotes. A UTF-16 code unit
  // may require six JSON characters. Count even optional fields.
  let capacity = 2;
  for (const f of annotation) {
    const valueSize =
      f.type === "correction"
        ? 2 + 6 * f.maxLength
        : f.type === "category"
          ? Math.max(...f.choices.map((c) => JSON.stringify(c).length))
          : 5;
    capacity += f.name.length + 4 + valueSize;
    if (capacity > reviewLimit)
      throw Error("Annotation capacity exceeds review limit");
    if (f.type === "correction" && f.when) {
      const dependency = controls.get(f.when.field);
      if (dependency?.type !== "boolean" || !dependency.required)
        throw Error("Expected required boolean condition");
    }
  }
  let nodes = 0;
  function visit(raw: unknown, depth: number): Widget {
    if (++nodes > 128 || depth > 8) throw Error("Layout exceeds limits");
    const node = widget.parse(raw);
    if ("children" in node)
      return {
        ...node,
        children: node.children.map((child) => visit(child, depth + 1)),
      };
    if ("source" in node) {
      const expected = node.type === "markdown" ? "text" : "json";
      if (sources.get(node.source)?.type !== expected)
        throw Error("Invalid source binding");
    } else {
      if (controls.get(node.name)?.type !== node.type)
        throw Error("Invalid annotation binding");
      controls.delete(node.name);
    }
    return node;
  }
  const layout = visit(parsed.layout, 1);
  if (controls.size) throw Error("Unbound annotation");
  const schemas = { task, layout, annotation };
  function version(kind: keyof typeof schemas) {
    return createHash("sha256")
      .update(canonical({ format: 1, kind, schema: schemas[kind] }))
      .digest("hex");
  }
  const versions = {
    task: version("task"),
    layout: version("layout"),
    annotation: version("annotation"),
  };
  return JSON.parse(JSON.stringify({ ...schemas, versions }), (_, v) =>
    Object.freeze(v),
  );
}
