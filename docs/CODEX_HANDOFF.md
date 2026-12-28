# Codex project handoff — Evaluation Framework

_Last updated: 2026-12-24. This document is the working plan, not evidence of implemented features._

## Mission

Build an independent, open-source-first, self-hostable platform combining:

1. **AI observability:** OpenTelemetry-compatible tracing, span/session inspection, latency, token usage, cost and failure analysis.
2. **Evaluation:** LLM-as-judge, code-based and human evaluators using common, provenance-preserving result contracts.
3. **Versioned datasets and experiments:** reproducible benchmark inputs, variants, evaluator versions, per-item results, comparison across runs.
4. **Flexible human review:** Label Studio-style declarative UI configuration, extensible React widget registry, review queues, adjudication and ground-truth curation.
5. **Statistical analysis:** confidence intervals, paired hypothesis tests, effect sizes, multiple-testing adjustment, annotator agreement and judge calibration.
6. **Automation:** scheduled/triggered evaluation, escalation of uncertain cases to people, regression gates and reusable SDKs.

Do **not** embed or fork Phoenix, Langfuse or Label Studio as a product dependency in the initial implementation. Study their models, UX and protocols; reuse permissively licensed libraries and standards when beneficial. Aim for a platform for scientifically defensible AI experimentation, not just another tracing dashboard.

## Product principles

- Favor correctness, reproducibility and transparent statistical assumptions over dashboard aesthetics.
- Separate task data, presentation schema and annotation output schema.
- Treat human reviewers as asynchronous evaluators, but preserve reviewer identity, revisions and adjudication history.
- Preserve individual experiment outcomes and pairing; aggregated metrics alone are insufficient.
- Never allow untrusted UI schemas to execute arbitrary JS. Render registered, validated widgets.
- Support self-hosting, privacy controls, project isolation and documented data retention.
- Ship vertical slices with runnable tests instead of broad incomplete scaffolding.
- Keep scope incremental. Do not introduce complex distributed systems without measured need.

## Confirmed repository status at handoff

