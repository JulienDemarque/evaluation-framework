# ADR 0009 — Versioned review definitions

## Decision

Share one TypeScript validation contract between the preview and future
server-side submission handler. Keep task data, presentation and
annotations independent. Use synthetic retrieval questions, excerpts and
answers during the pilot. A preview validates locally and writes nothing.
The server will be authoritative for assignment, identity and validation.

Each definition includes three immutable schemas. Give each schema a
SHA-256 digest of its canonical JSON including a format version and schema
kind. Sort object keys, preserve array order and reject lossy JSON. A
layout-only change must preserve task and annotation versions. Pin all
three versions on future assignments along with the task snapshot.
A digest conveys neither authorization nor reviewer identity.

## Registry and rules

- Task fields declare text or JSON. Bind sources by exact field name.
  Reject paths, expressions, prototype keys, undeclared props and unknown
  widgets. Never evaluate code from definitions.
- Columns and stacks contain ordered children. Bound depth and total node
  count. Markdown accepts text only. Support paragraphs and emphasis
  using React text nodes. Treat raw HTML, URLs and images as inert text.
  JSON is pretty-printed as text. Never fetch remote resources.
- Every annotation field has a unique name, label and required flag.
  Register boolean, category with unique choices, integer rating with an
  explicit bounded scale, and bounded correction text. Bind each field
  exactly once to a compatible control.
- Support one visibility rule for a correction field, equality against a
  required unconditional boolean. All other conditions fail validation.
  Clear a correction when hidden and reject hidden submissions.
  A required boolean accepts false. Distinguish unset values from zero.
- Use native labeled controls, visible focus and logical document order.
  Stack columns on narrow screens. Announce errors and focus the first
  invalid control. Editing an answer invalidates the preview.

## Boundaries

The preview never stores a human decision. Before enabling writes,
require a project-scoped reviewer identity, assignment checks, revision
conflict detection and append-only audit events. Revalidate on the server
against the assigned versions. Preserve earlier revisions and adjudication
separately from individual annotations. Keep schema editors and arbitrary
component loading outside this first registry.

## Pilot limits

The shared contracts package bounds canonical review data to 1,048,576
UTF-16 code units, 16,384 values and recursion depth 20. A layout permits
128 widgets across eight levels. Task and annotation schemas each allow
64 fields. Categories allow 2–64 distinct choices. Ratings start at 1
with a maximum between 2 and 10. Correction fields accept up to 10,000
code units subject to the schema limit. These checks complement transport
byte limits. Compile on the server and render only the validated definition.

The compiler also reserves space for all possible answers together,
including optional fields and JSON escaping. It rejects forms whose
worst-case serialized annotations could exceed the same review limit.
