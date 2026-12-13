# Evaluation Framework

Open-source-first workbench for AI observability, human and automated evaluation, and statistically defensible experiments.

**Status:** early scaffold, not production-ready.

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

## Synthetic trace pilot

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
