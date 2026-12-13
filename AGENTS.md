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
