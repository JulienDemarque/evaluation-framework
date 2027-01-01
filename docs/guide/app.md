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
- The name `__proto__` is reserved. The API rejects it anywhere in the project key configuration.
- Omit either role to disable it. Each project needs at least one role. Keep keys unique across all projects, roles and reviewer accounts. Keep them out of shared logs, source control and screenshots.

**Upgrade or rotate.** A legacy string value for a project still grants both operations. Replace it with the role object above using fresh secrets. Stop every old instance, update the API and clients, then restart. Check that the old key and the collector both receive HTTP 401 on `GET /api/v1/traces` and that the new read key receives 200. Send a synthetic batch with the new collector key and check for HTTP 200. Keys have no automatic expiry.

If configuration fails, check for misspelled roles, empty objects and duplicated keys. Restore the last working role configuration with uncompromised keys and restart. Older builds require a combined key, which increases access. Keep collection and analysis offline if that would give a client unwanted permissions. Restarting the example discards its in-memory traces.
