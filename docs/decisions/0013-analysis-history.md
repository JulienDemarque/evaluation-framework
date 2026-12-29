# ADR 0013 — Archive completed experiments and analyses

Migration 5 adds sdk_experiments and paired_analyses under the existing migration lock. Each record uses a project-scoped primary key. Composite foreign keys bind experiments to the exact dataset snapshot and analyses to both ordered source records. Existing single-output runs are unchanged. Back up before upgrading. Previous binaries reject ledger version 5. To roll back, stop writes and restore the pre-upgrade backup to a separate database. Retain the newer database for recovery.

Only trusted application code may supply a project and completed local SDK results. The HTTP store interface excludes these methods. The SDK validates the execution grid, trace identities and score alignment. A caller can still fabricate results. Do not expose these methods directly to untrusted input. Approval of stored fields and redaction must precede network ingestion. Use synthetic projects only.

Serialize before asynchronous work. Each publication is one immutable insert. Unique constraints arbitrate competing writes. A retry reads the committed winner and checks identical experiment content or the ordered source checksums. A new analysis method needs a new analysis ID. Retries return original evidence without recomputing estimates. SHA-256 over canonical JSON detects accidental corruption but offers no protection against an attacker with database write access.

Trace expiry preserves experiment outputs, trace references, parameters and score evidence. A reference alone cannot guarantee a trace remains available. Analysis records preserve the versioned report, sources, timestamp and checksum. No automatic archive deletion runs. Plan retention and erasure separately before use with customer data.

This archive begins after local execution completes. It cannot recover callbacks interrupted before publication. Registration, per-slot checkpoints, uncertain-dispatch recovery, authenticated uploads and bounded dashboard reads remain separate steps.
