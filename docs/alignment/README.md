# Trace to experiment

**Proposal · 16 December 2026** · Baseline [0e8ee5e](https://github.com/JulienDemarque/evaluation-framework/tree/0e8ee5e)

A support assistant returns a technically successful response with the wrong policy. Can an engineer explain why, preserve a reviewed test case and see whether a new variant makes the same mistake?

1. [Product spec and eight stories](product.md) define who needs each decision, what can fail and how to prioritize delivery.
2. [Interaction design](design.md) maps each story to the evidence, navigation and accessible states it needs. It links to public examples from Langfuse and Phoenix.
3. [Architecture and API comparison](architecture.md) maps the upstream repositories to our entities, proposed endpoints, permission checks and migration order.
4. [QA matrix](qa.md) separates existing coverage from the positive, negative and recovery journeys needed for acceptance.

## Try the design

Open [workbench.html](workbench.html) locally in a browser. It is self-contained. On GitHub download the file first. No login, network, data storage or model calls are required.

- Open **Inspect trace** and compare the retrieved sale policy with the standard-order question.
- Choose **Add example**, enter **30** days and confirm the redacted reference. The mock rejects 14 so the reviewer can exercise error recovery.
- Publish the simulated snapshot, launch the synthetic run and advance it to completion.
- In **Compare**, choose **Regressed** and open the candidate trace. Return to the item, then switch to **Unscored**. The denominator stays at three scored pairs from four items.

The prototype uses abbreviated IDs and a fixed fixture. Each tab can also be opened independently. Search is local, permission and retention scenarios are specified only, and no write or dispatch occurs. Reloading resets the flow. The [existing comparison demo](../../README.md#compare-synthetic-experiment-runs) exercises the real API separately.

After installing the repository dependencies and Playwright Chromium, run `node docs/alignment/check.mjs` for the design smoke test. Set `DESIGN_OUTPUT` to an existing directory for screenshots. This check covers the model interaction at 390 and 1280 pixels. Product acceptance still requires implementation and independent verification.

## What to build first

Deliver OBS-10 and OBS-11 together with synthetic telemetry and the existing read boundary. EXP-12 can proceed independently on the existing paired result contract. Do not enable trace capture of arbitrary payloads. Introduce explicit writer identities, reviewed field selection and idempotency before CURATE-10 or launch. Preserve the M3 review work and use the same identity and audit boundaries for reviewers.
