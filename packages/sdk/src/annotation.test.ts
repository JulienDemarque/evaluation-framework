import { expect, it } from "vitest";
import { validateAnnotation } from "@eval/contracts/review";
import {
  annotation as ui,
  comparisonReviewUI,
  defineAnnotationUI,
  prepareAnnotationTask,
  type AnnotationField,
} from "./index.js";

const rating: AnnotationField = {
  type: "rating",
  name: "clarity",
  label: "How clear is the answer?",
  required: true,
  scale: 5,
};
const definition = {
  task: [{ name: "answer", type: "text" as const }],
  layout: ui.stack(ui.markdown("answer", "Response"), ui.control(rating)),
  annotation: [rating],
};

it("keeps layout changes independent of evidence and answer schemas", () => {
  const form = defineAnnotationUI(definition);
  const revised = defineAnnotationUI({
    ...definition,
    layout: ui.columns(ui.markdown("answer", "Response"), ui.control(rating)),
  });
  expect(revised.versions.layout).not.toBe(form.versions.layout);
  expect(revised.versions.annotation).toBe(form.versions.annotation);
  expect(revised.versions.task).toBe(form.versions.task);
  expect(Object.isFrozen(form.annotation[0])).toBe(true);
  expect(validateAnnotation(form, { clarity: 4 })).toEqual({ clarity: 4 });
  expect(() => validateAnnotation(form, { clarity: 6 })).toThrow();
});

it("rejects unknown widgets, executable props and invalid bindings", () => {
  for (const layout of [
    { type: "iframe" },
    { ...definition.layout, onClick: "alert(1)" },
    ui.markdown("answer.path", "Response"),
    ui.json("answer", "Wrong source type"),
    ui.control({ ...rating, name: "unknown" }),
    ui.stack(ui.control(rating), ui.control(rating)),
  ]) {
    expect(() =>
      defineAnnotationUI({ ...definition, layout } as typeof definition),
    ).toThrow();
  }
});

it("prepares bounded independent evidence with no version claims or extra fields", () => {
  const data = { input: "Returns?", left: { days: 14 }, right: null };
  const { task, definition } = prepareAnnotationTask(comparisonReviewUI, data);
  expect(task).toEqual(data);
  data.left.days = 30;
  expect(task.left).toEqual({ days: 14 });
  expect(definition).not.toHaveProperty("versions");
  expect(defineAnnotationUI(definition)).toEqual(comparisonReviewUI);
  expect(() =>
    prepareAnnotationTask(comparisonReviewUI, { ...data, score: 0 }),
  ).toThrow();
  expect(() =>
    prepareAnnotationTask(comparisonReviewUI, { input: "Missing answers" }),
  ).toThrow();
  const vote = { preference: "Neither", reason: "No policy cited" };
  expect(validateAnnotation(comparisonReviewUI, vote)).toEqual(vote);
  expect(() =>
    validateAnnotation(comparisonReviewUI, { preference: "Left" }),
  ).toThrow();
});
