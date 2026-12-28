# 0024 · Review two archived executions

The SDK author supplies a trusted [annotation definition](../guide/annotation.md). The server compiles it again at startup and validates the fixed comparison projection. Task data, widget tree and structured answers have separate versions. The renderer accepts only registered widgets. An SDK callback never runs in a reviewer's browser.

## Sending evidence

The dashboard requires project read permission. A selection identifies two experiments and one example. Inspection returns the shared input and repetitions on each side. Dispatch additionally requires one positive repetition number per side and a separate dispatch credential for the configured project. A task failure has no output. A valid JSON null and a completed task with a judge error remain eligible.

The server checks project, snapshot and repetition compatibility, loads both executions from the verified archive and resolves the recipients from operator configuration. Recipients must be distinct registered actors for that project. The client cannot set the task, recipients, mapping or rubric. Reviewers receive the full input and selected outputs with neutral labels. A deterministic hash of the ordered selection and trace IDs varies answer order. This is not a guarantee of anonymity. The source content itself may identify the model.

## Durability and retries

The task ID commits to project, ordered selection, trace IDs, schema versions and assigned actors. The order of the two reviewers is significant. Rotation of a key leaves identity unchanged. Retry the same selection under the same configuration after an uncertain acknowledgement. A changed assignment or template starts another task. A duplicate insert checks the stored projection, checksum, private mapping and ownership before acknowledging success. No human event is overwritten.

Schema 11 adds one nullable column on the existing task row. The private mapping and public evidence commit in one insert. Review reads omit the mapping and explicitly project public fields. Existing single-output tasks retain their previous body and checksum. Use the [offline upgrade procedure](../guide/operations.md#upgrade-the-comparison-review-queue) and keep mixed server versions out of service. The pilot has no operator export for pair mappings and does not convert a selected preference into a benchmark score.

## Verification

Run `npm run verify`. The PostgreSQL test races two writers and verifies restart behavior. The browser tests follow one case through independent judgments and final adjudication at two widths. A read-only deployment can inspect outputs without configuring dispatch.