- Repository: https://github.com/JulienDemarque/evaluation-framework (public).
- Default branch: `main`.
- PRs #1, #6–17 and #19–23 merged, including MIT licensing, CI gates, human review and the SDK-first design.
- PRs #24–42 remain an open dependency chain at this checkpoint. SDK execution, paired inference, experiment dashboard, curation, public guides and hardening described below are on review branches. Verify each base and CI result before integration. The stack starts with #24.
- The synthetic pilot includes project keys, OTLP JSON, trace inspection and the JS SDK example. Exact-match evaluation uses immutable dataset versions and preserves failed outcomes.
- PRs #12–16 introduced experiment history, structured judging, mock SDK transport, prediction recovery and run comparison. Check GitHub for subsequent changes.
- Issues: [OTLP ingestion #2](https://github.com/JulienDemarque/evaluation-framework/issues/2), [dataset/evaluator domain #3](https://github.com/JulienDemarque/evaluation-framework/issues/3), [annotation engine #4](https://github.com/JulienDemarque/evaluation-framework/issues/4), [statistics #5](https://github.com/JulienDemarque/evaluation-framework/issues/5).
- The scaffold uses `npm`, **not pnpm**, although pnpm/Turborepo had been considered. Avoid switching package managers without a specific reason and migration plan.
- PR #1 includes the lockfile, ESLint and Prettier. Use Node 22 and npm ci.

## Technology direction (initial decisions, subject to ADRs)

| Concern | Initial choice | Rationale |
| --- | --- | --- |
| Language | TypeScript-first | Shared contracts and engineering velocity |
| Structure | Modular monolith, npm workspaces | Simplify iteration and deployability |
| Web | Next.js, React, TypeScript | Product UI and composable reviewer widgets |
| API | Fastify + OpenAPI eventually | Clear service boundary and SDK generation |
| Data | PostgreSQL, Drizzle | Durable transactional entities |
| Async work | BullMQ + Redis, when needed | Retryable background evaluations |
| Trace ingestion | OTLP/HTTP first | Interoperability with existing clients |
| Artifacts | S3-compatible storage later | Source docs, attachments, evaluation assets |
| LLM providers | Vercel AI SDK adapter | Structured eval runners without provider lock-in |
| Statistics | Python SciPy/statsmodels optional service | Mature methods and testable reference implementations |
| Visualization | ECharts/Plotly later | Confidence intervals and analytical drilldowns |
| Test & CI | Vitest, Playwright, GitHub Actions | Automated regressions |
| Infra | Docker Compose initially, K8s-compatible later | Low operational overhead |

Do not add ClickHouse, Kafka, microservices, Terraform or Kubernetes solely to mirror another platform. Investigate alternatives based on actual volumes, data model and deployment requirements.

## Domain model to design

- `Organization`, `Project`, `Membership`, `APIKey` and scoped permissions.
- `Trace`, `Span`, `Session`, metadata/attributes, redaction and provenance.
- `Dataset`, immutable `DatasetVersion`, `DatasetItem`.
- `Experiment`, `ExperimentRun`, `RunItem` with input/output snapshots and configuration.
- `Evaluator`, immutable `EvaluatorVersion` with type (human, llm, code), input/output schemas and execution configuration.
- `EvaluationTask` and `EvaluationResult` with target, provenance, timestamps, revisions, failure/retry state and reviewer identity where applicable.
- `ReviewQueue`, assignment, reviewer, adjudication, audit events.
- `ReviewUISchema` versioned independently from `TaskSchema` and `AnnotationSchema`.
- `Analysis` containing input run versions, method version, parameters, assumptions and result artifacts.

Versioning and reliable IDs matter more than prematurely building all tables. Each milestone should introduce only the entities it uses.

## Human review system

Build a schema-driven renderer with a validated component registry rather than copying Label Studio XML. Compose from components such as columns/tabs, markdown, JSON, text, table, code, chat transcript, trace tree, retrieved chunks, image/PDF, comparison/diff, rating, boolean, category, free-text, highlight and later bounding boxes/audio/video.

Example conceptual interface:

```json
{
  "type": "columns",
  "children": [
    { "type": "markdown", "source": "$task.reference" },
    {
      "type": "stack",
      "children": [
        { "type": "markdown", "source": "$task.generatedAnswer" },
        { "type": "rating", "name": "correctness", "scale": 5 },
        { "type": "boolean", "name": "hallucination" },
        { "type": "text-area", "name": "correctedAnswer" }
      ]
    }
  ]
}
```

**Important:** source bindings above are illustrative, not a finalized schema. Define versioning, validations, widget props, conditional rules, keyboard accessibility and security assumptions before implementing arbitrary schema types.

For a first useful slice, implement Markdown/JSON comparison plus boolean, categorical, rating and correction text annotations. Add PDF and complex multimodal widgets after the persistence and review experience are reliable.

## Statistical requirements

- Distinguish paired vs independent observations.
- Pair comparisons on identical dataset item IDs and freeze dataset/variant versions.
- Methods initially: descriptive metrics, bootstrap confidence intervals and paired binary correctness comparison (McNemar where appropriate).
- Next: paired differences for numerical scores, effect sizes, permutation/Wilcoxon tests, multiple-comparison corrections.
- Annotator agreement: Cohen's kappa, Fleiss' kappa or Krippendorff's alpha as appropriate to data type and design.
- LLM judge calibration: confusion matrix, precision/recall, Brier score and calibration plots when applicable.
- Track missing judgments, sampling selection, repeated annotation and non-independence; do not claim significance without stating assumptions.
- Validate statistical procedures against known fixtures or trusted libraries; include unit tests for edge cases.

## Milestones and exit criteria

### M0 — Foundation (merged)
- [x] Public GitHub repository and README.
- [x] Next.js/Fastify initial scaffolds and health route.
- [x] Initial CI workflow and minimal API test; original PR CI verified successful.
- [x] Architecture overview, ADR, roadmap and AGENTS instructions.
- [x] Commit and enforce a reproducible npm lockfile; prefer `npm ci` in CI.
- [x] Verify local instructions, tests and build after latest changes.
- [x] Add basic formatting/lint rules and a genuine lint check (not `next lint --help`).
- [x] Add API contract conventions and security baseline.
- [x] Review and merge PR #1 after successful checks and approval.

### M1 — Observability (local synthetic pilot merged)
- [x] Project-scoped auth/API keys and data isolation.
- [x] OTLP/HTTP ingestion with resource/span mapping, batch limits, error handling.
- [x] PostgreSQL trace/span schema and a retention/redaction strategy.
- [x] Trace explorer UI with filtering and span drilldown.
- [x] Integration test using synthetic OTLP payloads.

### M2 — Evaluations, datasets, experiments
- [x] Immutable dataset versions and import/export.
- [x] Evaluator definition/version contracts and deterministic evaluator (exact JSON v1).
- [x] Async runner, failure/retry and provenance model (in memory).
- [x] Injected structured judge, response validation and cost estimates (synthetic adapter).
- [x] OpenAI chat SDK with a mock transport and explicit cost controls (#14).
- [x] Experiment run results and per-item comparisons in the library.
- [x] Resumable prediction jobs with explicit recovery of uncertain attempts.
- [x] Experiment comparison UI for completed project runs (COMPARE-01/02).

### M3 — Human review
- [x] Declarative UI schema and React renderer (#19).
- [x] Task queue, reviewer assignment and audit history through trusted assignment and authenticated review APIs.
- [x] Persist multi-reviewer annotations, corrections and adjudication through migration 4 (ADR 0010).
- [x] End-to-end RAG answer review journey.

### M4 — Statistical analysis
- [x] Reproducible analysis contract and stored analysis runs for completed SDK experiments (ARCHIVE-01).
- [x] Paired metrics and pointwise uncertainty intervals for repeated SDK results (STATS-01).
- [x] Two-reviewer binary agreement and judge alignment in trusted code (ALIGN-01). Calibration visualization and additional designs remain open.
- [x] Segment-level counts, failure exploration and selection caveats for example ID and outcome subsets (SEGMENT-01). Saved metadata cohorts remain open.

### M5 — Integrated workflows
- [x] Escalation from evaluator uncertainty to review in trusted code (ESCALATE-01).
- [x] Adjudicator-selected text references feed new SDK evaluations (GOLD-01).
- [x] Observed regression policies, CI checks and JSON export (GATE-01).
- [ ] RBAC, performance, robust recovery and operational safeguards.

### M6 — Public alpha
- [x] Initial synthetic-pilot SecOps review and [threat model](guide/security.md). Release review and mitigation checks remain open.
- [x] Public app guide, TypeScript quickstart, runnable examples and review walkthrough (DOCS-01). Extend with each new workflow.
- [x] Local [self-hosting playbook and operator checks](guide/hosting.md) for the synthetic pilot.
- [x] LOAD-01 mixed workload and interruption tests, RESTORE-01 recovery, OPS-02 candidate verification and rollback procedure.
- [ ] Final integrated release validation on the intended branch, including remaining scale and security risks.

## Codex first-session execution plan

1. **Inspect state:** read `AGENTS.md`, this handoff, `docs/architecture/overview.md`, `docs/roadmap.md`, existing source, CI, and PR #1. Inspect status, CI and existing changes before editing. Do not assume this document is newer than repository state.
2. **Finish M0:** create a committed lockfile (`npm install`), migrate CI to `npm ci`, replace the placeholder `lint` script with real ESLint checks, run tests/typechecks/build, fix any problems, and add basic developer instructions. Keep the change small.
3. **Review CI:** verify the workflow for the new commit, report exact pass/fail outcomes. Work in a branch and PR; do not silently merge.
4. **Design M1 vertical slice:** inspect OTLP/HTTP specs and current OpenTelemetry conventions; write an ADR for ingest storage/API/auth and a concrete acceptance-test plan. Avoid overengineering.
5. **Implement M1 incrementally:** first persist a synthetic trace and query it through an authenticated API, then add ingestion and a minimal trace explorer. Ensure tenant boundaries before accepting sensitive data.
6. **Maintain state:** update this handoff/roadmap and issues after each material milestone; identify blocking user decisions or permissions only when genuinely necessary.

### Explicit operating instructions

- You are the lead engineering agent for this repository. Break large work into independently reviewable steps; delegate only when suitable agent tooling is actually available.
- Do not claim a background team or CI/CD system is operating unless actually configured.
- Write small PRs with tests and acceptance criteria. No silent production deployments, paid resource provisioning, or third-party credential collection.
- Default product decisions: open-source-first, TypeScript-first, modular monolith, public code but no customer data.
- Raise architectural trade-offs via ADRs. Prefer measured simplification to premature abstraction.
- Keep user communication concise: accomplishments, test evidence, important trade-offs, next action.

## Sources for further research

- Phoenix: https://github.com/Arize-ai/phoenix
- Langfuse: https://github.com/langfuse/langfuse
- Label Studio: https://github.com/HumanSignal/label-studio
- OpenTelemetry specification: https://opentelemetry.io/docs/specs/
- Vercel AI SDK: https://ai-sdk.dev/
- Argilla: https://github.com/argilla-io/argilla
- Inspect AI: https://github.com/UKGovernmentBEIS/inspect_ai
- Potato: https://github.com/davidjurgens/potato
- Promptfoo: https://github.com/promptfoo/promptfoo

Check current licensing, API compatibility, activity and source documentation before reusing code or relying on feature descriptions.

## Current delivery procedure

Use the roles in AGENTS.md. Run npm run verify with Node 22, PostgreSQL
server tools and Playwright Chromium. CI checks the MIT license in the
candidate and publishes quality evidence. Review the actual coverage and
story results in addition to job status. Obtain independent agent review
for each revision and independent QA verification for every story.
The owner authorized merges after these checks. Verify current permissions
before acting. Production deployments, paid resources and destructive
migrations still require separate explicit approval.

## Next work

Migration 2 in the history branch adds project-scoped dataset versions and
completed runs. Read ADRs 0003–0005 before modifying these contracts.
DATA-02 and RUN-02 exercise reopen, isolation, duplicate IDs and retention.
JUDGE-01 and JUDGE-02 exercise structured replies, evaluator versions,
missing scores, usage and cost estimation. See ADR 0006. PROVIDER-01 and BUDGET-01 cover the synthetic
SDK path in gradeSynthetic and sequential per-run reservations.
JOB-01 and JOB-02 cover restart, duplicate delivery and uncertain predictions
under migration 3 (ADR 0007). The comparison view uses authenticated
completed runs and paired item outcomes (ADR 0008). EXP-12 keeps original counts visible when filtering by outcome. Use the full eligible pairs for analysis, independent of display filters. Run the README
comparison demo for synthetic exact and judged examples. SCHEMA-01 and RENDER-01 provide a local preview (ADR 0009). QUEUE-01, ANNOTATE-01 and ADJUDICATE-01 exercise the separate review API.
INBOX-01 and RAG-01 cover /inbox with separate reviewer and adjudicator keys, stale writes, reauthentication and finalization. Keep judgment dispatch separate until
budget reservations and usage can be durably reconciled.
Use local synthetic responses only and keep network inference disabled.

## Cross-milestone design reference

Use the [trace-to-experiment spec](alignment/README.md) for planned work on trace search, session navigation, dataset provenance, launch and result drilldown. The clickable design uses synthetic fixtures. Track implementation in [issue #18](https://github.com/JulienDemarque/evaluation-framework/issues/18). EXP-12 is registered in docs/stories.json. Enter the remaining seven proposed stories individually before implementation. Preserve the separate M3 review schema work. Verify current branch and CI before relying on any milestone status.

### SDK-first experiment direction · 17 December 2026

Use [the SDK design](alignment/sdk.md) and [experiment prototype](alignment/workbench.html) for M4–M5. User code defines and executes experiments. Prioritize versioned datasets, multiple evaluators and repetitions with distinct traces. Pair by example for each evaluator. Preserve the existing one-output API as a compatibility path. EXP-12 shipped in #22. The prototype is design evidence only.

SDK-01 introduces the local @eval/sdk workspace. Use `node --import tsx examples/experiment.ts` with Node 22. Dataset parsing now lives in @eval/contracts/dataset with an API re-export. Keep execution in the caller. Plan registration, durable evidence, project-scoped replay protection and restart recovery before adding dashboard reads. The older run API cannot represent repetitions. Keep it compatible. See [ADR 0011](decisions/0011-sdk-runner.md).

STATS-01 adds local [paired percentile intervals](decisions/0012-paired-intervals.md) to the SDK. Keep per-example exclusion evidence, task and evaluator revisions and both source checksums when storing analysis runs. See ALIGN-01 for binary reviewer agreement and calibration.

ARCHIVE-01 adds [completed experiment and analysis history](decisions/0013-analysis-history.md) in migration 5. Trusted callers can recover evidence after trace expiry. Next add authorized SDK registration and per-slot recovery before network ingestion. No dashboard writes are enabled.

DASH-01 adds /experiments. Use the README comparison demo to inspect SDK outputs, trace links and paired intervals. Regular servers require EXPERIMENT_DASHBOARD=1 and existing project keys. See [ADR 0014](decisions/0014-dashboard.md) before enabling. SDK uploads remain disabled. Preserve the separate legacy comparison route.

RECOVER-01 introduces the optional project-bound checkpoint argument and migration 6 (ADR 0015). Preserve claims and operator decisions during recovery. The archive still requires explicit publication after all repetitions finish. Next define separate writer credentials, upload disclosure rules and quotas before exposing network registration. No remote callback execution.

ALIGN-01 links selected archived execution targets to review revisions. [ADR 0016](decisions/0016-review-calibration.md) defines two-rater agreement, adjudicated judge metrics and calibration bins. The report is a trusted library result. No HTTP access or automatic selection is enabled.

STATS-02 adds opt-in binary tests to the SDK. [ADR 0017](decisions/0017-binary-comparison.md) distinguishes majority-vote effects from mean repetition scores. Keep these separate in future displays. The dashboard still shows pointwise intervals. See SEGMENT-01 for example-level failure exploration.

SEGMENT-01 adds keyboard-accessible count plots and failure drill-down for SDK comparisons. Preserve summary-only API responses when includeExamples is absent. Example ID filtering does not change intervals. Saved metadata segments and calibration plots remain open.

ESCALATE-01 adds [migration 7 and a trusted escalation call](decisions/0018-review-escalation.md). Preserve the invocation ledger and blinded assignments across retries. GOLD-01 records an explicit, versioned curation decision from the adjudicator. Require one chosen execution per example, preserve original evidence and verify both SDK variants on the new dataset. Do not mix snapshot versions or assume every approved answer should enter a benchmark.

GOLD-01 implements the text curation workflow in [ADR 0019](decisions/0019-gold-curation.md) and migration 8. Preserve the distinction between a curation decision and a dataset content digest. Selection is deliberate and the set may be biased. Next define prespecified evaluation policies and export machine-readable CI evidence. Preserve unavailable states and keep production deployment approval separate.

DOCS-01 publishes the [app and SDK guide](guide/README.md) in the repository and the web app at /docs. Public instructions use the current branch's features. Keep the Markdown chapters in sync with user-facing changes. Include new chapters in the app navigation and cover their examples in Playwright. The guide is bundled in source candidates. No hosted service is required.

GATE-01 adds a synthetic [observed regression check](decisions/0020-quality-gate.md) in CI and a [public SDK walkthrough](guide/sdk.md). Preserve the gate artifact on regressions and keep candidate delivery conditional on success. [AUDIT-01](decisions/0021-review-integrity.md) checks review history before use. Plan downtime and a verified backup for schema 9. See [recovery](guide/review.md). Track role separation, resource limits and recovery separately.

ACCESS-01 adds [project roles](decisions/0022-project-roles.md). Prefer separate ingest and read credentials. The guided demo uses a read-only project credential. Test both roles on every new project route, including POST queries. Follow the [rotation instructions](guide/app.md#separate-collector-and-analyst-keys). Next measure and bound request costs and verify recovery on disposable storage. Keep M5 open until operational safeguards are verified.

RESTORE-01 adds a [recovery exercise](guide/operations.md). Run npm run drill:restore with a local PostgreSQL installation. Update the expected migration version in tests/restore-drill.ts with each schema change. Keep the archive in memory, restore only into a new disposable database and verify original evidence through application reads. Next measure performance and production-scale recovery needs separately.

SECURITY-01 records the [threat model](guide/security.md) after the access and recovery reviews. SecOps identified unbounded completed-run and assignment reads and indefinite retention outside traces as high risks for shared hosting or sensitive data. Keep the pilot local and synthetic. Prioritize bounded reads, workload evidence, attribution and backup exclusions. Revisit the review before release and on every trust-boundary change.

LOAD-01 adds npm run drill:load to the [operator guide](guide/operations.md). CI now requires a load report beside coverage and story evidence. A short local run exercises project isolation and storage recovery. Do not infer service capacity or readiness from liveness. Next bound history and review reads and document how to run, monitor and roll back a verified candidate.

OPS-02 adds the [self-hosting playbook](guide/hosting.md) and npm run --silent probe. The probe distinguishes liveness from web and storage failures. Do not equate a successful read with write readiness or job health. Preserve credential isolation in the smoke test. Check gate, quality and source artifacts for the same revision before a release. The rollout guide is for the local synthetic pilot only.

DASH-02 adds [experiment pagination](decisions/0023-experiment-pages.md) with 25 rows per request and ordered cross-page selection. Schema 10 verifies and backfills existing archives. Keep the summary separate from the full evidence check, and preserve explicit read permissions. The SDK list no longer loads every experiment. Prioritize the independent legacy history and queue reads before broader hosting.

## Experiment and evaluation research

Use the [Langfuse and Phoenix review](alignment/experiment-evaluation-review.md) alongside the current app guide. Start with the two-example missing-judgment fixture before changing the comparison UI. Register new stories before implementation.

BRIDGE-01 and FORM-01 implement the [comparison handoff](guide/app.md#send-selected-outputs-to-review) with versioned [SDK forms](guide/annotation.md). The trusted application supplies a dispatch secret, form and recipients. Only the local guide demo wires this by default. Read the [schema 11 instructions](guide/operations.md#upgrade-the-comparison-review-queue) and [disclosure limits](guide/security.md#comparison-dispatch). Browser QA uses e2e/bridge.spec.ts. One pair is sent at a time. No automatic score replacement or release decision follows a human verdict.
