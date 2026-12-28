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

### If something looks wrong

- **Access denied** — use the project key from the current demo session. Reviewer keys only open the review queue.
- **Incompatible experiments** — select two experiments from the same dataset snapshot with the same repetition count. **Single pass** runs each example once and cannot be paired with **Baseline**.
- **My experiment is missing** — the demo lists experiments archived in its own temporary store. Running the [TypeScript SDK](sdk.md) locally does not upload results.

### Separate collector and analyst keys

The guided demo supplies a read-only project key. Use that key for the explorer, run comparisons and experiments. Use the separate reviewer keys for assigned tasks. If a collector key gives **Access denied**, ask the project operator for a read key.

For a local synthetic project, generate two independent secrets in a private shell. This example starts the API with temporary storage. Stop the guided demo first.

```sh
READ_KEY=$(openssl rand -hex 32)
INGEST_KEY=$(openssl rand -hex 32)
TRACE_KEYS="{\"demo\":{\"read\":\"$READ_KEY\",\"ingest\":\"$INGEST_KEY\"}}" \
  TRACE_DIR=memory:// node --import tsx apps/api/src/server.ts
```

- Give the exporter only `INGEST_KEY` as a bearer token for `POST /v1/traces`. It can submit spans for this project.
- Give analysts only `READ_KEY`. It exposes project traces, completed runs and their comparisons, including inputs, references and outputs. Archived SDK experiments also require `EXPERIMENT_DASHBOARD=1` on the regular API.
- Omit either role to disable it. Each project needs at least one role. Keep keys unique across all projects, roles and reviewer accounts. Keep them out of shared logs, source control and screenshots.

**Upgrade or rotate.** A legacy string value for a project still grants both operations. Replace it with the role object above using fresh secrets. Stop every old instance, update the API and clients, then restart. Check that the old key and the collector both receive HTTP 401 on `GET /api/v1/traces` and that the new read key receives 200. Send a synthetic batch with the new collector key and check for HTTP 200. Keys have no automatic expiry.

If configuration fails, check for misspelled roles, empty objects and duplicated keys. Restore the last working role configuration with uncompromised keys and restart. Older builds require a combined key, which increases access. Keep collection and analysis offline if that would give a client unwanted permissions. Restarting the example discards its in-memory traces.

### Compare experiments on different pages

In projects with more than 25 archived experiments, use **Next page** and **Previous page** above the experiment table. The list is ordered by experiment ID. Use the ID beside a name to distinguish repeated names. The small guided demo fits on one page. Experiment names and task versions longer than 256 Unicode code points show a truncated label. Use the experiment ID to distinguish variants. Full labels remain in the SDK archive.

1. Select the baseline. Move to the page containing the candidate. Check the baseline tag to confirm that your first choice is still selected.
2. Select the candidate and choose **Compare selected**. Check the two experiment IDs in the comparison headings. The estimates and intervals use all eligible examples in that pair, regardless of which page is visible.
3. Use the × button on a selection to remove it without going back to its page. If you remove the baseline, the remaining experiment becomes the baseline.

If a page request fails, retry the same navigation button. Changing your key or losing access clears the list and selections. **Load experiments** restarts from the first page and clears the pair. Use it to find new experiments that sort before your current page.

### Send selected outputs to review

1. In the [local demo](README.md), compare **Baseline** and **Hybrid retrieval**. Look for **Incomplete evidence**. Choose **quality** and **Unscored**. Tracking has an answer despite a judge failure. Pickup has no prediction on candidate repetition two, so that pair cannot be sent.
2. Reset filters. Choose **Inspect** for **returns**. Select baseline repetition three and candidate repetition one. Check the two answers, 30 and 14. The intervals above still describe the full paired comparison.
3. Check that everyone assigned may see the entire question and both outputs. Enter the separate **Dispatch key** from the demo terminal. Choose **Send to review**. Keep the task ID. If confirmation is interrupted, retry with the same pair and unchanged assignment configuration.
4. Choose **Open review queue**. Use the individual demo keys for Alice and Bob in separate tabs. Find the task ID and submit a preference, explanation and confidence rating. As judge, read both decisions, complete the form and enter a rationale to finalize. Reviewers see their own submissions. The comparison stays unchanged.

See [Annotation UI](annotation.md) to change the form in TypeScript. The demo uses a fixed team and an in-memory store. An operator must configure dispatch explicitly in a trusted server integration. A standard read key alone cannot create tasks.
