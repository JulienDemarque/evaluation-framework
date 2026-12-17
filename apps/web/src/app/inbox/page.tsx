"use client";
import { useState, useEffect, useRef } from "react";
import type { Answers, Task, Compiled } from "@eval/contracts/review";
import Review from "../review/Review";
import "./inbox.css";

type Summary = {
  id: string;
  queue: string;
  role: "reviewer" | "adjudicator";
  closed: boolean;
  submitted: boolean;
};
type Entry = {
  actor: string;
  revision: number;
  annotation: Answers;
  at: string;
  rationale?: string;
};
type Detail = Omit<Summary, "submitted"> & {
  target: string;
  definition: Compiled;
  task: Task;
  reviewers?: string[];
  events: Entry[];
};

export default function Inbox() {
  const [key, setKey] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [items, setItems] = useState<Summary[]>([]);
  const [detail, setDetail] = useState<Detail>();
  const [message, status] = useState("");
  const [busy, setBusy] = useState(false);
  const [rationale, setRationale] = useState("");
  const [locked, lock] = useState(false);
  const current = useRef<AbortController | null>(null);
  function clear() {
    current.current?.abort();
    setItems([]);
    setDetail(undefined);
    setRationale("");
    setBusy(false);
    status("");
  }
  const revisions = Object.fromEntries(
    detail?.events.map((e) => [e.actor, e.revision]) ?? [],
  );
  const pending = detail?.reviewers?.filter((name) => !revisions[name]) ?? [];
  const latest = detail?.events.at(-1);
  const judge = detail?.role === "adjudicator";
  async function request(id?: string, annotation?: Answers) {
    if (annotation && judge && !rationale.trim()) {
      status("Enter a rationale");
      return;
    }
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setBusy(true);
    status(annotation ? "Saving…" : "Loading…");
    if (!annotation) {
      setDetail(undefined);
      setRationale("");
      lock(false);
    }
    try {
      const response = await fetch("/api/reviews" + (id ? "/" + id : ""), {
        signal,
        cache: "no-store",
        redirect: "error",
        headers: {
          authorization: "Bearer " + key,
          "content-type": "application/json",
        },
        ...(annotation && {
          method: "POST",
          body: JSON.stringify({
            annotation,
            versions: detail!.definition.versions,
            ...(judge
              ? {
                  kind: "resolution",
                  expectedRevisions: revisions,
                  rationale: rationale.trim(),
                }
              : { kind: "review", expectedRevision: latest?.revision ?? 0 }),
          }),
        }),
      });
      if (!response.ok) throw response.status;
      const data = await response.json();
      if (signal.aborted) return;
      if (!id) {
        setItems(data.tasks);
        status(data.tasks.length ? "Choose a task" : "No assignments");
        return;
      }
      const next: Detail = annotation
        ? { ...detail!, events: [...detail!.events, data], closed: judge }
        : data;
      setDetail(next);
      setItems((list) =>
        list.map((item) =>
          item.id === id
            ? {
                ...item,
                closed: next.closed,
                submitted: next.events.length > 0 && next.role === "reviewer",
              }
            : item,
        ),
      );
      setRationale("");
      status(
        next.closed
          ? "Decision final"
          : annotation
            ? "Review saved"
            : "Task loaded",
      );
    } catch (error) {
      if (signal.aborted) return;
      if ([401, 403, 404].includes(Number(error))) {
        clear();
        status("Access denied");
      } else if (annotation) {
        lock(true);
        status(
          error === 409
            ? "Conflict. Reload task"
            : "Save uncertain. Reload task",
        );
      } else
        status(
          id ? "Unable to load task. Select it again." : "Unable to load queue",
        );
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <main className="inbox">
      <a href="/">← Trace explorer</a>
      <h1>Review queue</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          clear();
          void request();
        }}
      >
        <label>
          Reviewer key{" "}
          <input
            type="password"
            autoComplete="off"
            disabled={!ready}
            required
            value={key}
            onChange={(e) => {
              clear();
              setKey(e.target.value);
            }}
          />
        </label>
        <button disabled={busy || !key}>Open queue</button>
      </form>
      <p role="status">{message}</p>
      <div className="desk">
        <nav aria-label="Assignments">
          {items.map((item) => (
            <button
              key={item.id}
              disabled={busy}
              aria-current={item.id === detail?.id}
              onClick={() => void request(item.id)}
            >
              {item.id}
              <small>
                {item.queue} · {item.role} ·{" "}
                {item.closed ? "Closed" : item.submitted ? "Submitted" : "Open"}
              </small>
            </button>
          ))}
        </nav>
        {detail && (
          <article>
            <button disabled={busy} onClick={() => void request(detail.id)}>
              Reload task
            </button>
            <h2>{detail.target}</h2>
            {detail.reviewers && (
              <p>Reviewers: {detail.reviewers.join(", ")}</p>
            )}
            {pending.length > 0 && <p>Pending: {pending.join(", ")}</p>}
            <section data-testid="history">
              {detail.events.map((event) => (
                <div key={event.actor + ":" + event.revision}>
                  <strong>
                    {event.actor} · Revision {event.revision}
                  </strong>{" "}
                  <time>{event.at}</time>
                  <dl>
                    {Object.entries(event.annotation).map(([field, value]) => (
                      <div key={field}>
                        <dt>{field}</dt>
                        <dd>{String(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  {event.rationale && <p>Rationale: {event.rationale}</p>}
                </div>
              ))}
            </section>
            <fieldset disabled={busy || locked}>
              {judge && !pending.length && !detail.closed && (
                <label>
                  Rationale
                  <textarea
                    maxLength={2000}
                    value={rationale}
                    onChange={(e) => setRationale(e.target.value)}
                  />
                </label>
              )}
              <Review
                key={detail.events.length}
                definition={detail.definition}
                task={detail.task}
                initial={judge ? undefined : latest?.annotation}
                readOnly={detail.closed || pending.length > 0 || locked}
                submitLabel={
                  judge
                    ? "Finalize decision"
                    : latest
                      ? "Update review"
                      : "Submit review"
                }
                onSave={(answers) => void request(detail.id, answers)}
              />
            </fieldset>
          </article>
        )}
      </div>
    </main>
  );
}
