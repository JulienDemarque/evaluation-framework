"use client";
import { useRef, useState } from "react";
import "./traces.css";

type Trace = { traceId: string; spanCount: number };
type Span = {
  name: string;
  service: string;
  spanId: string;
  parentSpanId?: string;
  status: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
};
export default function Home() {
  const [key, setKey] = useState("");
  const [filter, setFilter] = useState("");
  const [rows, setRows] = useState<Trace[]>([]);
  const [detail, setDetail] = useState<{
    id: string;
    spans: Span[];
    truncated: boolean;
  }>();
  const [message, setMessage] = useState("");
  const current = useRef<AbortController | null>(null);
  async function load(id = "") {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setMessage("Loading…");
    setDetail(undefined);
    if (!id) setRows([]);
    try {
      const res = await fetch("/api/traces" + (id ? "?id=" + id : ""), {
        headers: { Authorization: "Bearer " + key },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok)
        throw new Error(
          res.status === 401
            ? "Check your project key."
            : res.status === 404
              ? "Trace unavailable."
              : "Trace service unavailable.",
        );
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (id) setDetail({ ...data, id });
      else setRows(data.traces);
      setMessage(
        !id && !data.traces.length
          ? "No traces yet. Send a synthetic batch."
          : "",
      );
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(error instanceof Error ? error.message : "Request failed.");
    }
  }
  const visible = rows.filter((row) =>
    row.traceId.includes(filter.trim().toLowerCase()),
  );
  return (
    <main>
      <header>
        Evaluation Framework <small>LOCAL PILOT</small>
      </header>
      <nav
        style={{ marginTop: 16, display: "flex", gap: 20, flexWrap: "wrap" }}
      >
        <a href="/experiments" style={{ color: "#076959" }}>
          Experiments
        </a>
        <a href="/compare" style={{ color: "#076959" }}>
          Compare runs
        </a>
        <a href="/inbox" style={{ color: "#076959" }}>
          Review queue
        </a>{" "}
        <a href="/review" style={{ color: "#076959" }}>
          Review preview
        </a>
        <a href="/docs" style={{ color: "#076959" }}>
          Documentation
        </a>
      </nav>
      <h1>Trace explorer</h1>
      <p>
        Inspect the 100 most recent traces in a project. Use synthetic data
        only.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <input
          aria-label="Project key"
          placeholder="Project key"
          type="password"
          autoComplete="off"
          required
          value={key}
          onChange={(e) => {
            current.current?.abort();
            setKey(e.target.value);
            setRows([]);
            setFilter("");
            setMessage("");
            setDetail(undefined);
          }}
        />
        <button>Load traces</button>
      </form>
      <p role="status">{message}</p>
      {rows.length > 0 && (
        <div className="panes">
          <section>
            <input
              aria-label="Filter by trace ID"
              placeholder="Filter by trace ID"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            {!visible.length && <p>No matching traces.</p>}
            {visible.map((row) => (
              <button
                className="trace"
                key={row.traceId}
                aria-pressed={detail?.id === row.traceId}
                onClick={() => void load(row.traceId)}
              >
                <code>{row.traceId}</code>
                <br />
                {row.spanCount} {row.spanCount === 1 ? "span" : "spans"}
              </button>
            ))}
          </section>
          <section>
            {detail ? (
              <>
                <h2>Span details</h2>
                <code>{detail.id}</code>
                {detail.truncated && <p>Showing the first 1,000 spans.</p>}
                {detail.spans.map((s) => (
                  <details key={s.spanId}>
                    <summary>
                      {s.service} / {s.name} ·{" "}
                      {["Unset", "OK", "Error"][s.status]}
                    </summary>
                    <p>
                      Span <code>{s.spanId}</code>
                    </p>
                    <p>
                      Parent <code>{s.parentSpanId || "Root"}</code>
                    </p>
                    <p>
                      Duration{" "}
                      {(
                        BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano)
                      ).toString()}{" "}
                      ns
                    </p>
                    <p>Start {s.startTimeUnixNano} ns since epoch</p>
                  </details>
                ))}
              </>
            ) : (
              <p>Select a trace to inspect its spans.</p>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
