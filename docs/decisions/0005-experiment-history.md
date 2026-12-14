# ADR 0005 — Immutable experiment history

Store completed runs separately from traces. Migration 2 adds two tables
under the existing migration lock. A composite foreign key references an
exact dataset version in the same project. Retention deletes only spans.
Dataset versions and runs persist until the operator removes the database.
Use only synthetic inputs, outputs and parameters. Back up the database
before upgrading. Older binaries reject the newer ledger, so recovery
requires a compatible build or restoration of the prior backup.

Keep the initial API small and library-only. Supply an authorized project ID,
an imported dataset and the result of evaluate. Save the dataset first.
Dataset retries are idempotent and duplicate run IDs fail within a project.
The store snapshots the complete run including failed items and attempts.
It rechecks dataset digests and run checksums and identity on read. These
checks detect accidental corruption. They do not authenticate arbitrary
data or replace request validation. Only trusted processes may write here.

The JSON text format keeps keys and numeric representations intact.
Rehydrated objects are frozen. This is suitable for small pilot datasets.
Large runs will need incremental writes and resumable jobs. No provider
calls, arbitrary code execution or external JSON imports occur on read.
