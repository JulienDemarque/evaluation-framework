import { Input } from "../components/ui/input";
import { useMemo, useState } from "react";

export type Span = {
  name: string;
  service: string;
  spanId: string;
  parentSpanId?: string;
  kind?: string;
  status: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
};

type Row = { span: Span; depth: number; warning?: string };

function timeline(spans: Span[]) {
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const children = new Map<string, Span[]>();
  const roots: Row[] = [];
  let start = BigInt(spans[0].startTimeUnixNano);
  let end = BigInt(spans[0].endTimeUnixNano);
  let errors = 0;
  for (const span of spans) {
    if (BigInt(span.startTimeUnixNano) < start)
      start = BigInt(span.startTimeUnixNano);
    if (BigInt(span.endTimeUnixNano) > end) end = BigInt(span.endTimeUnixNano);
    if (span.status === 2) errors++;
    const parent = span.parentSpanId;
    if (!parent || !byId.has(parent)) {
      roots.push({
        span,
        depth: 0,
        warning: parent ? "Missing parent" : undefined,
      });
    } else {
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent)!.push(span);
    }
  }

  // API order is chronological. Preserve sibling order, even with clock skew.
  const rows: Row[] = [];
  const seen = new Set<Span>();
  function visit(row: Row) {
    if (seen.has(row.span)) return;
    seen.add(row.span);
    rows.push(row);
    children
      .get(row.span.spanId)
      ?.forEach((span) => visit({ span, depth: row.depth + 1 }));
  }
  roots.forEach(visit);
  // Every remaining component contains a cycle. Walk up to find its first
  // repeated node so a descendant cannot be mistaken for a cycle root.
  for (const span of spans) {
    if (seen.has(span)) continue;
    const path = new Set<Span>();
    let node = span;
    while (!path.has(node)) {
      path.add(node);
      node = byId.get(node.parentSpanId!)!;
    }
    visit({ span: node, depth: 0, warning: "Cycle" });
  }
  return { rows, start, duration: end - start, errors };
}

function time(ns: bigint) {
  for (const [unit, scale] of [
    ["s", 1e9],
    ["ms", 1e6],
    ["µs", 1e3],
  ] as const) {
    if (ns >= scale)
      return Number((Number(ns) / scale).toFixed(2)) + " " + unit;
  }
  return ns + " ns";
}

type TraceDetail = { id: string; spans: Span[]; truncated: boolean };

export function TraceWaterfall({ id, spans, truncated }: TraceDetail) {
  const [query, setQuery] = useState("");
  const { rows, start, duration, errors } = useMemo(
    () => timeline(spans),
    [spans],
  );
  const visible = rows.filter(({ span }) =>
    [span.name, span.service, span.kind]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const percentage = (value: bigint) =>
    (100 * Number(value)) / (Number(duration) || 1) + "%";
  return (
    <>
      <div className="trace-tools">
        <h2>Span details</h2>
        <code>{id}</code>
        {truncated && <strong>Showing the first 1,000 spans.</strong>}
        <dl className="trace-metrics">
          <div>
            <dt>Elapsed</dt>
            <dd>{time(duration)}</dd>
          </div>
          <div>
            <dt>Spans</dt>
            <dd>{spans.length}</dd>
          </div>
          <div>
            <dt>Errors</dt>
            <dd data-error={errors > 0}>{errors}</dd>
          </div>
        </dl>
        {spans.length > 1 && (
          <Input
            aria-label="Filter operations"
            placeholder="Filter operations by name, service or kind"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
      </div>
      <div className="trace-row trace-axis">
        <span aria-live="polite">
          Operation · {visible.length} of {rows.length}
        </span>
        <span>
          <span>0</span>
          <span>{time(duration)}</span>
        </span>
        <span>Duration</span>
      </div>
      {!visible.length && (
        <p className="trace-empty">No matching operations.</p>
      )}
      {visible.map(({ span, depth, warning }) => {
        const offset = BigInt(span.startTimeUnixNano) - start;
        const length =
          BigInt(span.endTimeUnixNano) - BigInt(span.startTimeUnixNano);
        return (
          <details
            key={span.spanId}
            data-span-id={span.spanId}
            data-depth={depth}
            data-error={span.status === 2}
          >
            <summary className="trace-row">
              <span
                className="operation"
                style={{ paddingInlineStart: Math.min(depth, 6) * 12 }}
              >
                <span className="kind" data-kind={span.kind}>
                  {span.kind || "SPAN"}
                </span>
                {warning && <strong>{warning}</strong>}
                <span>
                  {span.service} / {span.name} ·{" "}
                  {["Unset", "OK", "Error"][span.status]}
                </span>
              </span>
              <span className="track" aria-hidden="true">
                <span
                  data-testid="span-bar"
                  data-end={duration > 0n && offset === duration}
                  style={{
                    left: percentage(offset),
                    width: percentage(length),
                  }}
                />
              </span>
              <span>{time(length)}</span>
            </summary>
            <div className="trace-values">
              <p>
                Span <code>{span.spanId}</code>
              </p>
              <p>
                Parent <code>{span.parentSpanId || "Root"}</code>
              </p>
              <p>Duration {length.toString()} ns</p>
              <p>Offset {offset.toString()} ns</p>
              <p>Start {span.startTimeUnixNano} ns since epoch</p>
            </div>
          </details>
        );
      })}
    </>
  );
}
