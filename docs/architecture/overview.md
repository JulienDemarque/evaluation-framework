# Architecture overview (ADR candidate)

## Scope

Build an independent AI evaluation and experimentation system. No runtime dependency on Phoenix, Langfuse, or Label Studio.

## Initial topology

- `apps/web`: Next.js frontend.
- `apps/api`: Fastify API, domain boundaries, eventually OpenAPI.
- `packages/*`: shared contracts and domain modules (introduced as needed).
- PostgreSQL: future source of truth for users, projects, datasets, annotations, and experiment metadata.
- Worker and Redis: future asynchronous evaluation execution.
- Object storage: future artifact storage and document assets.
- Optional Python analysis process only when statistical methods require it.

## Design constraints

1. OpenTelemetry-first instrumentation with explicit ingest authentication.
2. Immutable dataset snapshots and versioned evaluators.
3. Human and automatic evaluation results share a common result envelope while preserving provenance.
4. Annotation task schema, rendering schema, and output schema are independent.
5. Statistical comparison must preserve sample pairing and explain test assumptions.
6. Tenant isolation, retention, redaction, and access controls precede production trace ingestion.

## Explicit non-goals for M0

Do not implement ingestion, database storage, auth, queues, ML judgment, production deployment, or multi-tenancy in this scaffold.
