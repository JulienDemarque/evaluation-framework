# ADR 0015 — Durable SDK execution claims

The optional checkpoint argument adds restart recovery to the sequential SDK runner. The default runner remains in memory. Trusted application code binds the project and a stable invocation key. No checkpoint methods are exposed to HTTP. Authenticate writers, restrict fields and enforce quotas before allowing network submissions.

Migration 6 adds sdk_invocations and sdk_slots under the startup lock. It preserves existing experiments and analyses. Back up before upgrading. Old binaries reject version 6. To roll back, stop writers and restore the earlier backup separately. Reconcile external effects before resuming from a backup that may lack committed claims.

Registration pins the saved dataset digest and the canonical plan, including versions, parameters, evaluator order, scales and repetition count. The winning insert supplies the experiment ID. Callback implementations cannot be compared. Callers must version every behavioral change. Reusing a key with a changed plan fails before dispatch.

A slot is one example and one repetition. Insert its unique claim before any task or evaluator runs. After evaluation, a conditional update records the complete result and checksum. A second worker either sees completed evidence, encounters an unresolved claim or loses the insert race. No time-based lease can cause a replay. A crash before a task starts can still leave an unresolved claim. A lost completion acknowledgment is recoverable by reopening the same invocation. This does not guarantee exactly-once external effects.

An operator may record a verified failure against the observed trace with a nonblank identity and reason. That action competes with the original worker for the same terminal update. It cannot cancel an in-flight external request. Leave ambiguous outcomes blocked. Recovery of externally confirmed successes without local evidence is future work.

Store only synthetic outputs and non-sensitive reasons. Journal data outlives trace expiry and is retained separately from the explicit completed archive. The dashboard reads only that archive. No automatic cleanup runs. Checkpointing loads the full completed prefix, so it is suitable for bounded experiments.

Encode example IDs as canonical JSON text to preserve embedded NULs and lone surrogates. Index their digest so long IDs do not exceed PostgreSQL index limits. Check the exact ID too on completion. Verify slot checksums including identity and audit fields before inspection or restoration. Project, invocation and audit fields must be nonblank PostgreSQL-safe text.

## Restored prefix validation

Before claiming a new slot, the SDK copies the returned prefix and checks it against the planned example order and repetition count. Missing registration, gaps, trailing entries, noncanonical trace or span IDs and duplicate trace IDs stop recovery before task or evaluator calls. Stop and inspect the source journal if validation fails. Starting over with a different key can repeat external effects. The trusted checkpoint provider still owns plan binding, payload integrity and atomic claims.
