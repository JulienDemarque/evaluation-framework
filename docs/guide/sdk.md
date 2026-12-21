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

### Check a candidate in CI

Use an explicit policy to decide whether a candidate may advance. From the repository root, try the synthetic policy in `examples/gate.ts`.

```sh
node --import tsx examples/gate.ts > gate-report.json
```

The default run has four examples, three repetitions, two evaluators and no regressions. Read the JSON field `status` and check the exit code in your CI job. The command supports two additional scenarios for testing failure handling.

- **0 · pass** — all required pairs are complete, the minimum sample size is met and every metric stays within both limits.
- **1 · fail** — try `node --import tsx examples/gate.ts regress`. One fix masks one regression in the average. The example policy allows zero regressions. Use the dashboard to inspect affected examples before revising the candidate.
- **2 · insufficient or invalid** — try `node --import tsx examples/gate.ts missing`. A task failed, leaving three of four pairs. Restore missing evidence or correct incompatible versions before rerunning. Do not allow these runs to advance.

In your own TypeScript program, import `createQualityGate` from `@eval/sdk`. Call it with a policy before starting either task. The returned function accepts the dataset, baseline result and candidate result in that order. Save its JSON report and assign `process.exitCode = report.exitCode`. Invalid policies or mismatched experiments throw. Handle errors as a blocking exit and keep exception details out of public logs.

Pin the policy version, dataset ID and version, both task versions, repetitions and minimum example count. Each required evaluator rule pins the ID, version, range and direction. Set `maxMeanDrop` in score units and `maxRegressions` in whole examples. Both limits are inclusive. A lower-is-better score gets worse when it increases.

The check uses observed paired averages. The pointwise confidence intervals provide context. Passing does not establish statistical superiority or authorize deployment. The report omits examples, model outputs, task parameters and trace IDs. Use public-safe evaluator names and version labels because those appear in the report.
