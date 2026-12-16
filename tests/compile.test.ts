import { it, expect } from "vitest";
import { compileDefinition } from "@eval/contracts/compile";
const field = {
  name: "ok",
  type: "boolean",
  label: "Supported?",
  required: true,
};
const correction = {
  name: "fix",
  type: "correction",
  label: "Fix",
  required: true,
  maxLength: 250,
  when: { field: "ok", equals: false },
};
const category = {
  name: "kind",
  type: "category",
  label: "Kind",
  required: true,
  choices: ["A", "B"],
};
const rating = {
  name: "quality",
  type: "rating",
  label: "Quality",
  required: true,
  scale: 5,
};
const annotation = [field, category, rating, correction];
const task = [
  { name: "question", type: "text" },
  { name: "facts", type: "json" },
];
const text = { type: "markdown", source: "question", label: "Question" };
const children = [
  text,
  { type: "json", source: "facts", label: "Evidence" },
  ...annotation.map(({ type, name }) => ({ type, name })),
];
const layout = { type: "columns", children };
const sample = { task, layout, annotation };
it("pins independent immutable schemas without mutating the caller", () => {
  const compiled = compileDefinition(sample);
  for (const hash of Object.values(compiled.versions))
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  expect(Object.isFrozen(compiled)).toBe(true);
  expect(Object.isFrozen(compiled.annotation[3])).toBe(true);
  expect(Object.isFrozen(compiled.versions)).toBe(true);
  expect(Object.isFrozen(compiled.task[0])).toBe(true);
  expect(Object.isFrozen(compiled.layout)).toBe(true);
  expect(Object.isFrozen(task)).toBe(false);
  expect(
    compileDefinition({
      annotation,
      task,
      layout: { children, type: "columns" },
    }),
  ).toEqual(compiled);
  const changed = compileDefinition({
    ...sample,
    layout: { ...layout, type: "stack" },
  });
  expect(changed.versions.layout).not.toBe(compiled.versions.layout);
  expect(changed.versions.annotation).toBe(compiled.versions.annotation);
  expect(changed.versions.task).toBe(compiled.versions.task);
});
it("rejects invalid fields, unsafe keys and unsupported conditions", () => {
  for (const bad of [
    { ...field, name: "prototype" },
    { ...field, name: "constructor" },
    { ...field, name: "__proto__" },
    { ...field, required: false },
    { ...field, when: correction.when },
    { ...correction, when: { field: "missing", equals: true } },
    { ...correction, when: { field: "quality", equals: true } },
    { ...category, choices: ["A", "A"] },
    { ...category, choices: [" A", "B"] },
    { ...rating, scale: 11 },
    { ...correction, maxLength: 0 },
  ]) {
    expect(() =>
      compileDefinition({
        ...sample,
        annotation: annotation.map((f) => (f.type === bad.type ? bad : f)),
      }),
    ).toThrow();
  }
  expect(() =>
    compileDefinition({ ...sample, annotation: [...annotation, field] }),
  ).toThrow("Duplicate");
  expect(() =>
    compileDefinition({ ...sample, task: [...task, task[0]] }),
  ).toThrow("Duplicate");
});
it("enforces strict bindings and registry props", () => {
  for (const extra of [
    { type: "html" },
    { ...text, href: "https://example.invalid" },
    { ...text, source: "facts" },
    { ...text, source: "missing" },
    { ...text, source: "task.question" },
    children[2],
    { type: "rating", name: "ok" },
  ]) {
    expect(() =>
      compileDefinition({
        ...sample,
        layout: { ...layout, children: [extra, ...children] },
      }),
    ).toThrow();
  }
  expect(() => compileDefinition({ ...sample, layout: text })).toThrow(
    "Unbound",
  );
});
it("limits depth, expansion and lossy input", () => {
  let nested: unknown = layout;
  for (let i = 0; i < 8; i++) nested = { type: "stack", children: [nested] };
  expect(() => compileDefinition({ ...sample, layout: nested })).toThrow(
    "Layout",
  );
  expect(() =>
    compileDefinition({
      ...sample,
      layout: { ...layout, children: Array(128).fill(text) },
    }),
  ).toThrow("Layout");
  expect(() => compileDefinition(Array(16384).fill(null))).toThrow("too large");
  const cyclic: unknown[] = [];
  cyclic.push(cyclic);
  expect(() => compileDefinition(cyclic)).toThrow("too large");
  expect(() => compileDefinition({ ...sample, extra: undefined })).toThrow(
    "lossless",
  );
});

it("rejects forms that can exceed the aggregate limit after JSON escaping", () => {
  const build = (count: number) => {
    const fields = Array.from({ length: count }, (_, i) => ({
      name: "answer" + i,
      type: "correction",
      label: "Reason",
      required: true,
      maxLength: 10000,
    }));
    return {
      task,
      annotation: fields,
      layout: {
        type: "stack",
        children: fields.map(({ name, type }) => ({ name, type })),
      },
    };
  };
  expect(() => compileDefinition(build(54))).toThrow("Annotation capacity");
  expect(() => compileDefinition(build(18))).toThrow("Annotation capacity");
  expect(compileDefinition(build(17)).annotation).toHaveLength(17);
});
