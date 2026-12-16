import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { compileDefinition } from "@eval/contracts/compile";
import { definition, task } from "@eval/contracts/example";
import {
  validateTask,
  validateAnnotation,
  errorsFor,
} from "@eval/contracts/review";
import Preview from "../apps/web/src/app/review/page";
import Review from "../apps/web/src/app/review/Review";

const compiled = compileDefinition(definition);
const answers = {
  supported: false,
  reason: "Contradiction",
  quality: 1,
  correction: "30 days",
};

it("renders a local preview and treats markup in both evidence and text as data", () => {
  expect(renderToStaticMarkup(<Preview />)).toContain("Retrieved evidence");
  const attack =
    '<img src="https://example.invalid/photo">[x](https://example.invalid) <script>alert(1)</script>';
  const html = renderToStaticMarkup(
    <Review
      definition={compiled}
      task={validateTask(compiled, {
        ...task,
        question: attack,
        evidence: [attack],
      })}
    />,
  );
  expect(html).not.toMatch(/<img|<script|href="https/);
  expect(html).toContain("&lt;img");
});

it("requires a complete task record, preserves JSON null and freezes the snapshot", () => {
  const source = { ...task, evidence: [null] };
  const snapshot = validateTask(compiled, source);
  expect(snapshot).toEqual(source);
  expect(Object.isFrozen(snapshot.evidence)).toBe(true);
  expect(Object.isFrozen(source.evidence)).toBe(false);
  for (const input of [
    null,
    5,
    [],
    {},
    { ...source, unknown: "bad" },
    { ...source, answer: 123 },
    { ...source, evidence: -0 },
  ])
    expect(() => validateTask(compiled, input)).toThrow();
});
it("validates all fields without coercion and enforces visibility", () => {
  for (const bad of [
    { supported: 0 },
    { reason: false },
    { reason: "Other" },
    { quality: "1" },
    { quality: 1.5 },
    { quality: 0 },
    { quality: 6 },
    { correction: false },
    { correction: "   " },
    { correction: "x".repeat(1001) },
    { supported: true },
    { extra: 1 },
  ])
    expect(() =>
      validateAnnotation(compiled, { ...answers, ...bad }),
    ).toThrow();
  expect(() => validateAnnotation(compiled, {})).toThrow();
  expect(validateAnnotation(compiled, answers)).toStrictEqual(answers);
  const valid = { supported: true, reason: "Complete", quality: 5 };
  expect(Object.isFrozen(validateAnnotation(compiled, valid))).toBe(true);
  expect(errorsFor(compiled, valid)).toEqual({});
  const optional = compileDefinition({
    ...definition,
    annotation: definition.annotation.map((f) =>
      f.type === "correction"
        ? {
            name: f.name,
            label: f.label,
            type: f.type,
            maxLength: 100,
            required: false,
          }
        : f,
    ),
  });
  expect(validateAnnotation(optional, valid)).toEqual(valid);
});

it("bounds nested JSON before previewing it", () => {
  expect(() =>
    validateTask(compiled, { ...task, answer: "a".repeat(1048576) }),
  ).toThrow("too large");
});
