# ADR 0007 — Durable prediction jobs

Use the same project and run primary key as immutable history. Migration 3
adds one nullable job column. Existing snapshots remain unchanged. New jobs
reserve the run ID at submission, using the existing dataset foreign key.
Only a final atomic update makes the ordered results visible in history.
A separate queue would require coordinating two sources of run identity.

## Trusted worker protocol

Authorize the project before using this library. Save the dataset first.
Supply the same trusted predictor implementation for the pinned variant
and version on every worker. The library cannot verify executable identity.
Keep run IDs in the caller's durable work list.

1. Call `store.jobs.submit(project, experiment, dataset, maxAttempts)`.
   Repeating the same submission returns its snapshot. Conflicts fail.
2. Call `store.jobs.step(project, runId, predict)` once per item while ready.
   Only use retries for idempotent predictions. Each attempt persists a
   unique claim before invoking the predictor. No transaction waits for
   prediction. Concurrent workers must inspect again after a conflict.
3. After a restart call `store.jobs.inspect(project, runId)`. Completed
   jobs can be read through history. Ready jobs resume at the next item.
   An uncertain job has an outstanding claim. A worker may still be active.
   Check worker liveness and any external receipts before intervening.
4. A trusted operator may abandon the item with
   `store.jobs.resolve(project, runId, claim, operator)`. Use the current
   claim and authenticated operator ID. This records a missing score,
   the attempt and the decision time. It cannot cancel external work.
   Late results and stale retries fail their conditional update.
   The abandoned item is never automatically repeated.

Each update matches project, run ID, prior checksum and claim state.
Checksums cover pending attempt metadata and partial results. Final
snapshots use the history checksum. Only trusted processes may write.
The pilot rewrites a growing snapshot per attempt and reads the dataset
per step. Measure this overhead before scaling. Durable provider billing
and judge recovery require separate reconciliation.

Back up before upgrading and stop older workers first. Older binaries
reject version 3. Recover using a compatible binary or a verified backup.
Reconcile outstanding calls before resuming from a backup.
