## Compare experiments in the app

Does hybrid retrieval improve the support assistant? Use the four synthetic questions from the [demo setup](README.md) to see how a better average can hide a worse answer.

### Inspect one example

1. Open [Experiments](http://127.0.0.1:3000/experiments), enter the demo **Project key** and choose **Load experiments**.
2. Open **Hybrid retrieval** and select **returns**. The reference is 30 days. The three repetitions produced 14, 14 and 30, so only the last answer earned an exact match.
3. Choose **Trace 1**. Find the experiment execution and the `policy.lookup` span. Choose **Trace 2** to see **Trace unavailable**. The demo deliberately expires this trace while keeping its output and scores.
4. Select the example starting with **pickup-**. The first repetition returned a valid JSON `null`. The second shows **No prediction** because the task failed.

### Compare two experiments

1. Check **Baseline** first, then **Hybrid retrieval**. Choose **Compare selected**. The first selection sets the baseline. Each difference is the candidate mean minus the baseline mean.
2. Read **Paired examples** for each evaluator. The app averages repetitions within each example. An example counts only when both experiments have every score for that evaluator.
3. For **exact**, the pickup failure leaves **3 / 4** pairs. The mean rose from 0.667 to 0.778. For **quality**, a missing evaluator score on tracking leaves **2 / 4** pairs. The mean fell from 0.750 to 0.667.

Both 95% confidence intervals include zero. These data are consistent with changes in either direction. The bootstrap resamples examples and assumes they are independent. The intervals apply to each evaluator separately, without adjustment for multiple comparisons. Few pairs and selective failures limit what you can conclude.

### Find the regression

Under **Example breakdown**, choose **exact** in **Evaluator** and select **Regressions**. The **returns** score dropped from 1 to about 0.333. Switch to **quality** and select **Unscored** to distinguish the tracking evaluator failure from the pickup task failure.

Type `track` in **Example ID** to narrow the list. The filter leaves the comparison and intervals above unchanged. Choose **Reset filters** to restore all rows.

### Trace a LangChain agent

From the repository root, use `uv` and Python 3.11 or newer to inspect a
synthetic agent run. The first invocation downloads Python dependencies.
The example calls a local tool through a scripted model. It needs no
provider credentials.

```sh
uv run examples/langchain_trace.py --json
```

This prints seven spans without sending them. Look for two `LocalPolicyModel`
calls and one `lookup_policy` tool call under `returns_agent`. OpenInference
captures the hierarchy. The example drops prompts, responses and tool
arguments before export. Service and operation names remain visible.

To send a fresh run, use a local project with ingestion enabled. In a private
shell set `TRACE_KEY` to its ingest key, then run the command below without
`--json`. It posts to the loopback API on port 4000 unless you set
`TRACE_API_PORT`.

```sh
uv run examples/langchain_trace.py
```

Open [Trace explorer](http://127.0.0.1:3000/), enter the same project's read
key and choose **Load traces**. Filter by the printed trace ID and select it.
Filter operations by `TOOL`, then press Tab and Enter to read the span ID,
parent, offset and duration. Clear the filter to compare both model calls
on the same timeline. Local timings reflect the scripted model.

The badge beside **Recent traces** counts the IDs matching your filter.
Press Tab from the project key to **Load traces** and press Enter. Tab
again to filter by trace ID. Select a result with Enter, then use the
operation filter inside the selected trace. Changing the key clears the
previous project's results.

### If something looks wrong

- **Access denied** — use the project key from the current demo session. Reviewer keys only open the review queue.
- **Incompatible experiments** — select two experiments from the same dataset snapshot with the same repetition count. **Single pass** runs each example once and cannot be paired with **Baseline**.
- **My experiment is missing** — the demo lists experiments archived in its own temporary store. Running the [TypeScript SDK](sdk.md) locally does not upload results.
