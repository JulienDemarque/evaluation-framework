# 0019 · Explicit adjudicator curation

## Purpose

A trusted application authenticates the assigned adjudicator and checks their permission to publish a new dataset inside the project. Only then may it call `store.curate`. Human corrections can disclose sensitive information. Explicitly review the selected inputs and answers before publication. Use synthetic data until authorization and disclosure policies are enforced at a network boundary. No new endpoint or automatic promotion is enabled.

## Selection and lineage

Supply a curation ID and a nonempty selection of task IDs from one [escalation](0018-review-escalation.md). Require one completed text prediction per selected example. Choosing a repetition is a human decision. Duplicate examples and unresolved tasks reject the entire request. The destination dataset ID must differ from the source. Use a dedicated destination namespace and provision its access separately.

The service verifies the escalation checksum, project, actor, membership, archived execution, target, evidence, versioned schema and final review revision vector. Source records are immutable after adjudication. The corrected-text-v1 mapping uses the archived text when the final decision accepts it and the adjudicator's required text correction otherwise. Reviewer drafts and rationale never enter the dataset. Preserve the input and example ID and use original dataset order regardless of selection order.

Store the destination dataset version separately from the curation identity. Two decisions can produce identical rows, and different dataset IDs can share a content digest. Provenance includes the operator, mapping, source and destination identities, schema versions, experiment and escalation digests and per-example task, trace, repetition, reviewer revisions, resolution revision, decision digest and answer source. The checksums detect accidental changes. They do not authenticate an untrusted database.

## Persistence and use

Migration 8 creates a project-scoped manifest with foreign keys to the source escalation and destination snapshot. Publish both destination and manifest inside one transaction. An identical retry recomputes and verifies the existing publication. Changed evidence or a changed destination under the same curation ID conflicts and rolls back any new rows. Retain the original request to retrieve the report through replay. The snapshot is available by project, destination ID and version through the dataset store. For rollback restore the pre-upgrade backup in isolation, reconcile newer decisions and publications, and verify the restored version ledger before switching traffic.

Run both variants against the curated snapshot. Pair only matching dataset IDs and versions. Treat results as regression checks on a selected set. Selection by uncertainty and prior failures makes this set unsuitable for estimating general performance without additional sampling assumptions.
