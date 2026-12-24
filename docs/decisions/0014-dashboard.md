# ADR 0014 — Read-only experiment dashboard

An operator can opt into SDK archive reads with EXPERIMENT_DASHBOARD=1. Existing project bearer keys then grant access to dataset inputs, references, outputs, evaluator scores and trace identifiers within their project. Review key distribution first. Only use synthetic projects. Reviewer credentials grant no dashboard access. Disable the flag and restart to remove the route. This change has no migration.

The browser uses a fixed same-origin proxy. POST /api/v1/experiments accepts an empty object for summaries, an id for detail or ordered baseline and candidate IDs for comparison. POST keeps identifiers out of URLs. The server derives project scope from authentication and omits task parameters. It calls the local comparison method without storing a new analysis. The browser checks for the expected root span ID before displaying trace evidence. Unavailable spans do not invalidate the archived outcome.

Reject oversized requests and archives rather than presenting a partial comparison. The request limit is 4 KiB. [DASH-02](0023-experiment-pages.md) supersedes the original 100-experiment list limit. The reader allows 8 MiB of combined experiment records and 4 MiB per requested dataset for detail and comparison. Comparison limits baseline evaluator count times dataset size to 1,024 to bound synchronous resampling. Lists verify indexed summaries. Before broader release, isolate compute, and enforce disclosure rules and ingestion recovery separately.

## SEGMENT-01 · Example breakdown

The browser explicitly adds `includeExamples: true` to an ordered comparison. Summary requests omit the flag and retain their original response shape. The same project credential, opt-in deployment flag, archive limits and pairing checks apply. The response carries one ordered array of example IDs shared across evaluator rows to avoid duplicating long identifiers. Each compatible evaluator has a row for every ID in that order. Each side includes either a complete repetition mean or the first missing repetition number and its recorded status. Task payloads, trace IDs, references and parameters stay out of this projection.

The count plot groups the matching IDs by the evaluator’s direction using unrounded means. Missing scores on either side make the pair unscored. Substring matching is case insensitive. The selected outcome narrows the table. Counts and example means are descriptive. No intervals are computed for interactively chosen subsets, which can be biased. Metadata cohorts and saved segments require future dataset contracts.

Classify means as unchanged when the absolute difference is at most eight machine epsilons times the larger absolute mean. This limits false changes from summation order without imposing an absolute cutoff on small scores. The tolerance applies only to descriptive outcome labels.
