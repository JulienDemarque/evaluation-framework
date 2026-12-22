## Review an answer with your team

The synthetic assistant says a standard order has a 14-day return window. The retrieved policy gives standard orders 30 days and sale items 14 days. Use this case to practice correcting an answer, then resolve two reviewers' disagreement.

### Try the form without a key

1. Open [Review preview](http://127.0.0.1:3000/review) with the demo running.
2. Choose **No** for **Is the answer supported?**, **Contradiction** for **Evidence match** and **1** for **Answer quality**.
3. In **Corrected answer**, enter “Return standard orders within 30 days of delivery.”
4. Choose **Validate preview**. Inspect the **Validated annotation**. The preview stays in your browser and saves nothing to the queue.

### Submit two independent reviews

Open [Review queue](http://127.0.0.1:3000/inbox) in three tabs. Use the separate **alice**, **bob** and **judge** keys from the [demo setup](README.md). In each tab enter the matching **Reviewer key**, choose **Open queue** and select **returns-1280**. Use this same task on every screen size.

1. In Alice's tab, simulate a reviewer who overlooked the standard-order policy. Choose **Yes**, **Complete** and **5**, then **Submit review**. Look for **Review saved**.
2. In the judge's tab, choose **Reload task**. Check that Bob is still pending.
3. In Bob's tab, use the correction from the preview and choose **Submit review**. Each reviewer sees only their own revisions. Before a final decision, **Update review** saves a new revision.

### Resolve the disagreement

1. In the judge's tab, choose **Reload task**. Compare both reviews with the retrieved policy.
2. Enter a **Rationale** explaining why the standard-order rule applies. Choose **No**, **Contradiction** and **1**, then enter the 30-day correction.
3. Choose **Finalize decision**. Check for **Decision final**. Reload the task in the other tabs to see the closed, read-only state.

### Recover from a failed save

If you see **Conflict** or **Save uncertain**, choose **Reload task** and check the saved revisions before trying again. Reloading or changing keys clears unsaved edits. If access is denied, use a reviewer key from the current demo session. Restarting the demo clears all reviews.

The demo uses preassigned tasks. Finalizing one does not change the benchmark or the [experiment comparison](app.md).

### When a saved decision cannot be verified

If reloading keeps failing, pause work on that task. Give the operator the task ID and failure time through a private channel. Keep keys and review text out of bug reports. A task can still appear in the queue even when its history fails verification. The app blocks reading or extending that history, scoring judge agreement and creating a benchmark from the affected decision.

For operators, stop writers and take a verified backup before upgrading to schema 9. The upgrade checks the actor, revision and decision type against each saved event, then records checksums. It cannot tell whether the text was already wrong. Keep independent backups because checksums also cannot detect a deleted row or a privileged writer replacing both data and checksum.

If verification fails, keep the affected database offline, restore a known good backup in isolation and verify the task history against the original records. Check for newer decisions that would be lost before planning recovery. Never regenerate checksums to clear a failure. Use a matching pre-upgrade backup if reverting to the previous server.
