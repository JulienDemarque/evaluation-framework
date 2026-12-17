# ADR 0010 — Independent review and adjudication

## Trust boundary

Only trusted application code may create a task. Pin the project, queue,
task ID, immutable target, creator, assignees, adjudicator, task data and
all three definitions before publication. The target identifies a dataset
item or observed event by a stable application reference. It grants no
permission to read the original record.

Use a separate reviewer credential map for the synthetic pilot. The server
derives project and actor from the bearer credential. Reject collisions
with trace or project keys, including within the reviewer map. Authorize
every read and write against the stored assignment. Never accept actor,
project, timestamp or role from a submitted decision. Never log keys,
task bodies or corrections. Use separate project-scoped identities in any
future external authentication adapter.

## State and concurrency

The first immutable task record is the assignment event. Reviewers see
their own revision history only. Assign a distinct adjudicator. Each
decision appends a revision with a server timestamp. Revalidate the
annotation against the pinned definitions and reject mismatched versions.
Corrections preserve past revisions. A failed write leaves no event.

Serialize submissions per task under a PostgreSQL row lock. Check expected
reviewer revision inside the transaction. Require an exact vector of the
latest reviewer revisions before adjudication. Never silently resolve a
conflict against a newer answer. Finalization appends a separate decision
with rationale and closes the task to additional writes. Keep the original
independent answers for agreement analysis.

The queue is for synthetic tasks only. The preview stays local. Do not
infer a human sign-off from scripted decisions. Follow ADR 0005 backup
and recovery guidance for additive schema upgrades.


## Local integration

Migration 4 adds review_tasks and review_events. The application only
inserts records. Database owners can still modify them. The task checksum
protects the serialized definition and task against accidental changes.
It does not authenticate database administrators. Assign at most 32
reviewers. Trusted code calls `store.reviews.assign({project, actor}, assignment)`.
See [the synthetic integration fixture](../../e2e/queue.spec.ts) for the full
assignment, credentials, two reviews and adjudication.

Configure TRACE_KEYS for normal application startup. REVIEW_KEYS is an
optional JSON array of objects with project, actor and key fields. Use a
unique, random 32–128 character base64url token per identity. Keep keys
out of source and use synthetic projects only. Removing a key requires
restarting the pilot process. Without REVIEW_KEYS no review routes mount.

- GET /api/v1/reviews lists scoped summaries with queue, ID, role,
  submitted and closed flags.
- GET /api/v1/reviews/{id} returns pinned task details and allowed events.
  Only the adjudicator gets the roster and all revisions.
- POST /api/v1/reviews/{id} takes JSON up to 1 MiB including the envelope.
  Send kind, versions and annotation. Reviews use kind review and
  expectedRevision starting at zero. Resolutions use kind resolution,
  rationale and expectedRevisions mapping every reviewer ID to the
  inspected revision. An accepted event includes actor, revision and at.
  The byte limit is separate from schema character limits. Do not assign
  forms near that limit without checking encoded payload size.

Use bearer authorization. Missing credentials return 401. Unassigned
tasks or actions return 404. Reload on 409 and inspect the current state
before revising. Never auto-retry a decision. Invalid annotations return
422. Malformed submissions return 400. Oversized requests return 413.
