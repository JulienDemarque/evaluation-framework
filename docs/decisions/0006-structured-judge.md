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
