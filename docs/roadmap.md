# Roadmap

- **M0 Foundation (PR #1 merged):** runnable web + API, quality CI, documented architecture, developer workflow. Acceptance: installation, typecheck, test, and build succeed in CI.
- **M1 Observability:** OTLP ingestion, authenticated projects, trace explorer, retention policy and SDK example.
- **M2 Evaluations:** versioned datasets, evaluators, async runs, evaluation provenance, experiment results.
- **M3 Human review:** schema-based renderer, queues, assignment, audit history, adjudication.
- **M4 Statistics:** paired comparisons, bootstrap intervals, multiple-testing corrections, annotator agreement.
- **M5 Integrated workflows:** review escalation, CI quality gates, reproducible dashboards.
- **M6 Public alpha:** security review, docs, scale and failure testing, deployment guides.

Milestone completion requires executable acceptance tests, not just docs.

## Progress

- M0 and the synthetic M1 pilot merged through #7. [ADR 0002](decisions/0002-trace-ingest.md) documents the limits.
- PR #8 added delivery of tested source candidates. PR #9 added [exact-match runs](decisions/0003-evaluation-domain.md).
- [PostgreSQL](decisions/0004-postgres.md) supports concurrent clients. [Experiment history](decisions/0005-experiment-history.md) preserves exact dataset versions and outcomes beyond trace expiry.
- See [story acceptance](stories.json) for registered journeys and acceptance criteria. Require independent QA and 100% coverage of each application source file across statements, functions, lines and branches.
- [Structured judgments](decisions/0006-structured-judge.md) support injected synthetic OpenAI chat responses and per-run cost and call limits. [Prediction jobs](decisions/0007-job-recovery.md) checkpoint attempts and support operator recovery. The [comparison interface](decisions/0008-comparison.md) pairs completed runs by item ID and reports missing scores separately.
- M3 begins with a [versioned schema and local preview](decisions/0009-review-schemas.md). The [review API](decisions/0010-review-queue.md) supports authenticated assignments, corrections and adjudication. The [authenticated browser queue](../README.md) covers evidence, corrections, conflicts and adjudication (INBOX-01 and RAG-01). Run metadata pagination and scale checks remain open for M6.

## Trace-to-experiment backlog

The [product, design, architecture and QA proposal](alignment/README.md) adds planned work across M1–M6. EXP-12 adds outcome filters to the comparison page with the original scored denominator. The next priority is the [SDK experiment contract](alignment/sdk.md), dataset and experiment navigation, per-repetition traces and paired intervals per evaluator. Keep server-side trace search and span timing (OBS-10/11) on the backlog. Add session navigation (OBS-12), guarded example curation (CURATE-10), SDK submission and recovery (EXP-10/11) and per-item execution links (EXP-13). Track these as open until their own end-to-end evidence and independent QA exist.

### SDK-first experiment direction · 17 December 2026

Use [the SDK design](alignment/sdk.md) and [experiment prototype](alignment/workbench.html) for M4–M5. User code defines and executes experiments. Prioritize versioned datasets, multiple evaluators and repetitions with distinct traces. Pair by example for each evaluator. Preserve the existing one-output API as a compatibility path. EXP-12 shipped in #22. The prototype is design evidence only.

SDK-01 implements the local [TypeScript runner](../examples/experiment.ts) with repeated examples, multiple versioned evaluators and OpenTelemetry roots. Next add project-scoped registration, durable execution evidence and paired analyses. EXP-10 remains open until the SDK can register and upload results safely.

M4 progress includes [STATS-01](decisions/0012-paired-intervals.md), paired local SDK estimates and intervals with complete-case evidence. Adjusted testing, calibration plots and segment exploration remain open.

ARCHIVE-01 adds [completed experiment and analysis history](decisions/0013-analysis-history.md) in migration 5. Trusted callers can recover evidence after trace expiry. Next add authorized SDK registration and per-slot recovery before network ingestion. No dashboard writes are enabled.

DASH-01 connects the read-only [experiment dashboard](decisions/0014-dashboard.md) to SDK archives. Per-repetition traces and per-evaluator intervals are available for small synthetic projects. Registration, remote ingestion, dataset browsing, pagination and authorization for writers remain open.

RECOVER-01 adds trusted [SDK registration and execution checkpoints](decisions/0015-sdk-recovery.md). Authenticated remote registration, constrained upload fields and external success reconciliation remain open for EXP-10/11.

ALIGN-01 links selected archived execution targets to review revisions. [ADR 0016](decisions/0016-review-calibration.md) defines two-rater agreement, adjudicated judge metrics and calibration bins. The report is a trusted library result. No HTTP access or automatic selection is enabled.

STATS-02 adds [paired binary tests and Holm correction](decisions/0017-binary-comparison.md) to the local TypeScript SDK. Calibration plots and persistent binary reports remain open.

SEGMENT-01 adds [example breakdowns](decisions/0014-dashboard.md) by evaluator, example ID substring and outcome. Counts and failure details are descriptive. Saved metadata cohorts and calibration plots remain open.

M5 starts with [ESCALATE-01](decisions/0018-review-escalation.md). A trusted operator can route uncertain SDK executions to two reviewers and an adjudicator. GOLD-01 adds explicit curation of resolved examples into a new immutable dataset with provenance. Review decisions do not alter the source benchmark.

[GOLD-01](decisions/0019-gold-curation.md) supports explicit adjudicator curation of resolved text examples with immutable lineage. Compare new SDK variants on the same curated snapshot. GATE-01 supplies reproducible CI reports and explicit rules for missing results and small samples.

M6 documentation starts with [DOCS-01](guide/README.md), covering local setup, the app, SDK and reviewer workflows. Maintain the public guide with each release. Add deployment and operational troubleshooting as those workflows mature.

[GATE-01](decisions/0020-quality-gate.md) adds versioned observed regression limits, a portable SDK report and synthetic CI check. Keep release approval separate. Remaining work includes operator roles, scale and recovery, calibration visualization and broader security hardening.

[AUDIT-01](decisions/0021-review-integrity.md) verifies retained votes and corrections before further review, alignment and first publication. Schema 9 requires a verified backup and an offline upgrade window. Independent evidence of deletion remains open.

[ACCESS-01](decisions/0022-project-roles.md) separates collector and analyst bearer keys while preserving legacy combined access. Reviewers still require individual assignments. Resource limits, recovery drills, operator accountability and release hardening remain open.

[RESTORE-01](guide/operations.md) rehearses a PostgreSQL backup and restore on synthetic evidence in CI. Verify the retained state and the post-backup gap independently. Workload-scale recovery objectives, monitoring and deployment approval remain open.

[SECURITY-01](guide/security.md) records the synthetic pilot trust boundaries and independent SecOps findings. Before broader access, bound history reads and concurrent work, address retention across copies and rehearse scoped operator access. The threat model is a release input. It grants no deployment approval.

[LOAD-01](guide/operations.md#exercise-concurrent-requests-and-database-recovery) exercises four isolated projects, 768 mixed requests, database interruption and verified recovery. Preserve the aggregate report in CI. Long histories, overload admission and sustained throughput remain separate release checks.

[OPS-02](guide/hosting.md) adds release verification, loopback startup, an operator probe and rollback guidance. The production-build smoke test exercises the probe. The probe needs a read key and verifies one project through the web proxy. Broader rollout still requires workload limits, a final security review and release approval.

[DASH-02](decisions/0023-experiment-pages.md) scales the SDK experiment list past 100 entries with verified, indexed summaries. Preserve selections and paired evidence across pages. Schema 10 requires an offline upgrade. The legacy run list and reviewer queue still need bounded reads.

## Experiment and evaluation research

Prioritize visible failures on excluded examples and a reproducible handoff from comparison to review. See the [competitive analysis and QA scenarios](alignment/experiment-evaluation-review.md). These proposals still need scoped stories.

[BRIDGE-01 and FORM-01](guide/app.md#send-selected-outputs-to-review) connect one comparison pair to independent review and adjudication using a [custom TypeScript annotation UI](guide/annotation.md). Next evaluate bulk regression selection, richer evidence widgets, operator reporting and held-out calibration. Keep disagreement-selected cases separate from representative quality estimates.
