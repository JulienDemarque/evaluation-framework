# ADR 0006 — Structured judge adapter

A trusted adapter receives a frozen rubric, input, reference and prediction.
The adapter returns a judgment object with numeric score 0 or 1 and a
rationale. Usage is optional. Trim rationales and limit them to 2,000 UTF-16
code units. Reject extra judgment fields. The library performs no network
requests itself. The shipped examples use synthetic fixtures only.

Each evaluation creates a separate run with a new ID and sourceRunId.
The evaluator version hashes the contract format, provider, model revision,
rubric and optional price schedule. Different evaluator versions cannot
be paired. Save the original first. Storage checks that the judged run matches the same project, source run, variant, parameters and prediction snapshots. Each retains the
prediction attempts. A completed prediction may still lack a judgment.
Check judgment.status to distinguish skips, invalid scores, invalid usage
and provider failures. Never substitute the original exact-match score.

Prices are nonnegative integer microdollars per token. Costs are estimates,
not billing records. A missing price or usage and any cost beyond the safe
integer range produce null. Valid usage is retained on an invalid judgment
in a valid envelope. A failed prediction never reaches the provider.
Adapters own timeouts, secrets and provider-specific response conversion.
Store only synthetic rationale text. A real provider needs separate data
handling review and explicit approval before any paid invocation.

## Synthetic OpenAI chat and run limits

Use gradeSynthetic in apps/api/src/grade.ts for the SDK path. Supply an
in-process fixture returning a Response. The SDK uses a dummy key, an
invalid host and an injected fetch that forwards only the JSON payload.
The caller controls fixture code. Never forward the payload to a service.
The 30-second deadline bounds waiting. Fixture code may still be running.

This entry point fixes the model revision, adapter version and token
bounds. Provide explicit per-token pricing, maxCalls and maxMicros.
Before each sequential dispatch, reserve 128,000 input tokens and 1,024
output tokens at the configured rates. This conservative reservation
can skip a short task. Refund unused capacity on valid usage even when
the answer is invalid. Stop dispatch on error, absent or invalid usage,
or counts outside the reservation. Preserve skipReason and null scores.
Limits are hashed into evaluator versions. Generic judgeRun callers can
still omit the policy for prior fixtures. These estimates apply to one
invocation in memory and cannot enforce account-wide billing limits.
