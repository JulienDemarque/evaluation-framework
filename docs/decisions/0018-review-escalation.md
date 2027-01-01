# 0018 · Escalating uncertain executions to review

The application that runs an SDK experiment can request human review after archiving its completed results. Only a trusted operator may call `store.escalate`. The dashboard and HTTP API cannot initiate assignments. The caller authenticates the operator, checks project membership and verifies that the chosen reviewers can see the specified fields. Use synthetic projects only.

## Selection and disclosure

An invocation pins the archived experiment, dataset version, evaluator identity and version, an operator-defined policy version, inclusive probability band, two different reviewers and a separate adjudicator. The operator must explicitly declare the higher-is-better [0,1] evaluator as a probability. The declaration cannot establish that the scores are calibrated. Version the policy whenever its interpretation changes.

The unit is one execution trace. Repetitions of one example can produce multiple assignments. Skip failed tasks, invalid scores and evaluator failures and count each separately. Count scored executions outside the band. Return the total, selected count, task IDs in archive order, compiled schema versions and policy to the operator. Selection can bias estimates and repeated examples can be dependent. Preserve the full archive for evaluation.

The `input-output-v1` projection discloses the example ID, repetition, entire input and entire output as JSON. The inbox also shows a neutral task ID and queue, creator and the experiment/trace target. Never embed sensitive data, scores or references in approved payloads or identifiers. This projection does not redact nested content. It omits separate references, parameters, score records and policy details. Reviewers cannot see one another's decisions. A negative vote requires a text correction. Only final adjudications can supply judge reference decisions in [ADR 0016](0016-review-calibration.md). No automatic benchmark promotion occurs.

## Delivery and recovery

Migration 7 adds a project-scoped invocation ledger referencing the archived experiment. It stores the report and checksum. A single transaction claims the invocation and creates every assignment through the versioned review validator. A conflict waits for the first transaction to commit or abort. A subsequent statement checks the exact stored report before acknowledging a retry. Reusing the key with different evidence, ownership, policy or recipients fails. An empty selection still reserves the key. Invalid evidence rolls back the claim and every new assignment. A new invocation intentionally creates a separate review round.

Retry an uncertain acknowledgment with the original invocation and plan. Never change the key to bypass a conflict. Check the original archive and schema versions first. The pilot uses a single transaction for the entire selection and assumes small datasets. Before upgrades back up the database and test restoration. Older binaries reject schema 7. For rollback restore the pre-upgrade backup in an isolated database and reconcile any intervening decisions before switching traffic. Do not drop the ledger or reuse task IDs.

The PostgreSQL race and restart test uses two pools and a disposable database. Browser tests use isolated Fastify handlers via Playwright routing and verify the actual inbox, authentication, corrections and adjudication at both widths. Run `npm run verify` to include the existing same-origin proxy tests and all journeys.
