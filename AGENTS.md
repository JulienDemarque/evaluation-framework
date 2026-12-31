# Engineering agent instructions

**Codex entry point:** Read [`docs/CODEX_HANDOFF.md`](docs/CODEX_HANDOFF.md) first for product scope, current repository status, milestones, and immediate execution steps. Reconcile it with current code and CI; it is a handoff, not an assertion that planned features already exist.

Repository goal: self-hostable AI evaluation platform with observability, programmable and human evaluation, datasets, experiments, and rigorous statistics.

## Principles
- Maintain a modular monolith; introduce services only for concrete scaling or runtime-isolation needs.
- Keep domain logic independent from HTTP handlers, UI, databases, and LLM vendors.
- Use OpenTelemetry-compatible formats for traces.
- Version evaluator definitions, dataset snapshots, annotation schemas, and experiment parameters.
- Preserve per-item evaluation outcomes for reproducibility; do not store aggregates alone.
- Prefer deterministic tests and synthetic fixtures. Document statistical assumptions.
- Do not claim tests passed unless executed and verified.
- Never add credentials or sensitive customer data to the public repository.
- Do not merge PRs or deploy production infrastructure without explicit instruction.

## Definition of done
- Acceptance criteria satisfied
- Tests cover behavior and failure paths
- Typecheck and build complete
- Documentation updated
- CI green and reviewable pull request

## Engineering team

The lead owns planning, integration, PRs, CI follow-through and the handoff.
Use the role prompts in .cursor/agents/ when delegating. Pass their contents
explicitly when native role discovery is unavailable. Assign nonoverlapping
files, base revision, acceptance criteria and a return format. Keep work
read-only for reviews. Run in waves within the session's worker limit.

- Engineering reviewer checks correctness, readability and maintainability.
- Product manager owns story IDs, acceptance criteria and release priorities.
- Product designer owns interaction states, responsive layouts and accessibility.
- Architect reviews changes to contracts, storage and ADRs.
- SecOps reviews authorization, privacy, dependencies and workflow permissions.
- QA covers failure paths and regression tests.
- DevX verifies clean setup, scripts and contributor docs.
- SRE verifies delivery, operational failure modes and recovery.

Before feature work, define stories in docs/stories.json. Every story needs
a passing end-to-end journey and independent QA verification against each
criterion. Identify the verifier as an agent or human. Never infer human
approval from test results. Enforce 100% coverage per application source
file for statements, branches, functions and lines. Include new application
source roots in coverage.config.ts when adding packages.

For each PR use the [review checklist](docs/pr-review.md). Record every role's
quick pass, commands, findings and unresolved risks against the current head.
Use a reviewer distinct from the author for sensitive changes. Agent reviews
do not grant GitHub approval. Only the user may authorize merging, enabling
auto-merge, deploying or provisioning paid infrastructure.
