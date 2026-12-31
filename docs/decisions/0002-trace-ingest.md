# ADR 0002 — Synthetic trace pilot

Use single-process embedded PostgreSQL (PGlite) with Drizzle for local
development and integration tests. This allows restart tests without a
database service. Use one writer per directory. Move to managed migrations
and external PostgreSQL before concurrent processes or real tenants.

Map each random bearer token to one project via operator configuration.
Keep only token hashes in the lookup table. Rotate by replacing configuration
and restarting. A pilot key grants both ingest and read. Never trust resource
attributes for authorization. Keep /health available without trace configuration.

Store spans with a composite project, trace and span key. Derive traces on
read. First write wins on retries. Preserve nanoseconds as decimal strings.
Expire spans seven days after receipt, filter every read, and purge at startup
and hourly. Allow only IDs, parent, operation name, service name, times and
status code, plus an optional OpenInference kind. Accept a single
`openinference.span.kind` string from the fixed list in
[the decoder](../../apps/api/src/otlp.ts). Ignore absent, unknown, duplicate
or malformed kinds. Store only the normalized kind in existing span JSON.
Older spans render as SPAN. Never persist raw attribute arrays, model
messages or tool arguments. Names can leak data. Use synthetic sources exclusively.

Follow [OTLP/HTTP JSON](https://opentelemetry.io/docs/specs/otlp/)
and [service conventions](https://opentelemetry.io/docs/specs/semconv/resource/service/).
Start with uncompressed JSON POST /v1/traces, lower camel case, hex IDs,
integer enums and resource service.name. Reject malformed batches atomically.
Limit to 1 MiB and 500 spans. Return an empty JSON object on success.
Defer binary protobuf, compression, events, links and arbitrary attributes.

## Acceptance sequence

1. Persist a synthetic span, reopen the database and retrieve it by trace ID.
   Check invalid credentials, cross-project misses, colliding IDs, retries and expiry.
2. Exercise authenticated HTTP ingestion, parent mapping, invalid and oversized
   batches, dropped fields and safe errors. Verify list and detail isolation.
3. Load the explorer with a synthetic key, filter by trace ID and inspect a
   span. Clear results on credential changes. Keep credentials out of URLs
   and browser storage. Exercise loading, empty and error states.
