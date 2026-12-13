# ADR 0001 — TypeScript modular monolith

**Status:** Accepted for M0

## Context
A new platform needs frontend, APIs, trace ingestion, experiments, and review workflows. Distributed infrastructure would add operational burden before workloads are known.

## Decision
Use a TypeScript-first npm workspace, Next.js web app, Fastify API, and shared packages. PostgreSQL is the planned transactional store, but no database is required to run M0. Isolate optional Python statistics behind a well-defined interface later.

## Consequences
Fast local development and simpler deployment. Explicit module boundaries and eventual queue/worker extraction are required to avoid a tightly coupled monolith.
