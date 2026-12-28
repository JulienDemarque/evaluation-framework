"use client";

import { useEffect, useState, useRef } from "react";
import "./dashboard.css";
import { Breakdown } from "./Breakdown";

type Experiment = {
  id: string;
  name: string;
  datasetId: string;
  datasetVersion: string;
  taskVersion: string;
  examples: number;
  repetitions: number;
};
type ArchiveRow = Experiment & { label: string };
type Item = { id: string; input: unknown; reference: unknown };
type Execution = {
  exampleId: string;
  repetition: number;
  traceId: string;
  spanId: string;
  status: "completed" | "failed";
  output?: unknown;
  scores: {
    id: string;
    version: string;
    score: number | null;
    status: string;
  }[];
};
type Detail = { items: Item[]; executions: Execution[] };
type Span = {
  spanId: string;
  service: string;
  name: string;
  status: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
};
type Trace = { spans: Span[]; truncated: boolean };
type Evaluation = { id: string } & (
  | { status: "incompatible" }
  | {
      status: "compatible";
      definition: { version: string; direction: string };
      rows: React.ComponentProps<typeof Breakdown>["metrics"][number]["rows"];
      paired: number;
      total: number;
      baseline: number | null;
      candidate: number | null;
      difference: number | null;
      interval: { low: number; high: number } | null;
      reason: string | null;
    }
);
function value(n: number | null) {
  return n === null ? "Unavailable" : n.toFixed(3);
}
// Move past the long archive table after the requested evidence arrives.
function EvidenceHeading({
  children,
  paged,
}: {
  children: string;
  paged: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (paged) heading.current!.focus();
  }, [paged]);
  return (
    <h2 ref={heading} tabIndex={-1}>
      {children}
    </h2>
  );
}
function Comparison({
  token,
  onDenied,
  paged,
  pair,
  results,
  ids,
}: {
  paged: boolean;
  token: string;
  onDenied: () => void;
  pair: ArchiveRow[];
  results: Evaluation[];
  ids: string[];
}) {
  const metrics = results.filter((e) => e.status === "compatible");
  return (
    <section>
      <EvidenceHeading paged={paged}>Compare experiments</EvidenceHeading>
      <p>Candidate minus baseline · Original score units</p>
      <div className="frame" tabIndex={0}>
        <table aria-label="Evaluator comparison">
          <thead>
            <tr>
              <th>Evaluator</th>
              <th>Baseline · {pair[0].label}</th>
              <th>Candidate · {pair[1].label}</th>
              <th>Difference</th>
              <th>95% confidence interval</th>
              <th>Paired examples</th>
            </tr>
          </thead>
          <tbody>
            {results.map((e) =>
              e.status === "incompatible" ? (
                <tr key={e.id}>
                  <th>{e.id}</th>
                  <td colSpan={5}>Incompatible evaluator</td>
                </tr>
              ) : (
                <tr key={e.id}>
                  <th>
                    {e.id} · {e.definition.version}
                    <small>{e.definition.direction} is better</small>
                    {e.paired < e.total && (
                      <small className="incomplete">Incomplete evidence</small>
                    )}
                  </th>
                  <td>{value(e.baseline)}</td>
                  <td>{value(e.candidate)}</td>
                  <td>{value(e.difference)}</td>
                  <td>
                    {e.interval
                      ? "[" +
                        value(e.interval.low) +
                        ", " +
                        value(e.interval.high) +
                        "]"
                      : "Unavailable · " + e.reason!.replaceAll("_", " ")}
                  </td>
                  <td>
                    {e.paired} / {e.total}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      <p>
        Pointwise 95% bootstrap intervals resample independent examples. Each
        example averages all repetitions. Missing scores exclude that example
        for the affected evaluator. Small samples and selective failures can
        distort estimates. No adjustment for multiple comparisons.
      </p>
      {metrics.length > 0 && (
        <Breakdown
          ids={ids}
          metrics={metrics}
          bridge={{
            baseline: pair[0].id,
            candidate: pair[1].id,
            token,
            onDenied,
          }}
        />
      )}
    </section>
  );
}
export default function Dashboard() {
  const [ready, hydrate] = useState(false);
  useEffect(() => hydrate(true), []);
  const [key, setKey] = useState("");
  const [experiments, list] = useState<ArchiveRow[]>([]);
  const [chosen, select] = useState<ArchiveRow[]>([]);
  const selectedIds = new Set(chosen.map((row) => row.id));
  // Only retain page boundaries. The selected pair can outlive the visible rows.
  const [cursors, setCursors] = useState<string[]>([]);
  const [next, setNext] = useState<string>();
  const paged = cursors.length > 0 || !!next;
  const [detail, show] = useState<Detail & { name: string }>();
  const [item, pick] = useState<Item>();
  const [trace, inspect] = useState<Trace & { id: string }>();
  const [results, compare] = useState<{
    evaluations: Evaluation[];
    exampleIds: string[];
  }>();
  const [message, status] = useState("");
  const [busy, loading] = useState(false);
  const current = useRef<AbortController | null>(null);
  function clearDetail() {
    show(undefined);
    pick(undefined);
    inspect(undefined);
    compare(undefined);
  }
  function reset() {
    current.current?.abort();
    loading(false);
    list([]);
    setCursors([]);
    setNext(undefined);
    select([]);
    clearDetail();
    status("");
  }
  function remove(id: string) {
    compare(undefined);
    status("");
    select(chosen.filter((row) => row.id !== id));
  }
  async function request(
    experiment?: ArchiveRow,
    execution?: Execution,
    page?: string[],
  ) {
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    loading(true);
    status("Loading…");
    if (execution) inspect(undefined);
    else clearDetail();
    try {
      const headers = { authorization: "Bearer " + key };
      const response = execution
        ? await fetch(
            "/api/traces?id=" + encodeURIComponent(execution.traceId),
            { headers, signal, cache: "no-store", redirect: "error" },
          )
        : await fetch("/api/experiments", {
            method: "POST",
            signal,
            cache: "no-store",
            redirect: "error",
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify(
              experiment
                ? { id: experiment.id }
                : !page
                  ? {
                      baseline: chosen[0].id,
                      candidate: chosen[1].id,
                      includeExamples: true,
                    }
                  : { after: page.at(-1) },
            ),
          });
      if (!response.ok) throw response.status;
      const data = await response.json();
      if (signal.aborted) return;
      if (execution) {
        if (!data.spans.some((span: Span) => span.spanId === execution.spanId))
          throw 404;
        inspect({ ...data, id: execution.traceId });
        status("Trace loaded.");
      } else if (experiment) {
        show({ ...data, name: experiment.label });
        status("Choose an example.");
      } else if (!page) {
        compare(data);
        status("Comparison ready.");
      } else {
        const rows: Experiment[] = data.experiments;
        const multiple = page.length > 0 || !!data.next;
        list(
          rows.map((row) => ({
            ...row,
            label:
              multiple ||
              rows.some(
                (other) => other.id !== row.id && other.name === row.name,
              )
                ? row.name + " · " + row.id
                : row.name,
          })),
        );
        setCursors(page);
        setNext(data.next);
        status(
          (multiple ? "Showing page " + (page.length + 1) + ". " : "") +
            (rows.length ? "Choose an experiment." : "No experiments"),
        );
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error === 401 || error === 403) {
        reset();
        status("Access denied.");
      } else if (error === 404 && execution) status("Trace unavailable");
      else
        status(
          error === 409
            ? "Incompatible experiments."
            : "Request failed. Try again.",
        );
    } finally {
      if (!signal.aborted) loading(false);
    }
  }
  return (
    <div className="dashboard">
      <aside>
        <strong>
          <span>E</span> Evaluation
        </strong>
        <small>Workspace</small>
        <a aria-current="page" href="/experiments">
          Experiments
        </a>
        <a href="/compare">Compare runs</a>
        <a href="/inbox">Human review</a>
        <a href="/">Trace explorer</a>
        <a href="/docs">Documentation</a>
      </aside>
      <main>
        <div className="crumb">
          Workspace &nbsp; / &nbsp; Experiments <span>Synthetic data</span>
        </div>
        <div className="bar">
          <h1>Experiments</h1>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              reset();
              void request(undefined, undefined, []);
            }}
          >
            <input
              disabled={!ready}
              required
              type="password"
              aria-label="Project key"
              placeholder="Project key"
              autoComplete="off"
              value={key}
              onChange={(event) => {
                reset();
                setKey(event.target.value);
              }}
            />
            <button disabled={busy || !key}>Load experiments</button>
          </form>
        </div>
        <p role="status">{message}</p>
        {(experiments.length > 0 || paged) && (
          <>
            <div className="bar">
              <div>
                {chosen.length
                  ? chosen.map((e, i) => (
                      <span className="tag" key={e.id}>
                        {i ? "Candidate" : "Baseline"} · {e.label}
                        {paged && (
                          <button
                            disabled={busy}
                            aria-label={
                              i ? "Remove candidate" : "Remove baseline"
                            }
                            onClick={() => remove(e.id)}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))
                  : "Select a baseline, then a candidate from the same snapshot."}
              </div>
              <button
                className="primary"
                disabled={busy || chosen.length !== 2}
                onClick={() => void request()}
              >
                Compare selected
              </button>
            </div>
            {paged && (
              <nav className="pager" aria-label="Experiment pages">
                <button
                  aria-disabled={busy || !cursors.length}
                  onClick={() => {
                    if (!busy && cursors.length)
                      void request(undefined, undefined, cursors.slice(0, -1));
                  }}
                >
                  Previous page
                </button>
                <span>Page {cursors.length + 1}</span>
                <button
                  aria-disabled={busy || !next}
                  onClick={() => {
                    if (!busy && next)
                      void request(undefined, undefined, [...cursors, next]);
                  }}
                >
                  Next page
                </button>
              </nav>
            )}
            <div className="frame" tabIndex={0}>
              <table className="archive" aria-label="Archived experiments">
                <thead>
                  <tr>
                    <th>Select</th>
                    <th>Experiment</th>
                    <th>Dataset</th>
                    <th>Task version</th>
                    <th>Examples</th>
                    <th>Repetitions</th>
                  </tr>
                </thead>
                <tbody>
                  {experiments.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={"Select " + e.label}
                          checked={selectedIds.has(e.id)}
                          disabled={
                            busy ||
                            (!selectedIds.has(e.id) && chosen.length === 2)
                          }
                          onChange={(event) => {
                            if (event.target.checked) {
                              compare(undefined);
                              select([...chosen, e]);
                            } else remove(e.id);
                          }}
                        />
                      </td>
                      <td>
                        <button
                          className="link"
                          aria-label={e.label}
                          disabled={busy}
                          onClick={() => void request(e)}
                        >
                          {paged ? e.name : e.label}
                        </button>
                        <small>{e.id}</small>
                      </td>
                      <td>
                        {e.datasetId}
                        <small>{e.datasetVersion}</small>
                      </td>
                      <td>{e.taskVersion}</td>
                      <td>{e.examples}</td>
                      <td>{e.repetitions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {results && (
          <Comparison
            paged={paged}
            token={key}
            onDenied={() => {
              reset();
              setKey("");
              status("Access denied.");
            }}
            pair={chosen}
            results={results.evaluations}
            ids={results.exampleIds}
          />
        )}
        {detail && (
          <section>
            <EvidenceHeading paged={paged}>
              {detail.name + " · Examples"}
            </EvidenceHeading>
            <div className="bar examples">
              {detail.items.map((i) => (
                <button
                  key={i.id}
                  disabled={busy}
                  aria-pressed={item === i}
                  onClick={() => {
                    pick(i);
                    inspect(undefined);
                    status("Example selected.");
                  }}
                >
                  {i.id}
                </button>
              ))}
            </div>
            {item && (
              <>
                <div className="pair">
                  <div>
                    Input<pre>{JSON.stringify(item.input, null, 2)}</pre>
                  </div>
                  <div>
                    Reference
                    <pre>{JSON.stringify(item.reference, null, 2)}</pre>
                  </div>
                </div>
                {detail.executions
                  .filter((e) => e.exampleId === item.id)
                  .map((e) => (
                    <article key={e.repetition} data-testid="repetition">
                      <div className="bar">
                        <strong>Repetition {e.repetition}</strong>
                        <button
                          disabled={busy}
                          onClick={() => void request(undefined, e)}
                        >
                          Trace {e.repetition}
                        </button>
                      </div>
                      <div className="pair">
                        <div>
                          Output
                          <pre>
                            {e.status === "failed"
                              ? "No prediction"
                              : JSON.stringify(e.output, null, 2)}
                          </pre>
                        </div>
                        <div>
                          {e.scores.map((s) => (
                            <p key={s.id}>
                              {s.id} · {s.version}{" "}
                              <b>
                                {s.score === null
                                  ? "Unscored · " + s.status
                                  : s.score}
                              </b>
                            </p>
                          ))}
                        </div>
                      </div>
                      <small>{e.traceId}</small>
                      {trace?.id === e.traceId && (
                        <div>
                          <h3>Execution trace</h3>
                          {trace.truncated && <p>Partial trace</p>}
                          {trace.spans.map((s) => (
                            <p key={s.spanId}>
                              {s.service} / {s.name} ·{" "}
                              {["Unset", "OK", "Error"][s.status]} ·{" "}
                              {Number(
                                BigInt(s.endTimeUnixNano) -
                                  BigInt(s.startTimeUnixNano),
                              ) / 1e6}{" "}
                              ms
                            </p>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
