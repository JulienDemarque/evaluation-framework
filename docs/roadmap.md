# Roadmap

- **M0 Foundation (PR #1 merged):** runnable web + API, quality CI, documented architecture, developer workflow. Acceptance: installation, typecheck, test, and build succeed in CI.
- **M1 Observability:** OTLP ingestion, authenticated projects, trace explorer, retention policy and SDK example.
- **M2 Evaluations:** versioned datasets, evaluators, async runs, evaluation provenance, experiment results.
- **M3 Human review:** schema-based renderer, queues, assignment, audit history, adjudication.
- **M4 Statistics:** paired comparisons, bootstrap intervals, multiple-testing corrections, annotator agreement.
- **M5 Integrated workflows:** review escalation, CI quality gates, reproducible dashboards.
- **M6 Public alpha:** security review, docs, scale and failure testing, deployment guides.

Milestone completion requires executable acceptance tests, not just docs.

M1 storage and authenticated reads are staged on `codex/trace-store`. See [ADR 0002](decisions/0002-trace-ingest.md) for limits and acceptance tests.

PR #6 passed CI. The dependent `codex/otlp-explorer` change adds JSON ingest and trace inspection. Playwright verified the synthetic JS SDK example against the receiver locally. Production use remains out of scope.

Delivery gate before further feature work — verify the extracted source candidate with lint, types, tests, production smoke and browser acceptance. Keep deployment approval separate.

PR #8 delivered a verified source preview at 0fd8e98. M2 starts with
[immutable JSONL datasets and exact-match experiments](decisions/0003-evaluation-domain.md).
Durable runs, provider-based judging and the experiment UI remain open.

[PostgreSQL trace storage](decisions/0004-postgres.md) adds an optional concurrent backend. The next M2 persistence slice covers project-scoped dataset versions and run history.

Release quality target — all registered user stories require end-to-end
evidence and independent QA verification. Track coverage per application
source file across statements, functions, lines and branches at 100%.
