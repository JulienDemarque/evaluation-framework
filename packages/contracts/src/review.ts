import { canonical, type Json } from "@eval/contracts/json";
export type Field = { name: string; label: string; required: boolean } & (
  | { type: "boolean" }
  | { type: "category"; choices: string[] }
  | { type: "rating"; scale: number }
  | {
      type: "correction";
      maxLength: number;
      when?: { field: string; equals: boolean };
    }
);
export type Widget =
  | { type: "columns" | "stack"; children: Widget[] }
  | { type: "markdown" | "json"; source: string; label: string }
  | { type: Field["type"]; name: string };
export type Definition = {
  task: { name: string; type: "text" | "json" }[];
  layout: Widget;
  annotation: Field[];
};
export type Compiled = Definition & {
  versions: Record<keyof Definition, string>;
};
export type Answers = Record<string, string | number | boolean>;
export type Task = Record<string, Json>;

// Bound recursive work before canonicalization, including shared subtrees.
// Never invoke getters. canonical rejects accessors and other lossy values.
export const reviewLimit = 1_048_576;
export function reviewSnapshot(value: unknown) {
  let remaining = 16384;
  function check(v: unknown, depth: number) {
    if (--remaining < 0 || depth > 20) throw Error("Review data too large");
    if (v !== null && typeof v === "object") {
      for (const key of Object.keys(v))
        check(Object.getOwnPropertyDescriptor(v, key)!.value, depth + 1);
    }
  }
  check(value, 0);
  const text = canonical(value as Json);
  if (text.length > reviewLimit) throw Error("Review data too large");
  return JSON.parse(text, (_, v) => Object.freeze(v));
}

export function visible(field: Field, answers: Answers) {
  return (
    field.type !== "correction" ||
    !field.when ||
    answers[field.when.field] === field.when.equals
  );
}

function invalid(field: Field, value: unknown): boolean {
  switch (field.type) {
    case "boolean":
      return typeof value !== "boolean";
    case "category":
      return typeof value !== "string" || !field.choices.includes(value);
    case "rating":
      return (
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > field.scale
      );
    case "correction":
      return (
        typeof value !== "string" ||
        !value.trim() ||
        value.length > field.maxLength
      );
  }
}

// Field errors are for the renderer. Validate the entire payload again at any write boundary.
export function errorsFor(
  definition: Compiled,
  answers: Answers,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of definition.annotation) {
    const present = Object.hasOwn(answers, field.name);
    if (!visible(field, answers)) {
      if (present) errors[field.name] = "Remove this hidden answer.";
    } else if (!present) {
      if (field.required) errors[field.name] = "An answer is required.";
    } else if (invalid(field, answers[field.name]))
      errors[field.name] = "Enter a valid answer.";
  }
  return errors;
}

function snapshot(value: unknown, fields: { name: string }[]) {
  const parsed = reviewSnapshot(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw Error("Expected a record");
  const allowed = new Set(fields.map((f) => f.name));
  if (Object.keys(parsed).some((key) => !allowed.has(key)))
    throw Error("Unknown field");
  return parsed;
}

export function validateTask(definition: Compiled, value: unknown): Task {
  const task: Task = snapshot(value, definition.task);
  for (const field of definition.task) {
    if (
      !Object.hasOwn(task, field.name) ||
      (field.type === "text" && typeof task[field.name] !== "string")
    )
      throw Error("Invalid task field");
  }
  return task;
}

export function validateAnnotation(
  definition: Compiled,
  value: unknown,
): Answers {
  const answers: Answers = snapshot(value, definition.annotation);
  if (Object.keys(errorsFor(definition, answers)).length)
    throw Error("Invalid annotation");
  return answers;
}
