## Design an annotation UI with the SDK

Use the TypeScript SDK to choose which evidence reviewers see, arrange it in columns or stacks and define structured answers. This follows the separation of objects, controls and layout in [Label Studio](https://labelstud.io/guide/setup.html). The SDK uses TypeScript and registered widgets. It cannot import Label Studio XML or run custom browser scripts.

### Add a confidence rating to a comparison

After [setup](README.md), save this example as `annotation-demo.ts` at the repository root. Run `node --import tsx annotation-demo.ts`.

```ts
import {
  annotation as ui,
  comparisonReviewUI,
  defineAnnotationUI,
  prepareAnnotationTask,
  type AnnotationField,
} from "@eval/sdk";

const confidence: AnnotationField = {
  type: "rating",
  name: "confidence",
  label: "How confident are you?",
  required: true,
  scale: 5,
};

const form = defineAnnotationUI({
  task: comparisonReviewUI.task,
  layout: ui.stack(comparisonReviewUI.layout, ui.control(confidence)),
  annotation: [...comparisonReviewUI.annotation, confidence],
});

const sample = prepareAnnotationTask(form, {
  input: "When can I return an order?",
  left: "Within 14 days.",
  right: "Within 30 days.",
});

console.log(form.versions, sample.task);
```

Expect three version hashes and the synthetic input and answers. This local check validates a task without creating an assignment. The preset displays the input above two answers and asks for a preference and an explanation. The new form also requires a rating from 1 to 5. A submitted answer could be `{"preference":"Right","reason":"Matches the standard policy.","confidence":4}`.

### Arrange your own evidence

Append this code to build a second form. It changes the evidence labels and puts confidence before the explanation.

```ts
const revised = defineAnnotationUI({
  task: form.task,
  annotation: form.annotation,
  layout: ui.stack(
    ui.json("input", "Customer question"),
    ui.columns(ui.json("left", "Left reply"), ui.json("right", "Right reply")),
    ui.control(comparisonReviewUI.annotation[0]),
    ui.control(confidence),
    ui.control(comparisonReviewUI.annotation[1]),
  ),
});
console.log(revised.versions);
```

- **Task** declares the exact source names and their types. Comparison dispatch supplies `input`, `left` and `right` as JSON. Use `ui.json` for those values. Other tasks can bind a text source with `ui.markdown`.
- **Layout** controls reading order. Columns stack on narrow screens. Bind each field exactly once with `ui.control`. Unknown widgets, undeclared sources and mismatched field types fail compilation.
- **Annotation** defines the answer keys, labels and validation rules. Replace the preset fields and matching controls for a different rubric. Choose `boolean`, `category` with distinct `choices`, `rating` with a `scale` from 2 to 10, or `correction` with a `maxLength` up to 10,000. A correction can use `when: { field: "accepted", equals: false }` if the form also includes a required boolean named `accepted`.

The SDK freezes the compiled form. Rearranging widgets changes the layout version while keeping the task and annotation versions. Changing a rating scale changes the answer schema. Keep the versions with each decision so later edits cannot change the rubric for an existing task.

### Use the form in the inbox

In the trusted server setup, pass the compiled `form` to the `dispatch` option of `buildApp`. The following example assumes an initialized store, project keys, reviewer configuration and a separate dispatch secret. Use three distinct actors registered for this project. Keep secrets out of the form and browser source.

```ts
const app = buildApp({
  store,
  keys,
  dashboard: store.dashboard,
  reviewerKeys,
  dispatch: {
    project,
    key: dispatchKey,
    reviewers: ["alice", "bob"],
    adjudicator: "judge",
    ui: form,
    assign: store.reviews.assignPair,
  },
});
```

Use a project read key and the separate dispatch key to send a pair from the experiment comparison and open the assigned [annotation inbox](http://127.0.0.1:3000/inbox). The server assigns left and right positions, so either answer may be the baseline. Confirm the new rating appears. Leave it empty to see validation, then choose a rating and submit. Use the [review guide](review.md) to exercise independent reviews and adjudication. Only send synthetic evidence that all recipients may see. A hidden field in the layout does not redact the underlying task.
