# From a failed answer to a regression test

## Current priority · Compare an experiment and request human review

The [competitive review](experiment-evaluation-review.md) motivates two [registered stories](../stories.json). Scope the first delivery to one example and two selected executions per assignment. An investigator can choose a useful comparison even when a judge timed out. A reviewer needs the actual answers, while the release owner needs to know how much evidence the statistical estimate excludes.

### BRIDGE-01 · Preserve the evidence the owner selected

1. Compare two archived experiments on one dataset snapshot. Keep each evaluator's paired denominator, interval and missing evidence visible as the owner inspects examples. An excluded example may contain a real failure. Selecting a repetition never changes the estimate.
2. Select a baseline and candidate repetition independently for the same example. A missing judgment leaves an answer available for review. A failed prediction leaves no answer. A successful JSON `null` remains a value. Keep these states distinct.
3. Require explicit permission to send the pair. Resolve the project and both executions against the archive. Keep source identities and versions available for provenance, separate from the evidence given to the reviewers. Limit inbox content to approved fields. Never send machine scores as hints.
4. Confirm the assignment and provide a route to the inbox. A retry of the same request must recover the same assignment and preserve any existing decisions. Clear sensitive state when credentials change.

### FORM-01 · Design the review task in the SDK

Follow [Label Studio's configuration model](https://labelstud.io/guide/setup) by letting authors compose evidence, controls and layout. Use TypeScript and the [validated widget registry](../decisions/0009-review-schemas.md). Keep the three contracts independently versioned.

| SDK author decides | Example for answer preference | What the reviewer sees |
| --- | --- | --- |
| Task data | Bind the question and both approved outputs to named fields. | One question and the two answers. |
| Presentation | Order content, arrange columns or stacks and position controls. | Two distinguishable answers that stack on a narrow screen. |
| Annotation | Define named fields, labels, choices and required values. | A preference control with clear options, validation and a way to correct mistakes. |

Pin all three contracts on assignment. A layout change must leave prior tasks readable. Reject unknown widgets and invalid bindings before dispatch. Continue using the [existing review queue](../decisions/0010-review-queue.md) for authenticated independent submissions, revisions and adjudication. Preserve the comparison when the task closes. XML import, arbitrary user code in the browser, bulk selection and using a disagreement sample to estimate overall quality are outside these two stories.

### Acceptance exercise for the combined flow

Use the [synthetic archive](../../examples/comparison.ts) through **Experiments → Compare selected**. Choose **Baseline** and **Hybrid retrieval** in that order. Check three of four pairs for exact match and two of four for quality. Inspect the second candidate repetitions for tracking and pickup. The first has an output but a failed quality evaluator. The second has a failed prediction. Check that a rejected request creates no assignment.

For **returns**, compare baseline repetition three (30 days) with candidate repetition one (14 days). Switch the candidate to repetition three (30 days) and back. Send the differing pair. Verify the receipt, retry, both exact outputs and SDK-defined controls in the assigned inbox. Use separate reviewer credentials, attempt an incomplete submission, save independent decisions and resolve the disagreement with a rationale. Reopen the task and comparison. Expect a closed task, unchanged denominators and unchanged estimates. Repeat by keyboard at 390 and 1280 pixels. Confirm that an unauthorized project cannot send the pair or read the task.

## Earlier trace and experiment proposals

**17 December update.** The [SDK-first contract](sdk.md) supersedes browser launch and single-output assumptions below. Prioritize dataset versions, SDK-defined experiments, repeated examples with execution traces and per-evaluator paired intervals. EXP-12 filters shipped in #22. The new [workbench](workbench.html) illustrates the design.

**Product decision · 16 December 2026.** An engineer investigating a wrong answer should be able to find its cause, preserve a safe test case, evaluate a change and explain each regression. The release owner needs to see which items were actually scored. A higher average can hide a failure or a change in coverage.

## What to carry forward

| Reference behavior | Decision for this framework |
| --- | --- |
| [Phoenix](https://arize.com/docs/phoenix/) connects operations within traces, conversations across traces, annotations and failed examples used in experiments. | Preserve links from a reviewed example to its source and from each new prediction to its own execution. Keep these two traces distinct. |
| [Langfuse trace and session navigation](https://langfuse.com/changelog/2026-12-01-unified-trace-session-view) preserves context while switching between a single request and its conversation. | Keep the selected span, search and scroll position when changing views. Start with a tree and relative timing. Defer graphs. |
| [Langfuse experiment comparison](https://langfuse.com/docs/evaluation/experiments/compare-experiments) connects aggregate scores to individual regressions and execution traces. | Make the denominator and missing pairs visible before ranking changes. Require a shared dataset snapshot and compatible evaluator for paired claims. |

These are workflow references. API interchange, vendor-specific SDK compatibility and feature parity are outside this release.

## Baseline and release order

At [0e8ee5e](https://github.com/JulienDemarque/evaluation-framework/tree/0e8ee5e), [main CI passed](https://github.com/JulienDemarque/evaluation-framework/actions/runs/49570774604). The [trace pilot](../decisions/0002-trace-ingest.md) searches a recent window by ID and shows individual spans. [Run comparison](../decisions/0008-comparison.md) already pairs completed runs and expands outcomes. [Jobs](../decisions/0007-job-recovery.md) support recovery through the library. [M2 issue #3](https://github.com/JulienDemarque/evaluation-framework/issues/3) is closed. [Human review #4](https://github.com/JulienDemarque/evaluation-framework/issues/4) remains open. These proposed additions complement M3–M6. They carry no implementation or QA sign-off.

1. **P0 · Investigate** — OBS-10, OBS-11 and EXP-12 can proceed against synthetic history. Search and failure isolation come first.
2. **P0 · Reproduce** — CURATE-10 needs field-level disclosure rules, authorized writers and version provenance. Ship EXP-10 with EXP-11 after worker recovery and explicit limits are available through the application. EXP-13 needs item-to-execution links.
3. **P1 · Follow a conversation** — OBS-12 depends on an explicit session identifier and the same retention and access rules as individual traces. It can proceed independently of experiment launch.

## Planned stories and acceptance

The IDs below are reserved. Before implementing each story, add its criteria to [the active manifest](../stories.json). Keep the existing TRACE-01, JOB-01/02 and COMPARE-01/02 journeys intact.

| ID and entry | User decision | Acceptance and failure behavior |
| --- | --- | --- |
| OBS-10 · Trace explorer | On-call engineer finds a slow or failed request beyond the latest 100. | Apply project-scoped time, service and status filters on the server. Show start, duration, error state and available usage. Page deterministically through tied times without duplicates. Clear filters from an empty state. Retry preserves filters. Unknown cost stays unknown. |
| OBS-11 · Trace detail | Engineer locates the operation that failed. | Select a child by keyboard and inspect its parent, offsets, duration, status and available model usage. Show overlapping operations in parallel. Indicate missing parents, invalid cycles and truncated data. Every returned span remains reachable once. Back restores the search. |
| CURATE-10 · Selected span | Dataset curator turns a failure into a reviewed test case. | Preview only approved fields. Supply missing input and a reviewed reference explicitly. Never treat the failed output as ground truth. Save once with project, source IDs and author in a new snapshot. Double submission creates one item. Reject stale edits and unauthorized writes. Expiring the trace leaves a usable example and a source-unavailable state. |
| EXP-10 · Dataset version | An experiment author runs their task via the SDK. | Pin the dataset snapshot, versioned task, parameters, evaluator definitions and repetition count. The caller executes the task. Preserve one execution trace per example and repetition. Reject unauthorized registration, conflicting IDs and stale snapshots. Retries never increase the repetition count. |
| EXP-11 · Run detail | Operator distinguishes a partial run from a usable result. | Show total and mutually exclusive item states, attempts and last update. Reopen after interruption without repeating completed work. Flag uncertain dispatch for authorized resolution. Record the decision and reject stale workers. Partial jobs cannot enter completed comparison. |
| EXP-12 · Compare runs | Release owner isolates regressions without hiding failures. | Retain compatibility checks. Filter to regressed or unscored rows while keeping original totals and paired denominator visible. Show both versions and clear the filter to recover all rows. Reject incompatible or inaccessible pairs server-side. No significance or ship recommendation from counts alone. |
| EXP-13 · Paired item | Reviewer explains why a result changed. | Pair by item ID despite reordered results. Inspect reference, both outputs, evaluator outcomes and attempts. Open each execution trace separately from the curation source. Show unavailable links without leaking other projects. Return to the same filtered item. A missing prediction, JSON null, zero score and invalid judgment remain distinguishable. |
| OBS-12 · Trace → Session | Support engineer checks whether a previous turn caused the error. | Group only by explicit session ID inside the authorized project. Order turns by time with a stable tie-breaker. A missing ID never groups unrelated traffic. Indicate partial history on expiry and restore the selected trace and span on return. |

## Acceptance walkthrough

Use [the synthetic comparison demo](../../examples/comparison.ts) as the baseline. Add a proposed trace fixture with a standard-order question, a sale-policy retrieval and a 14-day answer. The reviewed reference is 30 days. Include another project reusing identifiers, a missing parent and a delayed response. No customer data or live inference.

- Find the wrong answer and curate a separate snapshot. Compare two runs pinned to that same snapshot. Verify a run from the older snapshot is rejected.
- For the existing four-item demo expect one improved, one regressed, one unchanged and one unscored. Three pairs are scored. Inspect **returns** to see 30 → 14. Verify the failed pickup prediction remains unscored even though the other output is valid JSON null.
- At 390px and desktop widths use the keyboard through search, details, confirmation and return. Announce loading, empty, denied, partial, error and completion states. Never rely on color alone. Changing credentials clears project data and ignores late responses. Failed writes retain safe drafts only within the same authorization context.

Every implemented ID needs a passing end-to-end case and an independent verifier checking each criterion at the candidate revision. Record automated evidence, QA agent findings and any human accessibility review separately. Block release on cross-project disclosure, duplicate dispatch, destructive edits or incorrect pairing. M4 owns statistical inference. M6 must measure pagination and recovery with representative volumes.
