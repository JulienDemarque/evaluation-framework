# ADR 0011 — Caller-defined experiments

The TypeScript workspace exposes a local ExperimentClient. The caller supplies trusted code for the task and each evaluator. No code crosses a network boundary. The SDK performs no automatic retry, dispatch to model providers or persistent writes. It returns a frozen result in memory. Large plans must fit in memory. Callers own limits and side effects in their callbacks.

Recompute the snapshot with the same canonical dataset codec as the API before dispatch. Copy task parameters, evaluator descriptors and callback references. The caller must version changes to callback behavior and captured state. Give the task input, explicit parent context and execution metadata. Give evaluators the reference and prediction as well. Inputs and outputs use the lossless JSON contract.

Each invocation has a fresh ID. Within it the example ID and one-based repetition identify a planned execution. The SDK opens one OpenTelemetry root for the slot. Child spans use the supplied context explicitly. No payloads or exception strings are added to the root. Invalid and reused trace identities abort dispatch. A tracer supplied by the caller owns sampling, export and shutdown. A trace ID does not imply that a backend has retained the span.

Record every evaluator outcome separately. A missing prediction invalidates all its scores. A throwing or out-of-range evaluator loses only its own score. Preserve a valid null prediction and numeric zero. Treat partial scoring as an error on the span. The full manifest pins scales and directions. Never treat repeated outputs as independent examples.

This local result is not an upload protocol. [ADR 0013](0013-analysis-history.md) permits trusted local archival of completed results. Before network ingestion, add authorized registration and immutable per-slot writes, enforce redaction and record attempts independently from repetitions. A second invocation does not resume an earlier one. Keep the existing single-output history contract intact. No schema change is required for this step.
