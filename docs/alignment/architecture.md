# Architecture for trace-backed experiments

**Revised 17 December 2026.** The [SDK experiment contract](sdk.md) supersedes earlier browser launch proposals. Users execute their own code locally and send versioned evidence to the platform. Keep the current modular monolith. Fastify owns authentication and transport, domain modules own invariants, and PostgreSQL or embedded PGlite owns durable state. Next.js composes screens through same-origin handlers. Do not embed a vendor service. This design extends the [product plan](product.md) and preserves existing API behavior.

## Source audit

The links below pin the two upstream revisions inspected. Names describe conceptual mappings. No upstream code or screenshots are bundled.

| Concern | Langfuse | Phoenix | Local interpretation |
|---|---|---|---|
| Request and conversation | [Observations](https://langfuse.com/docs/observability/data-model) represent nested operations with a shared trace ID. TraceSession is project-scoped in the [Prisma schema](https://github.com/langfuse/langfuse/blob/26e915924199bc457317a6ab5f7a75d100a2e411/packages/shared/prisma/schema.prisma). | [ProjectSession, Trace and Span](https://github.com/Arize-ai/phoenix/blob/5b9116d7690e192417b6cbbd495d12413b98255b/src/phoenix/db/models.py) separate conversation, request and operation. Spans include parent IDs, attributes and timing. | An observation maps to a span. Keep OTLP IDs and one explicit optional session ID. Never infer sessions from user or time alone. |
| Examples and versions | DatasetItem has source trace and observation IDs, input, expected output and validity bounds. [Experiment data model](https://langfuse.com/docs/evaluation/experiments/data-model) | DatasetExampleRevision ties an example to a dataset version. Experiment pins dataset and version. | Keep the [content-addressed snapshot](../decisions/0003-evaluation-domain.md). Store curation provenance separately so it survives expiry without changing the digest. |
| Execution grain | A dataset run groups item executions. The [public API](https://github.com/langfuse/langfuse/blob/26e915924199bc457317a6ab5f7a75d100a2e411/web/public/generated/api/openapi.yml) exposes experiments and experiment items separately. | ExperimentRun links **one example and repetition** to an experiment, output, trace and error. ExperimentRunAnnotation attaches evaluation evidence. | Each SDK invocation creates an experiment. An execution represents one example and repetition. Each retry is an attempt within that execution. An evaluator set produces multiple outcomes per execution. |
| Feedback | Scores can be read separately from observations. [API guide](https://langfuse.com/docs/api-and-data-platform/features/public-api) | SpanAnnotation, TraceAnnotation, DocumentAnnotation and ExperimentRunAnnotation have different targets. | Preserve target type and scope, evaluator revision, author, value and status. A trace-level judgment cannot be substituted for an item score. |

### API comparison

| Operation | Langfuse API v4 at the pinned revision | Phoenix REST at the pinned revision |
|---|---|---|
| Inspect spans | `GET /api/public/v2/observations` supports cursors and field selection | [GET /v1/projects/{project_identifier}/spans and GET /v1/spans/{span_identifier}](https://github.com/Arize-ai/phoenix/blob/5b9116d7690e192417b6cbbd495d12413b98255b/src/phoenix/server/api/routers/v1/spans.py) |
| List or create experiments | `GET /api/public/experiments`. [Langfuse documents SDK and UI creation](https://langfuse.com/docs/evaluation/experiments/data-model). | [GET and POST /v1/datasets/{dataset_id}/experiments](https://github.com/Arize-ai/phoenix/blob/5b9116d7690e192417b6cbbd495d12413b98255b/src/phoenix/server/api/routers/v1/experiments.py) |
| Inspect individual results | `GET /api/public/experiment-items` with optional scores | [GET and POST /v1/experiments/{experiment_id}/runs](https://github.com/Arize-ai/phoenix/blob/5b9116d7690e192417b6cbbd495d12413b98255b/src/phoenix/server/api/routers/v1/experiment_runs.py) |

Use these as interaction and modeling references. Any future adapter must explicitly map project IDs, score types, versioning and pagination. No wire compatibility is promised.

## Data boundaries

The following is a logical model. Existing [history](../../apps/api/src/history.ts) stores completed run results inside checksummed JSON. Avoid normalizing those results until indexed queries require it.

```mermaid
erDiagram
  PROJECT ||--o{ TRACE : scopes
  SESSION o|--o{ TRACE : groups
  TRACE ||--|{ SPAN : contains
  SPAN o|--o{ SPAN : parents
  DATASET ||--|{ SNAPSHOT : versions
  SNAPSHOT ||--|{ ITEM : includes
  ITEM ||--o| SOURCE : records
  SOURCE }o..o| SPAN : references
  SNAPSHOT ||--o{ EXPERIMENT : pins
  VARIANT_REVISION ||--o{ EXPERIMENT : predicts
  EVALUATOR_SET_VERSION ||--o{ EXPERIMENT : configures
  EVALUATOR_SET_VERSION }o--|{ EVALUATOR_VERSION : includes
  EXPERIMENT ||--o{ EXECUTION : schedules
  ITEM ||--o{ EXECUTION : repeats
  EXECUTION ||--o{ ATTEMPT : records
  EXECUTION ||..o| TRACE : references
  EXECUTION ||--o{ OUTCOME : preserves
  EVALUATOR_VERSION ||--o{ OUTCOME : scores
  EXECUTION ||--o{ ANNOTATION_REVISION : receives
  EXPERIMENT ||--o{ ANALYSIS : baseline
  EXPERIMENT ||--o{ ANALYSIS : candidate
  EVALUATOR_VERSION ||--o{ ANALYSIS : measures
```

Every lookup and uniqueness constraint starts with the authenticated project. Within a live trace, a span is identified by trace ID plus span ID. Durable links also pin a server-issued trace generation. Allocate it atomically when the first span arrives for a project and trace ID with no live spans. Retain the generation while any span is live. Reuse after full expiry starts a new generation. Verify that generation on every source and execution link read. A mismatch returns unavailable, even if all external IDs match. If a linked span expires while its trace remains live, also require its original ingestion record ID to prevent a reused span ID resolving to new content. An item is identified by dataset ID, version and item ID. An execution adds SDK experiment ID and repetition index. An attempt adds its ordinal. Link the root trace to the execution and attempt spans to their ordinals. Enforce uniqueness of execution trace references within the project and generation. Each outcome adds evaluator identity and revision. The authorization layer resolves identity before any lookup, including linked reads.

| Boundary | Current state at 0e8ee5e | Proposed change |
|---|---|---|
| Intake and storage | [OTLP decoder](../../apps/api/src/otlp.ts) accepts JSON, 500 spans per batch. [Store](../../apps/api/src/store.ts) keeps ID, parent, name, service, status and nanosecond times for seven days. | Add a typed allowlist for session, operation kind, model, token counts, price version and optional redacted evidence. Drop arbitrary attributes. Reject malformed counts. Unknown usage or price stays null. Store estimated USD micros separately from billed amounts. |
| Trace search | Recent 100 by receipt, local ID filtering, 1,000-span detail cap. | Index project, receipt and trace ID. Maintain a transactionally updated summary with a monotonic ingest sequence. Freeze page membership at a high-water mark and order by latest included receipt then trace ID. Recompute from eligible spans for late arrivals or retention changes. Reject a cursor for a different project or filter. |
| Timing | Flat spans. | Build an ID map first. Detect cycles iteratively, break a deterministic edge and mark it. Group missing parents separately. Display every included span once. Compute offsets from earliest start using integer nanoseconds. Show root wall duration or label the observed window if roots are absent or ambiguous. Do not sum children or cumulative and direct usage together. |
| Curation | [Dataset import](../../apps/api/src/domain/dataset.ts) accepts only id, input and reference. | Add a source record per snapshot item with optional span, actor, time and redaction policy version. Copy only approved values after confirmation. Write the snapshot, source and idempotency receipt atomically. Use compare-and-swap on the expected parent version. |
| Execution | [Jobs](../decisions/0007-job-recovery.md) reserve a project run ID and checkpoint claims. [Judges](../decisions/0006-structured-judge.md) support a synthetic transport. | The SDK registers task and evaluator descriptors, runs callbacks locally and records outcomes. Preserve failed attempts. Keep source, prediction and evaluator trace links distinct. The API accepts data only. |
| Comparison | [Run comparison](../decisions/0008-comparison.md) loads whole runs. | Project immutable metadata at completion and backfill after checksum verification. Provide keyed pagination of paired outcomes, full counts and attempt links. Bind cursors to both run checksums and filters. Keep pairRuns for legacy comparisons. Use the SDK comparison contract for distinct experiments. |

## Proposed HTTP contract

All rows below describe changes. Existing OTLP ingestion stays at `POST /v1/traces`. Keep existing unpaginated response shapes until clients opt into pagination. Keep credentials and evidence out of URLs and logs. Return no-store responses.

| Story | Request under /api/v1 | Response and invariants |
|---|---|---|
| OBS-10 | GET /traces with from, to, service, status, limit and opaque cursor | UTC half-open interval. Bounded summary rows and next cursor. A signed cursor binds the query, cutoff and page position. Restart on expiry. |
| OBS-11/12 | GET /traces/{traceId} and GET /sessions/{id}/turns | Typed spans, truncation and incomplete indicators, session link if available. Return authorized chronological summaries only. |
| CURATE-10 | POST /datasets/{id}/versions with parentVersion, item, source and confirmation | Recheck source access and policy in the transaction. Return snapshot digest and item ID. Refuse expired sources at creation. Existing durable examples remain usable after source expiry. |
| EXP-10/11 | POST /experiments, PUT /experiments/{id}/executions/{example}/{repetition}, POST /experiments/{id}/finalize | SDK-only writes. Register the manifest, accept immutable terminal execution records and check all expected slots before sealing the experiment. Return the original receipt on exact replay. |
| SDK dashboard | GET /datasets/{id}/experiments, GET /experiments/{id}, POST /analyses | List by snapshot, paginate examples and repetitions, expose scoped trace links and persist comparisons per compatible evaluator. Authorize analysis creation separately. |
| EXP-12/13 | POST /compare with baseline, candidate and optional outcome, cursor, limit | Validate distinct runs in one experiment, snapshot and evaluator version. Pair by item ID. Return total, scored, category counts before filtering, matching count and stable rows. Include separate source and execution links only if permitted. |

For example, a proposed filtered response fragment for the [four-item fixture](../../examples/comparison.ts) would be

```json
{"total":4,"scored":3,"counts":{"improved":1,"regressed":1,"unchanged":1,"unscored":1},"matching":1,"pairs":[{"item":{"id":"returns","input":"How many days to return an order?","reference":30},"baseline":{"output":30,"score":1},"candidate":{"output":14,"score":0}}]}
```

## Compatibility and rollback

At `e5681b3` the legacy experiment ID groups variant runs. Preserve [ADR 0008](../decisions/0008-comparison.md) and the existing /runs and /compare behavior. Use separate SDK tables and a versioned manifest. A read-only legacy projection can present each verified prediction run as a single-repetition experiment, joining verified judgments by source run ID. Label unavailable traces explicitly. Never rewrite signed-off history or infer repetitions from attempts. Reusing legacy experiment IDs directly would collapse distinct variants and violate the existing same-experiment pairing rule.

Gate SDK writes independently. Stop writers and preserve a backup before reverting. Disable new routes while retaining records. Older binaries reject newer ledgers, so restore a compatible snapshot in isolation and reconcile subsequent writes before switching readers. No destructive down migration.

## Delivery and safety

1. **Read paths first.** Add nullable projections and indexes with a versioned migration. Backfill per project and compare counts with immutable history. Keep old readers until the [QA scenarios](qa.md) pass on PGlite and PostgreSQL. Disable new reads on mismatch. Follow the migration ledger rules in [ADR 0005](../decisions/0005-experiment-history.md) before any binary rollback.
2. **Identity before writes.** Existing project keys permit reads and ingestion. Add separately scoped curator, runner, operator and reviewer identities. Deny new mutations by default. Return 401 for missing identity, 403 for authenticated callers lacking a capability, 404 for inaccessible IDs, 409 for version or claim conflicts and 422 for invalid new definitions.
3. **Replay safety.** Scope an idempotency key to project, actor and operation. Persist the canonical request digest and response with the write. Same key and digest returns the original result. Different digest returns 409. Never automatically dispatch an uncertain item. External inference requires separate approval and durable spend reconciliation.
4. **Retention and measurement.** Trace expiry removes raw evidence and projections together. Soft links become unavailable. Never cascade into snapshots, judgments or review history. Measure cold and warm p95 search latency, database reads, peak memory and stale claim rate on representative volumes before adding services. M4 owns statistical tests. M6 owns scale and release verification.
