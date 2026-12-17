# QA plan for traces and experiments

**17 December update.** The [SDK-first contract](sdk.md) supersedes browser launch and single-output assumptions below. Prioritize dataset versions, SDK-defined experiments, repeated examples with execution traces and per-evaluator paired intervals. EXP-12 filters shipped in #22. The new [workbench](workbench.html) illustrates the design.

Use the [Phoenix tracing and experiment workflows](https://arize.com/docs/phoenix/) and Langfuse’s [dataset curation](https://langfuse.com/docs/evaluation/experiments/datasets) and [baseline comparison](https://langfuse.com/docs/evaluation/experiments/compare-experiments) as reference journeys. The acceptance target is a reproducible explanation of one regression, including its originating evidence. These tests make no claim of SDK or API compatibility.

## Shared synthetic scenario

Start from [the comparison fixture](../../examples/comparison.ts). Standard returns should be 30 days. The baseline answers 30 and the candidate answers 14. Keep delivery, tracking and pickup as controls. Extend the fixture with a retrieval span returning the sale-item policy, a generation span, a second turn and a second project reusing the same IDs. Seed this explicitly in an isolated test database. The current fixture has no linked traces.

## Proposed acceptance matrix

Each row requires new evidence. Existing IDs identify partial coverage at `0e8ee5e`. A passing library test cannot establish a browser journey.

| Story | Existing evidence and limit | Positive journey | Failure and recovery |
|---|---|---|---|
| OBS-10 | AUTH-01/02, OTLP-01/02, TRACE-01. Browser filters IDs in the latest 100 traces. | Seed 101 traces including equal timestamps. Find the oldest by server-side time, service and status filters and page twice without omissions or duplicates. | Retry retains filters. Clear a no-match filter. Change project mid-request. Ignore late results and confirm the colliding ID opens only the new project. |
| OBS-11 | TRACE-01 expands flat span details. Detail response caps at 1,000. | Ingest child before parent. Expand the retrieval and generation branches by keyboard. Check parallel overlaps and one entry per span. Back restores search. Check error status, operation, timing and missing usage. | Show orphans and truncation explicitly. A cycle must terminate. Missing costs remain unknown. |
| OBS-12 | AUTH-02 tests trace isolation only. | Open a session, inspect turns in timestamp order and restore the selected trace and span after tied timestamps. | Missing session IDs must never group unrelated users. Expired and foreign turns reveal no payload. |
| CURATE-10 | DATA-01/02 verify immutable snapshots and isolation. | Select returns evidence, redact a synthetic marker, set reference to 30 and publish a new dataset version. Verify author and source IDs. Reopen both versions after trace expiry. | Reject stale edits and unauthorized writers. Redelivery cannot duplicate an item. Inspect stored data and exports for the marker. |
| EXP-10 | Existing runs cover single predictions only. | Register a synthetic task through the SDK with three repetitions and two evaluators. Verify one trace per execution, average scores and exact output links. | Reject unauthorized uploads and mismatched replays. Reorder arrivals and retry without double counting. |
| EXP-11 | JOB-01/02 exercise restart and competing workers. | Reload mid-run and reconcile totals against exclusive item states, attempts and timestamps. Confirm one terminal result per item. | Interrupt an active claim. Require explicit resolution. A stale worker cannot overwrite the decision or dispatch again. |
| EXP-12 | COMPARE-01/02 already exercise pairing, mobile use and permission changes. | Compare four items. Expect one improvement, regression, unchanged and unscored. Filter regressions to returns. Filter unscored too. Preserve the denominator of three scored pairs. Reset restores all four. | Reject different datasets, evaluator revisions and partial jobs. Reorder candidate rows and preserve ID pairing. Distinguish valid JSON null from missing output. |
| EXP-13 | COMPARE-02 and JUDGE-01/02 inspect outputs and judgment status. Trace navigation is absent. | Open returns from the regression filter. Check 30 → 14 and inspect both attempts. Open each execution trace separately from the source used for curation. Verify the sale-policy span belongs to the candidate. Back restores filter and focus. | Expire the trace. Keep immutable run evidence and display unavailable. Reingest identical trace and span IDs in the same project after expiry. Verify the old link stays unavailable. Repeat with a replaced span under a still-live trace and with a foreign project. |

## Release evidence

Run `npm run demo:compare` with the disposable key from the [README](../../README.md) for today's comparison. Exercise future journeys at 390 and 1280 pixels using Tab, Enter, Space and visible focus. Assert accessible names, announced errors, no horizontal page overflow, and state recovery. Combine browser assertions with API denial and persisted-state checks. Use mock transports only.

When implementing each row, register its ID in [the manifest](../stories.json) before code. Require a named Playwright journey, an independent QA rerun and criterion-level review at the same tree. Retain sanitized evidence with the tested revision, fixture versions and failed assertions. Keep human screen-reader and contrast checks distinct from agent verification.
