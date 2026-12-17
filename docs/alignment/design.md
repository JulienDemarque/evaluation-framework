# From a bad answer to a regression case

**17 December update.** The [SDK-first contract](sdk.md) supersedes browser launch and single-output assumptions below. Prioritize dataset versions, SDK-defined experiments, repeated examples with execution traces and per-evaluator paired intervals. EXP-12 filters shipped in #22. The new [workbench](workbench.html) illustrates the design.

## Evidence and direction

At `0e8ee5e` the [explorer](../../apps/web/src/app/page.tsx) filters the latest 100 traces locally by ID. Individual span disclosures show parent IDs and raw timings. The [comparison page](../../apps/web/src/app/compare/page.tsx) already supports compatible completed pairs, four outcome counts and expandable evidence. Preserve these semantics. Everything below describes proposed behavior, including links between those screens.

| Reference observed in public materials | Decision for this product |
| --- | --- |
| [Langfuse session walkthrough](https://langfuse.com/docs/observability/features/sessions) follows a turn into trace detail. | Keep the selected turn and scroll position when returning from the span inspector. |
| [Langfuse comparison walkthrough](https://langfuse.com/docs/evaluation/experiments/compare-experiments) moves from baseline metrics through filtered examples to traces. | Make each count a filter. Preserve the full denominator and show unscored pairs alongside regressions. |
| [Phoenix benchmark example and UI screenshot](https://arize.com/blog/ai-agent-benchmarking-harbor-arize-phoenix/) place task instructions, reference, response and evaluation annotations together. | Present the shared question and reference once. Align both answers and their evaluation status beneath that evidence. |

These are design references from published examples. No live vendor tenant or customer data was inspected. The proposed flow uses the existing synthetic support scenario.

## Primary journey

A support engineer sees a successful request that gives the wrong return window. A reviewer checks the evidence before it becomes an example. An experiment owner tests a change and follows the regression back to the candidate execution.

| Story | Decision and evidence | Interaction and recovery |
| --- | --- | --- |
| OBS-10 | Which request warrants investigation? | Project and time range above service, status and trace ID filters. Apply runs a server search. Each row shows operation, start with zone, duration in ms, status and ID. Distinguish an empty project from no matches. Offer setup guidance or Clear filters respectively. Preserve search on return. |
| OBS-11 | Where did the wrong answer originate? | Select a trace. Show root duration and an indented span list with relative timing bars. Expand retrieval and generation to inspect permitted evidence, model, input/output token counts and estimated USD cost with pricing version. Keep missing values labeled Unknown. Show detached spans under Parent unavailable. Preserve exact timestamps and IDs in details. Never infer elapsed time by summing overlapping children. |
| OBS-12 | Was an earlier turn relevant? | Open session when a project-scoped association exists. Order turns by time with stable ID tie-breaks. Show selected turn and per-turn link. Mark unavailable content explicitly. Back returns to the same trace and span. |
| CURATE-10 | What should become a durable example? | Add example opens a draft with source IDs, permitted question and a separate editable reference. Mark generated content as observed output. Require confirmation of the reference and a final redaction preview before publishing a new snapshot. Block restricted payloads. Keep a draft on transient failure, then retry once with the same submission ID. |
| EXP-10 | Where do I define my experiment? | SDK setup shows caller code. The Experiments table reflects SDK submissions. Open a row, choose an example and cycle through repetitions to inspect the trace and individual evaluator scores. |
| EXP-11 | Can processing safely continue? | Show completed, failed, uncertain and pending item counts over the pinned total. Reopen by run ID. On uncertain dispatch show the claim and operator recovery guidance. Never imply the old worker has stopped. Keep partial runs out of completed comparisons. |
| EXP-12 | What changed? | Choose baseline then compatible candidate. Explain excluded versions. Show experiment, dataset digest and evaluator version above results. Count filters show Improved, Regressed, Unchanged and Unscored. Show filtered count over total. Changes are descriptive and confer no release approval. |
| EXP-13 | Which evidence explains a change? | Expand the item by ID. Show both variant revisions, predictions, attempts, scores and judgment status. Keep 0, Unscored, No prediction and JSON null distinct. Open the linked execution for either side. If expired, retain saved outcomes and label the trace unavailable. Return to the filtered item. |

## Interaction rules

- **Wide, 1280 px.** Keep a results list beside the span inspector. In comparison use matched columns with baseline first. Align score and status text even when outputs differ in length. Place full IDs in wrapping detail fields. Use monospace for IDs, JSON and durations.
- **Narrow, 390 px.** Move trace detail below results and focus its heading on explicit open. Stack baseline before candidate and repeat the side label, revision and score on each block. Use wrapping text and a compact timing summary. Never require horizontal page scrolling to read evidence.
- **Keyboard.** Start with project, filters, Apply and results in document order. Use native buttons, selects and disclosures. Enter opens a row, Space toggles details. Escape closes an overlay and restores trigger focus. Keep a visible outline. Move focus to the first invalid field and associate errors by ID. Pair icons and color with visible status words.
- **Async and access.** Announce loading, result count and completion in a polite status region. Avoid moving focus on background refresh. Show last refresh time when polling fails and provide Retry. On identity or permission changes abort requests, discard late responses and clear selections, evidence, draft and results. Do not put credentials, payloads or sensitive filters in URLs. Clear comparison results whenever either selection changes.
- **Human review.** Render only registered widgets against the pinned schema. Show reviewer actions only with authorization. Preserve evaluator and human outcomes separately.

## Acceptance walkthrough for QA

Proposed checks at 1280 × 850 and 390 × 850. The [comparison demo](../../examples/comparison.ts) supplies the completed runs. Session, linked traces, draft publishing and launch need additional fixtures.

1. **OBS-10–12.** Seed two projects with colliding trace IDs and one two-turn support session. Include overlapping children, a missing parent and a long ID. Tab to filters, select service, press Enter, open the second turn and expand generation with Space. Verify root time, units, detached row and return focus. Switch project during a delayed response and verify no previous evidence returns.
2. **CURATE-10, EXP-10–11.** Publish the reviewed reference, then submit the pinned dataset version from the SDK. Follow progress in the browser. Verify a retry stays attached to its original repetition.
3. **EXP-12–13.** Use Tab and select typeahead to choose baseline and candidate. Press Enter. Expect four pairs, one per category. Filter Regressed, expand returns and verify reference 30, baseline 30 and candidate 14 with score 1 → 0. Open candidate trace, return and confirm the filter. Inspect pickup and distinguish missing output from a valid null. Revoke access and verify the results clear.

Before acceptance, independently verify each story. Human checks remain for screen-reader announcements, zoom, contrast, touch target spacing and whether a reviewer can explain a regression without assistance.
