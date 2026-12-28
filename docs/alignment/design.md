# From a bad answer to a regression case

## From a comparison to a human decision

**BRIDGE-01 and FORM-01 · Proposed interaction.** This section takes precedence over the earlier sketches below. The [competitive review](experiment-evaluation-review.md) motivates a direct path from a suspicious result to independent judgment. Use the [example breakdown](../../apps/web/src/app/experiments/Breakdown.tsx) and the [assigned inbox](../../apps/web/src/app/inbox/page.tsx). The local preview cannot save decisions.

### BRIDGE-01 · Inspect and send one pair

| Decision | What the owner sees | Interaction |
| --- | --- | --- |
| Can I trust the estimate? | One line per evaluator with direction, paired count over expected examples, difference and interval. Mark a shortfall **Incomplete evidence** in words. | Use **Unscored** to locate exclusions. Name the side, repetition and cause. Keep observed failures discoverable even when the complete-pair estimate excludes the example. |
| Which answers need review? | The example ID and question once, then the baseline and candidate with full IDs, individually labelled repetition selectors and the selected predictions. Distinguish an observed JSON `null` from **No prediction**. | Open a matching example from the comparison. Switch either repetition independently. The selected outputs change while filters, point estimates and intervals remain stable. A missing judgment still leaves an answer to review. A missing prediction blocks sending and identifies the side to change. |
| What leaves this screen? | Identify the selected pair, the configured destination and the evidence reviewers will receive. Explain that reviewers see the question and answers without machine scores. | Require dispatch authority. **Send to review** creates one assignment for these two executions. The server resolves evidence and recipients. Never accept edited answer text or reviewer identities from the comparison. |
| Did the assignment arrive? | Announce progress, then show the stable task ID and an **Open review queue** link. The reviewer authenticates separately. | Suppress repeat activation while sending. If acknowledgement is uncertain, retry the same pair and recover the same task. Changing the example, repetition or comparison clears the old receipt. An empty result offers **Reset filters**. |

Keep the dispatch credential separate from the project reader and reviewer credentials. On key change or denial, discard the corresponding secret, stale selections, receipts and unauthorized evidence. Ignore late responses from prior requests. Avoid exposing task contents or keys in links. A human verdict never changes a recorded machine score.

### FORM-01 · Compose the reviewer’s workspace in the SDK

Adopt [Label Studio's interface configuration model](https://labelstud.io/guide/setup) for composing evidence, layout and controls. The TypeScript author chooses their own labels, ordering, bindings and response fields using the [registered widgets](../../apps/web/src/app/review/Review.tsx). Only the immutable, validated configuration reaches the inbox. XML import, arbitrary scripts, CSS and remote components are outside this design.

| Author's decision | Example workspace | Guardrail |
| --- | --- | --- |
| Which evidence can the reviewer see? | **Question** above **Left answer** and **Right answer**. Bind each display to a declared task field. | Show JSON or restricted text. Display markup-shaped answers as inert content. Omit machine verdicts and experiment labels. Inspect the content itself for identifying information before assigning. Neutral labels alone cannot guarantee blinding. |
| How should the workspace read? | A vertical stack contains the question, a row of answer columns, then the decision fields. | Keep the reading and tab order aligned. A layout-only revision changes the presentation version while preserving task and annotation versions. Previously issued tasks keep their original definitions. |
| What decision should be recorded? | An author might ask **Which answer follows the policy?** with choices **Left**, **Right**, **Tie**, **Neither**, then ask **What evidence supports your choice?** in a bounded text field. | Require explicit selection, with no default winner. Bind each response field once. Reject unknown widgets or invalid bindings before assignment. Preserve structured values under stable field names when the display label changes. |

An incomplete submission stays on the form. Announce the error, associate it with the field, focus the first invalid control and retain valid answers. On success show **Review saved** and allow the reviewer to reload their own revision. After a conflict or an uncertain save, offer **Reload task** before another write. Only the adjudicator can compare both reviewers' answers, record a rationale and finalize. Closing the task makes the form read-only for everyone.

### QA walkthrough for BRIDGE-01 and FORM-01

Use the [synthetic experiment fixture](../guide/app.md) at **1280 × 850** and **390 × 850**. Use side-by-side answers at the wider width. At the narrower width stack the same labels and answers in document order. Wrap long IDs and JSON, preserve visible focus and keep all controls within the viewport.

1. **BRIDGE-01.** Use Tab, Space and Enter to select Baseline then Hybrid retrieval and compare. Verify exact has 3 of 4 pairs and quality has 2 of 4. Under quality, inspect tracking's failed judgment and pickup's failed task. Verify only the missing prediction blocks review. Confirm JSON `null` remains a prediction.
2. **BRIDGE-01.** Filter exact to **Regressions**, choose returns and use arrow keys to change the candidate from repetition 1 to 3 and back. Check the answer changes from 14 to 30 and back while the interval stays fixed. Try an unauthorized dispatch and a foreign selection. Neither creates a task. Send the selected pair with dispatch authority, simulate a lost acknowledgement and retry. Verify one task and no stale receipt after a key change.
3. **FORM-01.** Try an unregistered widget and an undeclared source in the SDK. Neither may reach the inbox. For the valid custom definition, open the task with the first reviewer's key. Verify both chosen outputs and the custom control label. Submit empty, correct the focused field, complete the form, submit and reload. Verify the structured answer persisted. Switch keys while loading and check that the previous draft and history disappear.
4. **FORM-01.** Have a second reviewer disagree without seeing the first decision. Finalize with the adjudicator's key and a rationale. Reload as each reviewer, check the closed form and compare the original experiments again. Verify the estimates and intervals are unchanged.

These are proposed checks. Independent QA must record the verified revision and any gaps. Human checks remain for screen-reader announcements, focus visibility at zoom, contrast, touch spacing and whether reviewers understand the evidence they receive.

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
