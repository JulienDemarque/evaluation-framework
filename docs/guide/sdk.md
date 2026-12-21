## TypeScript SDK

After [setup](README.md), run the example from the repository root. The SDK is a local npm workspace package named `@eval/sdk`. It runs without an API server, credentials or a model provider.

```sh
node --import tsx examples/experiment.ts
```

The example prints a JSON manifest and 12 executions. Four examples run three times each. Every execution has a distinct trace ID and two scores, for a total of 24 scores. The first **returns** prediction says 14 days. Its exact-match score is 0 and its answered score is 1. A **pickup** prediction of JSON null matches its null reference, so these scores reverse.

### Define an experiment

Run `node --import tsx examples/quickstart.ts` from the repository root. The complete example follows.

```ts
import { ExperimentClient, importDataset } from "@eval/sdk";

const dataset = importDataset(
  "support",
  '{"id":"returns","input":"Return window?","reference":"30 days"}',
);
const client = new ExperimentClient();
const result = await client.runExperiment({
  name: "Returns policy",
  dataset,
  taskVersion: "policy-v1",
  repetitions: 3,
  task: ({ repetition }) => (repetition === 1 ? "14 days" : "30 days"),
  evaluators: [
    {
      id: "exact",
      version: "1",
      direction: "higher",
      min: 0,
      max: 1,
      evaluate: ({ output, reference }) => Number(output === reference),
    },
  ],
});

globalThis.console.log(
  JSON.stringify(result.executions.map((row) => row.scores[0].score)),
);
```

Expect `[0,1,1]`. Change the task to always return 30 days and update `taskVersion`. You should now see three ones.

- **Dataset** — pass newline-delimited JSON with a unique string `id`, an `input` and a `reference` on each line. Keep IDs stable across variants. Different row contents or order create a different snapshot.
- **Task** — your synchronous or asynchronous function runs once per example and repetition. It receives `input`, `exampleId`, `repetition` starting at 1, `parameters` and an OpenTelemetry `context`. Return a JSON value. Pass a configured tracer to `new ExperimentClient(tracer)` to export spans.
- **Evaluator** — each scoring callback also receives the output and reference. Declare an ID, version, numeric range and whether higher or lower is better. Change the version when the scoring rule changes.
- **Failures** — a thrown task produces `task_failed` for its evaluators. A thrown evaluator produces `evaluator_failed`. A score outside the declared range produces `invalid_score`. These missing scores differ from a valid zero.

### Compare two results

Keep the first result and run the revised task against the same dataset with the same repetition count. Import `compareExperiments` from `@eval/sdk` and call `compareExperiments(dataset, baseline, candidate)` with both results. Inspect each entry of `evaluations` for compatibility, paired counts, the difference and the interval or reason it is unavailable. The one-example snippet has too few pairs for an interval.

For an explicitly chosen family of binary evaluators, `testBinaryEvaluators(dataset, baseline, candidate, ["exact"])` uses one majority vote per example with an odd repetition count. This measures change in majority pass rates. The regular comparison measures change in mean scores across repetitions.

### Where results go

The result stays in the caller. The default tracer does not send spans anywhere. To put synthetic results into the [experiment dashboard](app.md), a trusted application must save the dataset and completed results in its project store and enable dashboard reads. See `examples/comparison.ts` for the demo implementation. The pilot has no remote SDK upload endpoint.
