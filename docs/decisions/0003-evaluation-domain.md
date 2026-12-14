# ADR 0003 — Reproducible exact-match experiments

Start with trusted TypeScript callers, synthetic data and an in-process
runner. Keep storage, credentials, HTTP and provider configuration outside
the domain. Callers must allocate unique run IDs, authorize the project,
pin the predictor version and pass only non-secret experiment parameters.
Use importDataset for every snapshot. Never cast request JSON to domain types.

## Dataset identity

Each JSONL row has exactly id, input and reference. For example

```json
{"id":"sum-1","input":[2,3],"reference":5}
```

The SHA-256 version covers UTF-8 canonical rows in source order, each
terminated with LF. Object keys sort by JavaScript UTF-16 order. Array order
and string case are significant. No Unicode normalization is applied.
Numbers must round-trip through the JavaScript decimal representation.
Encode high-precision numbers as strings. Reject duplicate keys and item IDs.
The same bytes can appear across projects, so scope by project, dataset ID
and version. A digest alone conveys no access rights.

## Outcomes and comparisons

Exact JSON v1 scores equality as 1 and inequality as 0. The predictor
receives the input and ID plus a frozen parameter snapshot. Each result
retains its input, reference, attempt timing and outcome. A valid null
output can score 1. A missing prediction has a null score. Invalid output
stops retries. Exceptions permit up to three total attempts, default one.
Only opt into retries for idempotent predictions. Use adapter-level timeouts.

Pair distinct runs of the same experiment, project, dataset version and
evaluator by item ID. Preserve missing scores for downstream analysis.
Only pair runs returned by the runner. Validate restored data separately
before adding persistence. An in-memory run cannot resume after process loss.

## Verification

Run `npm test -w @eval/api -- src/domain`. Fixtures exercise changed
references, reordered results, partial failures and cross-project rejection.
The next storage slice must preserve all attempt records and enforce run ID
uniqueness. Model judging needs its own versioned configuration and validation.
