"use client";
import { useState, useRef, useEffect } from "react";
import "../traces.css";
import "./compare.css";

type Run = {
  runId: string;
  experimentId: string;
  variantId: string;
  variantVersion: string;
  datasetId: string;
  datasetVersion: string;
  evaluator: { id: string; version: string };
};
type Outcome = {
  score: number | null;
  status: string;
  output?: unknown;
  judgment?: { status: string };
};
type Pair = {
  item: { id: string; input: unknown; reference: unknown };
  baseline: Outcome;
  candidate: Outcome;
};

function category({ baseline: { score: a }, candidate: { score: b } }: Pair) {
  if (a === null || b === null) return "Unscored";
  if (a === b) return "Unchanged";
  return b > a ? "Improved" : "Regressed";
}
function prediction(label: string, result: Outcome) {
  return (
    <div>
      <h3>
        {label} · {result.score ?? "Unscored"}
      </h3>
      <p>
        Prediction {result.status} · Judgment{" "}
        {result.judgment?.status ?? "not applicable"}
      </p>
      <strong>Output</strong>
      <pre>
        {result.status === "failed"
          ? "No prediction"
          : JSON.stringify(result.output, null, 2)}
      </pre>
    </div>
  );
}
function Results({ pairs }: { pairs: Pair[] }) {
  const [filter, setFilter] = useState("All");
  const counts = {
    Total: pairs.length,
    Improved: 0,
    Regressed: 0,
    Unchanged: 0,
    Unscored: 0,
  };
  for (const pair of pairs) counts[category(pair)]++;
  const visible = pairs.filter(
    (pair) => filter === "All" || category(pair) === filter,
  );
  return (
    <section>
      <h2>Paired items</h2>
      <dl>
        {Object.entries(counts).map(([label, count]) => (
          <div key={label} data-change={label}>
            <dt>{label}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      <div className="columns">
        <label>
          Filter by outcome
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option>All</option>
            <option>Improved</option>
            <option>Regressed</option>
            <option>Unchanged</option>
            <option>Unscored</option>
          </select>
        </label>
        <div>
          <p aria-live="polite">
            Showing {visible.length} of {counts.Total} items · Scored pairs{" "}
            {counts.Total - counts.Unscored} of {counts.Total}
          </p>
          Counts alone do not establish statistical significance.
        </div>
      </div>
      {visible.length === 0 && (
        <p>No matches. Select All to restore the comparison.</p>
      )}
      {visible.map((pair) => (
        <details key={pair.item.id}>
          <summary>
            {pair.item.id}{" "}
            <span>
              {pair.baseline.score ?? "Unscored"} →{" "}
              {pair.candidate.score ?? "Unscored"}
            </span>{" "}
            <b data-change={category(pair)}>{category(pair)}</b>
          </summary>
          <div className="columns">
            <div>
              <h3>Input</h3>
              <pre>{JSON.stringify(pair.item.input, null, 2)}</pre>
            </div>
            <div>
              <h3>Reference</h3>
              <pre>{JSON.stringify(pair.item.reference, null, 2)}</pre>
            </div>
            {prediction("Baseline", pair.baseline)}
            {prediction("Candidate", pair.candidate)}
          </div>
        </details>
      ))}
    </section>
  );
}

export default function Compare() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [key, setKey] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [baseline, setBaseline] = useState("");
  const [candidate, setCandidate] = useState("");
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [message, setMessage] = useState("");
  const current = useRef<AbortController | null>(null);
  function clear(all: boolean) {
    current.current?.abort();
    setPairs([]);
    setMessage("");
    if (all) {
      setBaseline("");
      setCandidate("");
      setRuns([]);
    }
  }
  async function request(compare: boolean) {
    clear(!compare);
    const controller = new AbortController();
    current.current = controller;
    setMessage("Loading…");
    const headers = {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    };
    try {
      const response = await fetch(compare ? "/api/compare" : "/api/runs", {
        headers,
        signal: controller.signal,
        cache: "no-store",
        ...(compare && {
          method: "POST",
          body: JSON.stringify({ baseline, candidate }),
        }),
      });
      if (!response.ok) {
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes(response.status)) {
          clear(true);
          setMessage(
            response.status === 404
              ? "Run unavailable. Load runs again."
              : "Check your project key.",
          );
          return;
        }
        throw Error();
      }
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (compare) {
        setPairs(data.pairs);
        setMessage("Comparison ready.");
      } else {
        setRuns(data.runs);
        setMessage(
          data.runs.length
            ? "Select a baseline and candidate."
            : "No completed runs yet.",
        );
      }
    } catch {
      if (!controller.signal.aborted) setMessage("Request failed. Try again.");
    }
  }
  const base = runs.find((run) => run.runId === baseline);
  const candidates = runs.filter(
    (run) =>
      base &&
      run.runId !== baseline &&
      run.experimentId === base.experimentId &&
      run.datasetId === base.datasetId &&
      run.datasetVersion === base.datasetVersion &&
      run.evaluator.id === base.evaluator.id &&
      run.evaluator.version === base.evaluator.version,
  );
  function picker(
    label: string,
    options: Run[],
    value: string,
    onSelect: (id: string) => void,
  ) {
    const selected = options.find((run) => run.runId === value);
    return (
      <div>
        <label>
          {label}
          <select
            value={value}
            disabled={!options.length}
            onChange={(e) => {
              clear(false);
              onSelect(e.target.value);
            }}
          >
            <option value="">Select a run</option>
            {options.map((run) => (
              <option key={run.runId} value={run.runId}>
                {run.runId} — {run.variantId} · {run.variantVersion}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <div className="record">
            <strong>
              {selected.variantId} · {selected.variantVersion}
            </strong>
            <div>Run {selected.runId}</div>
            <div>Experiment {selected.experimentId}</div>
            <div>
              Dataset {selected.datasetId} · {selected.datasetVersion}
            </div>
            <div>
              Evaluator {selected.evaluator.id} · {selected.evaluator.version}
            </div>
          </div>
        )}
      </div>
    );
  }
  return (
    <main className="comparison">
      <header>
        Evaluation Framework <a href="/">Trace explorer</a>
      </header>
      <h1>Compare runs</h1>
      <p>
        Inspect changes between completed runs on the same dataset. Use
        synthetic data only.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void request(false);
        }}
      >
        <input
          disabled={!hydrated}
          required
          type="password"
          autoComplete="off"
          aria-label="Project key"
          placeholder="Project key"
          value={key}
          onChange={(e) => {
            clear(true);
            setKey(e.target.value);
          }}
        />
        <button>Load runs</button>
      </form>
      <p role="status">
        {base && !candidates.length
          ? "No compatible candidate. Choose another baseline with the same experiment, dataset version and evaluator."
          : message}
      </p>
      {runs.length > 0 && (
        <section>
          <div className="columns">
            {picker("Baseline", runs, baseline, (id) => {
              setBaseline(id);
              setCandidate("");
            })}
            {picker("Candidate", candidates, candidate, setCandidate)}
          </div>
          <button disabled={!candidate} onClick={() => void request(true)}>
            Compare
          </button>
        </section>
      )}
      {pairs.length > 0 && <Results pairs={pairs} />}
    </main>
  );
}
