# ADR 0008 — Read-only experiment comparison

Serve both endpoints under the existing authenticated project scope.
Project keys can now read saved experiment contents. Rotate or restrict
distributed keys before enabling this build. Use synthetic projects only.
The browser keeps the key in memory and sends it in Authorization. The
Next.js handlers forward requests to fixed loopback endpoints with no
cookies, redirects or response caching.

GET /api/v1/runs returns completed summaries for that project, including
dataset and evaluator versions. Partial jobs remain hidden. This pilot
reads and verifies full snapshots before projecting metadata. Large
projects need pagination and indexed metadata before wider use.

POST /api/v1/compare takes JSON with baseline and candidate run IDs.
An unavailable or inaccessible ID yields 404. The server calls pairRuns,
which requires distinct runs in one project and experiment, identical
dataset and evaluator identities and versions, and matching item IDs.
An incompatible pair yields 409. Return items in baseline order, with
candidate outcomes looked up by ID. Omit parameters and rationale text.

Scores are binary with higher values preferred. A higher candidate score
is improved, a lower one regressed and equal scores unchanged. A missing
score on either side is unscored. A valid JSON null prediction is still
an output. Counts describe these runs only. They provide no estimate of
statistical significance or generalization to unseen items.

Changing a key clears all loaded project data. Changing a selection
clears previous pairs. Cancel outstanding requests and ignore late
responses. An authorization failure clears the loaded runs and results.
