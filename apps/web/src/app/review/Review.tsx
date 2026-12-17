"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  errorsFor,
  visible,
  validateAnnotation,
  type Compiled,
  type Field,
  type Answers,
  type Task,
  type Widget,
} from "@eval/contracts/review";
import "../traces.css";
import "./review.css";

type Props = {
  definition: Compiled;
  task: Task;
  onSave?: (answers: Answers) => void;
  initial?: Answers;
  readOnly?: boolean;
  submitLabel?: string;
};

function Markdown({ text }: { text: string }) {
  return text.split(/\n\s*\n/).map((paragraph, i) => (
    <p key={i}>
      {paragraph.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, j) => {
        if (j % 2 === 0) return part;
        return part.startsWith("**") ? (
          <strong key={j}>{part.slice(2, -2)}</strong>
        ) : (
          <em key={j}>{part.slice(1, -1)}</em>
        );
      })}
    </p>
  ));
}

const controls = {
  boolean: (value: string) => value === "true",
  category: (value: string) => value,
  rating: Number,
  correction: (value: string) => value,
};

function choices(field: Exclude<Field, { type: "correction" }>) {
  if (field.type === "boolean")
    return (
      <>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </>
    );
  const values =
    field.type === "category"
      ? field.choices
      : Array.from({ length: field.scale }, (_, i) => String(i + 1));
  return values.map((choice) => (
    <option key={choice} value={choice}>
      {choice}
    </option>
  ));
}

export default function Review(props: Props) {
  return (
    <Preview
      key={JSON.stringify([
        props.definition.versions,
        props.task,
        props.initial,
      ])}
      {...props}
    />
  );
}

function Preview({
  definition,
  task,
  onSave,
  initial = {},
  readOnly = false,
  submitLabel = "Submit review",
}: Props) {
  const Container = onSave ? "div" : "main";
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [answers, setAnswers] = useState<Answers>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [valid, setValid] = useState(false);
  const fields = definition.annotation;
  function edit(field: Field, raw: string) {
    const next = { ...answers };
    if (raw === "") delete next[field.name];
    else next[field.name] = controls[field.type](raw);
    for (const f of fields) if (!visible(f, next)) delete next[f.name];
    setValid(false);
    setErrors({});
    setAnswers(next);
  }
  function renderWidget(node: Widget, index: number): ReactNode {
    if ("children" in node)
      return (
        <div className={"review-" + node.type} key={index}>
          {node.children.map(renderWidget)}
        </div>
      );
    if ("source" in node) {
      const value = task[node.source];
      return (
        <section key={index}>
          <h2>{node.label}</h2>
          {node.type === "markdown" ? (
            <Markdown text={String(value)} />
          ) : (
            <pre>{JSON.stringify(value, null, 2)}</pre>
          )}
        </section>
      );
    }
    const field = fields.find((f) => f.name === node.name)!;
    if (!visible(field, answers)) return null;
    const { name } = field;
    const error = errors[name];
    const props = {
      id: "answer-" + name,
      name: "field-" + name,
      required: field.required,
      disabled: !ready || readOnly,
      value: String(answers[name] ?? ""),
      "aria-invalid": Boolean(error),
      "aria-describedby": error ? "error-" + name : undefined,
    };
    return (
      <div className="review-field" key={"field-" + name}>
        <label htmlFor={props.id}>{field.label}</label>
        {!field.required && <span> Optional</span>}
        {field.type === "correction" ? (
          <textarea
            {...props}
            rows={4}
            maxLength={field.maxLength}
            onChange={(e) => edit(field, e.target.value)}
          />
        ) : (
          <select {...props} onChange={(e) => edit(field, e.target.value)}>
            <option value="">Choose an answer</option>
            {choices(field)}
          </select>
        )}
        {error && (
          <div className="review-error" id={"error-" + name}>
            {error}
          </div>
        )}
      </div>
    );
  }
  return (
    <Container className="review">
      {!onSave && (
        <>
          <header>
            Evaluation Framework <a href="/">Trace explorer</a>
          </header>
          <h1>Review preview</h1>
          <p>
            Compare the generated answer with the retrieved evidence. This
            preview stays in your browser. Nothing is submitted.
          </p>
        </>
      )}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (readOnly) return;
          const problems = errorsFor(definition, answers);
          setErrors(problems);
          const first = Array.from(
            event.currentTarget.querySelectorAll<
              HTMLSelectElement | HTMLTextAreaElement
            >("select,textarea"),
          ).find((control) => problems[control.name.slice("field-".length)]);
          if (first) first.focus();
          if (!Object.keys(problems).length) {
            if (onSave) onSave(validateAnnotation(definition, answers));
            else setValid(true);
          }
        }}
      >
        {renderWidget(definition.layout, 0)}
        {!readOnly && (
          <div className="review-actions">
            <button disabled={!ready}>
              {onSave ? submitLabel : "Validate preview"}
            </button>
            {Object.keys(errors).length > 0 && (
              <span className="review-error" role="alert">
                Check the highlighted fields.
              </span>
            )}
            <span role="status">{valid && "Preview validated."}</span>
          </div>
        )}
      </form>
      {valid && (
        <section>
          <h2>Validated annotation</h2>
          <pre data-testid="preview-result">
            {JSON.stringify(
              {
                versions: definition.versions,
                annotation: validateAnnotation(definition, answers),
              },
              null,
              2,
            )}
          </pre>
        </section>
      )}
    </Container>
  );
}
