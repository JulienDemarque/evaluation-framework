# Dataset and experiment workbench

**17 December 2026 · Interactive design.** Experiment authors supply tasks and evaluators through their SDK. The web app is where teams inspect data, investigate individual executions, compare results and review evidence.

[Open the prototype](workbench.html) locally. It uses synthetic in-memory data. The SDK code is illustrative and the computed intervals are previews. The production SDK, persistence of repetitions and validated statistical analysis are pending.

1. Open **Hybrid retrieval** and choose **Standard return window**. Cycle through three repetitions. Inspect each trace and compare the current score to the example mean. Review one execution.
2. In **Experiments**, select two rows and choose **Compare selected**. The selection order sets the baseline. Swap it to reverse the direction.
3. Compare exact match with groundedness. A missing score excludes pickup from the groundedness interval only. Change the evaluator below the summary to see the excluded example.
4. Open an example to inspect both sets of outputs. Each trace belongs to a single repetition.
5. Use **SDK setup** for the proposed caller interface. See [Python and TypeScript examples, SDK references and statistical assumptions](sdk.md).

The [earlier trace lab](trace-lab.html) preserves the trace inspection and curation exercise. Its browser launch simulation is historical and superseded by the SDK contract. The [running comparison demo](../../README.md#compare-synthetic-experiment-runs) uses the current API and single-run model.

## Implementation references

Read the [Langfuse and Phoenix experiment and evaluation review](experiment-evaluation-review.md) for the comparison workflow, evidence gaps and proposed priorities.

- [Product stories](product.md) and [interaction design](design.md)
- [Entity, repository and API comparison](architecture.md)
- [QA matrix](qa.md)

After installing dependencies and Playwright Chromium, run `node docs/alignment/check.mjs` to exercise both prototypes at 390 and 1280 pixels. Set DESIGN_OUTPUT to an existing directory for screenshots. These checks do not establish application acceptance.
