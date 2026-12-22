# 0021 Protect individual review events

A task checksum covers the assignment. A curated dataset captures the selected correction only when published. Neither catches a stored vote or resolution changed between submission and first use.

Schema 9 binds the exact body text and project, task, actor, revision, kind and sequence to a SHA-256 digest over a PostgreSQL JSON array. Insert triggers stamp the digest. Updates never refresh it. The migration validates legacy identity fields in batches of 100 using JavaScript to preserve escaped NULs and lone surrogates. It backfills checksums in the same transaction. The server suppresses database error details during startup. An inconsistent identity aborts the upgrade. Allow downtime for an exclusive table lock and space for rewriting existing events. Previous binaries reject schema 9.

Check all events on scoped detail reads, even votes invisible to the caller. Check again under the task lock on submission. Preserve existing authorization and generic errors. Alignment and curation consume checked details. Queue metadata remains a cheap index and makes no integrity guarantee. Checks scale with event bytes for a single task.

This detects accidental changes to retained rows. It trusts the migration baseline, database and writers. Whole event deletion, moving an event out of the queried scope and malicious recomputation require independent evidence such as an externally anchored log. See the [operator recovery steps](../guide/review.md).
