# User-defined experiments

**Proposal · 17 December 2026.** The user runs a task in their application or CI. The dashboard lists experiments for a dataset snapshot, opens individual outputs and traces, compares two experiments and routes selected evidence to reviewers. This supersedes browser launch in earlier designs. The [local TypeScript example](../../examples/experiment.ts) runs today in this branch. The authenticated client, hosted experiment URL and Python interface below are proposals.

## Reference SDKs

| Reference | What we adopt |
|---|---|
| [Langfuse SDK experiments](https://langfuse.com/docs/evaluation/experiments/experiments-via-sdk) | Pass a dataset, a task callback and multiple item evaluators. Execute user functions in the caller's process. Keep experiment-level summaries separate from item scores. |
| [Phoenix Python runner](https://github.com/Arize-ai/phoenix/blob/main/packages/phoenix-client/src/phoenix/client/experiments/__init__.py) and [Python and TypeScript repetitions](https://arize.com/docs/phoenix/datasets-and-experiments/how-to-experiments/repetitions) | Configure repetitions once per experiment. Cycle through each example's outputs and show the selected score alongside its average. |
| [Langfuse comparison](https://langfuse.com/docs/evaluation/experiments/compare-experiments) | Select experiments from the list, pin a baseline, then drill into regressions and their execution traces. |

## Local SDK

Run the [example](../../examples/experiment.ts) with `node --import tsx examples/experiment.ts`. Define the task and evaluators in the caller. The TypeScript runner returns a manifest and executions. Each execution carries an example ID, repetition, trace ID, span ID and versioned scores. Use `compareExperiments(dataset, baseline, candidate)` for pointwise intervals. For a prespecified binary family, use [testBinaryEvaluators](../decisions/0017-binary-comparison.md) separately. The local runner makes no automatic network submission.

## Proposed caller experience

Both sketches assume an authenticated client, an immutable dataset snapshot and two user-defined, versioned evaluator objects. Each evaluator declares its ID, version, score range, direction and local scoring function. The SDK provides the example input and a tracing context to the task. The evaluator receives input, reference, task output and permitted metadata.

```ts
const experiment = await client.runExperiment({
  name: "support-reranker-v2",
  dataset: snapshot,
  task: ({ input }) => answer(input, { topK: 5 }),
  taskVersion: "reranker@2",
  parameters: { topK: 5 },
  evaluators: [correctnessV1, groundednessV2],
  repetitions: 3,
})
console.log(experiment.url)
```

```python
experiment = client.run_experiment(
    name="support-reranker-v2",
    dataset=snapshot,
    task=lambda input: answer(input, top_k=5),
    task_version="reranker@2",
    parameters={"topK": 5},
    evaluators=[correctness_v1, groundedness_v2],
    repetitions=3,
)
print(experiment.url)
```

1. Register an immutable manifest with a scoped writer credential and an invocation ID generated once per intentional launch. Store only approved descriptors and version digests. Keep credentials, code and closures local. Repeated names are valid. Replaying the same invocation and digest returns its original experiment ID. Changed content conflicts.
2. Execute each example three times with distinct OTLP root traces. A retry keeps the original repetition index and records a new attempt. Upload redacted outputs, trace references and individual evaluator outcomes using idempotent writes. Retry delivery of buffered records without rerunning user code. An unknown execution outcome requires explicit reconciliation.
3. Finalize when every planned slot has a terminal outcome, including explicit failures. Display partial progress separately. A failed evaluator leaves other scores usable. The server verifies project scope, snapshot membership, manifest identity and completion. It cannot attest to correctness of client-supplied scores. Record actor and producer revision.
4. A reviewer may inspect a permitted evidence snapshot linked to one execution. Preserve schema version, reviewer revisions and adjudication under [ADR 0010](../decisions/0010-review-queue.md). A versioned mapping can derive a new human score from a specific adjudication revision. Preserve the original machine scores and any earlier analysis.

## Comparison contract

Select distinct completed experiments from the same project and dataset version. Require matching repetition plans for the first release. Compare each evaluator by ID, version, scale and direction. Mark mismatches unavailable. Never pool evaluator scores.

For each compatible numeric evaluator, retain examples with all scheduled scores present on both sides. Zero is observed. Preserve excluded IDs, counts and reasons. Compute the mean score within each example on each side, then the mean of the paired candidate-minus-baseline differences. Display both means, the raw difference, eligible and total example counts and a pointwise 95% interval. A negative difference can be favorable for lower-is-better scores.

The design illustrates a [paired percentile bootstrap](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bootstrap.html) with 10,000 draws and seed 42. Resample whole example differences with replacement. Take the 2.5th and 97.5th percentiles of the resampled means. Record generator, quantile convention, seed, method version and source checksums. Changing the visible filter leaves the analysis unchanged.

This estimates variation across independent examples conditional on observed repetitions and complete cases. Related examples, selective failures, small samples and degenerate distributions limit interpretation. Report no estimate for zero pairs and suppress unreliable intervals for fewer than two pairs or constant differences. Intervals are unadjusted across evaluators. Statistical release gates require separate validation, multiplicity handling and a prespecified decision rule.

## First acceptance fixture

Use two synthetic SDK calls against four examples with three repetitions and two evaluators each. Expect 24 distinct execution traces and 48 evaluator records. Fail one evaluator once. Its paired denominator must be three, while the other retains four. Shuffle uploads and retry one record. Reopening the dashboard must reproduce every score, trace association and denominator. Verify interval calculations against a trusted reference with identical resampling indices. Reject cross-project writes, changed replays and partial comparisons.
