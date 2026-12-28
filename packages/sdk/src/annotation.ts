import { compileDefinition } from "@eval/contracts/compile";
import {
  validateTask,
  type Compiled,
  type Definition,
  type Field,
  type Task,
  type Widget,
} from "@eval/contracts/review";

export type AnnotationUI = Compiled;
export type AnnotationField = Field;

/** Compose registered display widgets and controls without embedding browser code. */
export const annotation = {
  stack: (...children: Widget[]): Widget => ({ type: "stack", children }),
  columns: (...children: Widget[]): Widget => ({ type: "columns", children }),
  markdown: (source: string, label: string): Widget => ({
    type: "markdown",
    source,
    label,
  }),
  json: (source: string, label: string): Widget => ({
    type: "json",
    source,
    label,
  }),
  control: ({ type, name }: Field): Widget => ({ type, name }),
};

/** Validate bindings and freeze a snapshot with independent content versions. */
export function defineAnnotationUI(definition: Definition): AnnotationUI {
  return compileDefinition(definition);
}

/** Supply the store with raw schemas so it computes its own versions at assignment. */
export function prepareAnnotationTask(
  ui: AnnotationUI,
  data: Task,
): { definition: Definition; task: Task } {
  const { task, layout, annotation } = ui;
  return {
    definition: { task, layout, annotation },
    task: validateTask(ui, data),
  };
}

const preference: Field = {
  type: "category",
  name: "preference",
  label: "Which answer is better?",
  required: true,
  choices: ["Left", "Right", "Tie", "Neither"],
};
const reason: Field = {
  type: "correction",
  name: "reason",
  label: "Explain your choice",
  required: true,
  maxLength: 2000,
};

export const comparisonReviewUI = defineAnnotationUI({
  task: [
    { name: "input", type: "json" },
    { name: "left", type: "json" },
    { name: "right", type: "json" },
  ],
  layout: annotation.stack(
    annotation.json("input", "Input"),
    annotation.columns(
      annotation.json("left", "Left answer"),
      annotation.json("right", "Right answer"),
    ),
    annotation.control(preference),
    annotation.control(reason),
  ),
  annotation: [preference, reason],
});
