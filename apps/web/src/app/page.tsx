"use client";
import { Activity, KeyRound, Search } from "lucide-react";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { useRef, useState } from "react";
import { TraceWaterfall, type Span } from "./TraceWaterfall";
import "./experiments/dashboard.css";
import "./waterfall.css";

type Trace = { traceId: string; spanCount: number };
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
      if (!res.ok) {
        if (controller.signal.aborted) return;
        if (res.status === 401 || res.status === 403) {
          setRows([]);
          setFilter("");
          setMessage("Check your project key.");
          return;
        }
        setMessage(
          res.status === 404
            ? "Trace unavailable."
            : "Trace service unavailable.",
        );
        return;
      }
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (id) setDetail({ ...data, id });
      else setRows(data.traces);
      setMessage(
        !id && !data.traces.length
          ? "No traces yet. Send a synthetic batch."
          : "",
      );
    } catch {
      if (!controller.signal.aborted) setMessage("Request failed.");
    }
  }
  const visible = rows.filter((row) =>
    row.traceId.includes(filter.trim().toLowerCase()),
  );
  return (
    <div className="dashboard trace-workspace">
      <aside>
        <strong>
          <span>E</span> Evaluation
        </strong>
        <small>Workspace</small>
        <a href="/experiments">Experiments</a>
        <a href="/compare">Compare runs</a>
        <a href="/inbox">Review queue</a>
        <a href="/review">Review preview</a>
        <a href="/" aria-current="page">
          Trace explorer
        </a>
        <a href="/docs">Documentation</a>
      </aside>
      <main>
        <div className="crumb">
          Workspace &nbsp; / &nbsp; Traces <span>Synthetic data only</span>
        </div>
        <div className="bar">
          <h1 className="flex items-center gap-2">
            <Activity aria-hidden="true" className="size-5 text-indigo-600" />
            Trace explorer
          </h1>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void load();
            }}
          >
            <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
              <KeyRound
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                className="pl-9"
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
            </div>
            <Button type="submit">Load traces</Button>
          </form>
        </div>
        <p role="status">{message}</p>
        {!rows.length && !message && (
          <div className="trace-empty">
            <h2>Connect a project</h2>
            <p>
              Enter a project key to inspect its 100 most recent traces. Expand
              a span to see its parent, start time and duration.
            </p>
          </div>
        )}
        {rows.length > 0 && (
          <div className="panes">
            <section aria-label="Recent traces">
              <div className="trace-tools">
                <h2>
                  Recent traces{" "}
                  <Badge variant="secondary" className="align-middle">
                    {visible.length}
                  </Badge>
                </h2>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    className="pl-9"
                    aria-label="Filter by trace ID"
                    placeholder="Filter by trace ID"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </div>
              </div>
              <div className="trace-list">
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
              </div>
            </section>
            <section aria-label="Trace waterfall">
              {detail ? (
                <TraceWaterfall key={detail.id} {...detail} />
              ) : (
                <p className="trace-empty">
                  Select a trace to inspect its spans.
                </p>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
