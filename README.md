# Evaluation Framework

Open-source-first workbench for AI observability, human and automated evaluation, and statistically defensible experiments.

**Synthetic pilot** · [Get started](docs/guide/README.md) · [App walkthrough](docs/guide/app.md) · [TypeScript SDK](docs/guide/sdk.md) · [Human review](docs/guide/review.md)

Use Node.js 22 and run `npm ci` from this checkout. Start the guided demo with `npm run demo:guide` from a private terminal, then open [Documentation](http://127.0.0.1:3000/docs). The guide works without a key. The demo prints temporary project and reviewer keys. Stop it before running other local servers.

See the [trace-to-experiment proposal and interactive design](docs/alignment/README.md) for planned workflows, API boundaries and QA criteria.

## Quick start

Requires Node.js 22+ and npm.

```sh
npm ci
npm run dev
```

- Web: http://localhost:3000
- API: http://localhost:4000/health

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

## Run a TypeScript experiment locally

After `npm ci`, run this from the repository root with Node.js 22. The
workspace SDK needs no server, credentials or model provider.

```sh
node --import tsx examples/experiment.ts
```

[The example](examples/experiment.ts) imports four synthetic support questions
and supplies a task and two evaluators to `client.runExperiment`. The JSON
result contains a manifest and 12 executions with 24 scores. Repetitions
start at 1. Each planned execution has its own OpenTelemetry trace ID.
The first returns answer scores 0 for exact match and 1 for answered.
The pickup answer is a valid JSON null and scores 1 and 0 respectively.

Change the task and evaluator callbacks to try another synthetic policy.
Update their versions when their behavior changes. The local runner does
not retry failures, persist experiments or upload results to the dashboard.
The default tracer does not export spans. To export them, pass your own
OpenTelemetry tracer to `new ExperimentClient(tracer)`.

## Preview a human review task

With the web app running, open [Review preview](http://127.0.0.1:3000/review).
The synthetic answer cites the sale-item policy for a standard order.
Choose **No** and **Contradiction**, select a quality rating and enter
a correction. **Validate preview** shows the typed annotation with task,
layout and annotation digests. Changing an answer clears the result.
No key is needed. This preview does not submit or save decisions.
See [review contracts](docs/decisions/0009-review-schemas.md).

## Review and adjudicate an answer

Stop any development servers first. Generate disposable keys for the
in-memory demo in a private terminal. Restarting clears all decisions.

```sh
REVIEWS=$(node -e '
  const actors = ["alice", "bob", "judge", "empty"];
  console.log(JSON.stringify(actors.map(actor => ({
    project: "compare", actor, key: require("node:crypto").randomBytes(32).toString("hex")
  }))))
')
echo "$REVIEWS"
TRACE_KEYS="{\"compare\":\"$(openssl rand -hex 32)\"}" REVIEW_KEYS="$REVIEWS" npm run demo:compare
```

Open [Review queue](http://127.0.0.1:3000/inbox) in three tabs.
For each tab, paste the corresponding actor's key and choose **Open queue**.
Use **returns-1280** throughout. The other tasks repeat the same example.

1. As **alice**, mark the answer supported, choose **Complete**, rate it and submit.
2. As **judge**, check that Bob's review is outstanding.
3. As **bob**, choose **No**, **Contradiction**, rate it and correct the window to 30 days.
   Submit the review.
4. As **judge**, reload the task. Compare both reviews with the policy,
   enter a rationale and finalize a corrected decision. Reload each tab's
   task to inspect the closed state.

Try the **empty** key to see an account with no assignments.

## Compare synthetic experiment runs

Run the disposable demo in place of the normal development servers.

```sh
KEY=$(openssl rand -hex 32)
echo "$KEY"
TRACE_KEYS="{\"compare\":\"$KEY\"}" npm run demo:compare
```

### Inspect repeated SDK experiments

The disposable demo enables [Experiments](http://127.0.0.1:3000/experiments).
Enter the disposable **Project key** and choose **Load experiments**. Open
**Hybrid retrieval**, select **returns** and inspect the outputs 14, 14 and
30. **Trace 1** includes a policy lookup. **Trace 2** simulates an expired
trace. The pickup example distinguishes a valid JSON null from a failed
prediction.

Select **Baseline** then **Hybrid retrieval** and choose **Compare selected**.
The failed pickup prediction leaves three of four paired examples for exact
match. A missing tracking score leaves two for quality. **Single pass** uses a
different repetition count and cannot enter this comparison.

The regular API disables the SDK dashboard by default. Setting
`EXPERIMENT_DASHBOARD=1` lets read and legacy combined keys inspect their own project's
archived SDK inputs, references, outputs, trace links and evaluator scores.
Review who holds those keys before enabling the dashboard. Use synthetic
projects only.

The [experiment dashboard](docs/guide/app.md#compare-experiments-on-different-pages) lists 25 experiments per page and keeps selections across pages. Read the [schema 10 upgrade notes](docs/guide/operations.md#upgrade-the-experiment-archive) before upgrading an existing instance.

### Compare single-output runs

Visit [Compare runs](http://127.0.0.1:3000/compare), enter the disposable
key and choose **Load runs**. Compare **baseline** with **candidate**.
The four support questions show one improvement, one regression, one
unchanged result and one unscored item. Choose **Regressed** to inspect the returns policy or **Unscored** to investigate pickup. The scored denominator stays at three out of four. Choose **All** to restore every row. Expand a row to inspect both
outputs. Try **judged-baseline** with **judged-candidate** to see how a
malformed judgment affects the counts. The demo uses memory only and
discards its data on exit. It makes no inference requests.

The regular development server reads completed runs saved through
the history library. A read key grants trace and
experiment read access, including inputs, references and outputs.
Use synthetic data only. See [comparison behavior](docs/decisions/0008-comparison.md).

## Security

Read the [threat model and access checklist](docs/guide/security.md) before distributing credentials. This local pilot is limited to synthetic data.


## Self-hosting

[Verify and run a source candidate](docs/guide/hosting.md) on a trusted local machine. The operator probe checks API liveness, public documentation and an authenticated read separately.


## Rehearse recovery

Run `npm run drill:restore` with local PostgreSQL tools to test a disposable backup and restore. Run `npm run drill:load` to exercise concurrent traffic and recovery after a database outage. See the [operator guide](docs/guide/operations.md) for prerequisites, evidence and rollback.


## Synthetic trace pilot

See [separate collector and analyst keys](docs/guide/app.md#separate-collector-and-analyst-keys) for role configuration. The quick test below uses one legacy combined key.

Without TRACE_KEYS only liveness is enabled on the API. Run the following
in a local shell, copy the generated disposable key into the explorer and
discard it after testing.

```sh
KEY=$(openssl rand -hex 32)
echo "$KEY"
TRACE_KEYS="{\"demo\":\"$KEY\"}" npm run dev
```

Point an OTLP/HTTP JSON trace exporter at http://127.0.0.1:4000/v1/traces
with Authorization set to Bearer followed by the key. For a synthetic
example, set KEY in a second terminal to the generated value and run

```sh
curl -fsS http://127.0.0.1:4000/v1/traces -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"resourceSpans":[{"scopeSpans":[{"spans":[{"name":"demo","traceId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","spanId":"bbbbbbbbbbbbbbbb","startTimeUnixNano":"100","endTimeUnixNano":"200"}]}]}]}'
```

Choose **Load traces**, select the trace and expand the span. Read APIs
are GET /api/v1/traces and /api/v1/traces/{traceId}. Use the same bearer
header. Set TRACE_API_PORT on the web process if changing the API port.
Storage defaults to apps/api/.trace-data. Keep project names stable across
key rotations. Only synthetic data is supported. See [ADR 0002](docs/decisions/0002-trace-ingest.md)
for seven-day retention, retained fields and batch limits.

For an isolated in-memory browser test run `npx playwright install --only-shell chromium`
then `npm run e2e` with the development servers stopped.

Read [architecture](docs/architecture/overview.md), [roadmap](docs/roadmap.md), and [contribution guidelines](CONTRIBUTING.md).

To try the JavaScript SDK, set KEY in a second terminal and run `TRACE_KEY="$KEY" node examples/trace.mjs`. Filter by the printed trace ID.

## Optional PostgreSQL trace storage

For synthetic testing across API processes, set TRACE_DATABASE_URL on
the API process and leave TRACE_DIR unset. Use a dedicated PostgreSQL
database with a role that owns the eval_traces schema and can create it.
Use a private Unix socket locally or verified TLS remotely. Keep credentials
in the server environment. TRACE_KEYS is still required. See
[ADR 0004](docs/decisions/0004-postgres.md) before changing backends.

To run the integration test locally, install PostgreSQL server tools,
put their pg_config on PATH and run `bash scripts/test-postgres.sh` as a
non-root user. The script creates a temporary cluster with no TCP listener,
tests parallel writers and expiry, then stops and removes the cluster.
The ordinary test suite skips this integration case. CI runs it separately.

## License

[MIT](LICENSE) © 2026 Julien Demarque.

## Experiment history

From trusted TypeScript code using the API store, save synthetic results
after evaluating an imported dataset. The store must already be open.

```ts
await store.history.saveDataset(projectId, dataset)
await store.history.saveRun(projectId, run)
const restored = await store.history.loadRun(projectId, run.runId)
```

Use `loadDataset(projectId, dataset.datasetId, dataset.version)` to
retrieve the original benchmark. Run IDs are unique within a project.
History outlives the seven-day trace window. See
[ADR 0005](docs/decisions/0005-experiment-history.md) before upgrading.

## Structured judge example

Use the trusted library with a synthetic adapter. The prediction run must
come from evaluate. Preserve the returned run under its own ID.

```ts
import { judgeRun } from "./apps/api/src/domain/judge.js"

const judged = await judgeRun(run, {
  runId: "judged-1",
  provider: "synthetic",
  modelRevision: "fixture-1",
  rubric: { id: "number", version: "1", text: "Match the reference number." },
  pricing: { version: "sample", inputMicros: 2, outputMicros: 5 }
}, async ({ prediction, reference }) => ({
  judgment: {
    score: prediction === reference ? 1 : 0,
    rationale: "Compared the two numeric values."
  },
  usage: { inputTokens: 7, outputTokens: 3 }
}))
```

This fixture estimates 29 USD microdollars for each successful call.
See [ADR 0006](docs/decisions/0006-structured-judge.md) for missing costs,
invalid results and the distinction between prediction and judgment status.

## Compare local SDK experiments

Pass two completed results from the same dataset snapshot and repetition plan.

```ts
import { compareExperiments } from "@eval/sdk";
const report = compareExperiments(dataset, baseline, candidate);
for (const evaluation of report.evaluations) {
  console.log(evaluation.id, evaluation.status, evaluation.interval);
}
```

Each compatible evaluator uses all examples with complete scores on both sides.
A negative candidate-minus-baseline difference favors a lower-is-better metric.
Inspect the example records for exclusions. See [analysis assumptions](docs/decisions/0012-paired-intervals.md).

## Archive a completed SDK comparison

Inside trusted application code with an open store and an authorized synthetic project, save the exact dataset snapshot first. The two results below come from separate local SDK invocations.

```ts
await store.history.saveDataset(project, dataset);
const archive = store.experiments;
await archive.save(project, baseline);
await archive.save(project, candidate);
const analysis = await archive.analyze(
  project, "release-1", baseline.manifest.id, candidate.manifest.id,
);
const original = await archive.readAnalysis(project, analysis.id);
```

Reusing an ID with different evidence fails. Reopening an archive does not execute callbacks. These records outlive trace expiry. See [migration and retention notes](docs/decisions/0013-analysis-history.md).

## Resume an interrupted SDK invocation

Trusted application code with an open store can use a stable invocation key.
Save the dataset first. Keep the key with your job record and reuse it after
restart only for the same task, snapshot, parameters and evaluator versions.

```ts
await store.history.saveDataset(project, options.dataset);
const checkpoint = store.checkpoint(project, "support-v8-attempt-1");
const result = await client.runExperiment(options, checkpoint);
await store.experiments.save(project, result);
```

The journal restores completed repetitions without replaying callbacks.
Use `await checkpoint.inspect()` to identify an unresolved trace. Stop the old
worker and reconcile the outcome externally. Only if failure is confirmed,
call `await checkpoint.confirmFailure(traceId, operator, reason)` before
resuming. This marks the repetition failed and records the decision. If the
outcome is unknown, leave the invocation blocked. A new key starts fresh work.
See [migration 6 and recovery limits](docs/decisions/0015-sdk-recovery.md).

## Compare reviewers with an SDK judge

Use the authenticated adjudicator identity in trusted application code. Assign review tasks with target `sdk/<experiment ID>/<execution trace ID>`. Pass the same two reviewer identities and compiled annotation version.

```ts
const report = await store.alignment(adjudicator, {
  experimentId: result.manifest.id,
  evaluatorId: "support",
  evaluatorVersion: "2",
  field: "supported",
  annotationVersion: compiled.versions.annotation,
  reviewers: ["alice", "bob"],
  taskIds: ["case0", "case1"],
  mode: "probability",
  threshold: 0.5,
});
```

Choose probability mode only for probabilities of a positive decision. Use binary mode for hard labels. See [the complete synthetic journey](e2e/alignment.spec.ts) and [metric definitions and limitations](docs/decisions/0016-review-calibration.md).

For a prespecified family of binary evaluators, use `testBinaryEvaluators(dataset, baseline, candidate, ["exact", "answered"])` from `@eval/sdk`. Each example contributes one majority vote per side across an odd number of repetitions. Inspect excluded examples and paired counts alongside changes in pass rate and Holm-adjusted p-values. See [assumptions and limits](docs/decisions/0017-binary-comparison.md).

In **Experiments**, select a baseline and candidate from the same snapshot and choose **Compare selected**. Under **Example breakdown**, choose an evaluator, narrow the list by example ID and choose **Regressions** or **Unscored**. The counts reflect your ID filter. The intervals above always use the full set of eligible pairs. Open an experiment from the list to inspect an affected repetition and its trace.

### Send uncertain SDK predictions to reviewers

A trusted application with a saved dataset and archived SDK result can route uncertain predictions into **Review queue**. Use only synthetic evidence approved for disclosure. The full input and output are visible to the reviewers. The project operator supplies an authenticated identity and provisions reviewer credentials separately.

```ts
const report = await store.escalate(owner, {
  invocation: "support-round-1",
  experimentId: result.manifest.id,
  datasetVersion: dataset.version,
  evaluatorId: "probability-correct",
  evaluatorVersion: "1",
  mode: "probability",
  policyVersion: "1",
  low: 0.4,
  high: 0.6,
  reviewers: ["alice", "bob"],
  adjudicator: "judge",
  disclosure: "input-output-v1",
});
```

Supply a probability evaluator matching the plan. Each score from 0.4 through 0.6 creates a separate assignment for its trace. Retry the same invocation after an uncertain acknowledgment. Check `report.missing` and `report.outside` before interpreting the selected sample. See [delivery and disclosure](docs/decisions/0018-review-escalation.md) and the [tested SDK-to-inbox example](e2e/escalate.spec.ts).

### Curate a text regression set

After adjudication, explicitly select closed tasks from one escalation. The trusted application verifies the adjudicator's publishing authority. Choose one repetition per example and use a distinct destination dataset ID.

```ts
const { dataset: gold, provenance } = await store.curate(adjudicator, {
  curationId: "support-fixes-1",
  invocation: "support-round-1",
  destinationDatasetId: "support-regressions",
  mapping: "corrected-text-v1",
  taskIds: selectedClosedTaskIds,
});
```

Pass `gold` as the dataset to both SDK runs. The approved prediction or final correction becomes the new reference. The original snapshot and machine scores remain intact. Keep the [curation provenance](docs/decisions/0019-gold-curation.md) with the result. The [executable example](e2e/gold.spec.ts) reopens the store and compares two variants.

[Send a pair to review](docs/guide/app.md#send-selected-outputs-to-review) in the local demo and [customize its annotation UI](docs/guide/annotation.md) with the TypeScript SDK. Read the [schema 11 upgrade notes](docs/guide/operations.md#upgrade-the-comparison-review-queue) before opening existing storage.
