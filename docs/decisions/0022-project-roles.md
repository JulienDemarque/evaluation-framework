# 0022 Separate project reads from trace ingestion

A collector previously needed a credential that could also retrieve benchmark examples. ACCESS-01 makes each project value in TRACE_KEYS either a legacy combined secret or an object with independent read and ingest secrets. The guided demo issues only a read secret for its project. No database migration is involved.

The API builds a digest-indexed map of grants at startup. The authenticated project comes from the grant. Explicit route metadata selects the operation before body parsing. Missing operation metadata denies even a combined credential inside the project plugin. HTTP verbs alone cannot express the policy because run and experiment comparisons use POST. Missing, incorrect and wrong-role credentials return the same 401 response for each protocol. Review routes use an independent key set and enforce assignments. Health stays public.

The [rotation procedure](../guide/app.md#separate-collector-and-analyst-keys) requires restarting every server. There is one key per project role, no individual analyst attribution and no automatic expiry. Trusted code with direct store access remains outside the HTTP boundary. Read grants can expose all project outputs. Ingest grants can introduce misleading trace data. Synthetic pilot only. Monitor usage and bound ingestion before broader exposure.
