import { useState } from "react";
import { PairReview, type Bridge } from "./PairReview";

type Missing = {
  repetition: number;
  status: string;
  scores: (number | null)[];
};
type Row = {
  baseline: number | null;
  candidate: number | null;
  baselineMissing?: Missing;
  candidateMissing?: Missing;
};
type Metric = {
  id: string;
  definition: { direction: string; version: string };
  rows: Row[];
};
const categories = [
  "All",
  "Regressions",
  "Improved",
  "Unchanged",
  "Unscored",
] as const;
type Category = (typeof categories)[number];

function outcome({ baseline, candidate }: Row, direction: string): Category {
  if (baseline === null || candidate === null) return "Unscored";
  // Reordering repetitions can change a mean by a few floating-point units.
  const tolerance =
    8 * Number.EPSILON * Math.max(Math.abs(baseline), Math.abs(candidate));
  if (Math.abs(candidate - baseline) <= tolerance) return "Unchanged";
  return candidate > baseline === (direction === "higher")
    ? "Improved"
    : "Regressions";
}
function evidence(score: number | null, missing?: Missing) {
  if (score !== null) return String(Number(score.toPrecision(6)));
  const scores = missing!.scores;
  const observed = scores.filter((s) => s !== null);
  const detail = observed.length
    ? " · Observed scores " + observed.join(", ")
    : "";
  return `Unscored · ${missing!.status === "task_failed" ? "No prediction" : "Missing judgment"} · Repetition ${missing!.repetition} · ${missing!.status} · ${observed.length}/${scores.length} scored${detail}`;
}
export function Breakdown({
  ids,
  bridge,
  metrics,
}: {
  bridge: Bridge;
  ids: string[];
  metrics: Metric[];
}) {
  const [example, inspect] = useState<string>();
  const [metricId, choose] = useState(metrics[0].id);
  const [query, search] = useState("");
  const [filter, select] = useState<Category>("All");
  const metric = metrics.find((m) => m.id === metricId)!;
  const matches = metric.rows
    .map((row, i) => ({
      id: ids[i],
      row,
      label: outcome(row, metric.definition.direction),
    }))
    .filter(({ id }) => id.toLowerCase().includes(query.toLowerCase()));
  const subset = (category: Category) =>
    matches.filter(({ label }) => category === "All" || label === category);
  const visible = subset(filter);
  return (
    <section className="breakdown" aria-label="Example breakdown">
      <h2>Example breakdown</h2>
      <p>
        Explore a subset by example ID. Selection can bias results. The
        comparison and intervals above still use all paired examples. Changes
        within eight machine epsilons relative to the larger absolute mean count
        as unchanged.
      </p>
      <div className="controls">
        <label>
          Evaluator
          <select
            value={metricId}
            onChange={(event) => {
              inspect(undefined);
              choose(event.target.value);
            }}
          >
            {metrics.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} · {m.definition.version} · {m.definition.direction} is
                better
              </option>
            ))}
          </select>
        </label>
        <label>
          Example ID
          <input
            type="text"
            placeholder="Contains…"
            value={query}
            onChange={(event) => {
              inspect(undefined);
              search(event.target.value);
            }}
          />
        </label>
        <button
          onClick={() => {
            inspect(undefined);
            search("");
            select("All");
          }}
        >
          Reset filters
        </button>
      </div>
      <div
        className="counts"
        role="group"
        aria-label="Outcomes for matching IDs"
      >
        {categories.map((category) => {
          const count = subset(category).length;
          return (
            <button
              key={category}
              aria-pressed={filter === category}
              onClick={() => {
                inspect(undefined);
                select(category);
              }}
            >
              <span>
                {category} <b>{count}</b>
              </span>
              <span aria-hidden="true" className="track">
                <span
                  style={{
                    width: (100 * count) / Math.max(1, matches.length) + "%",
                  }}
                />
              </span>
            </button>
          );
        })}
      </div>
      <p aria-live="polite">
        {visible.length
          ? `Showing ${visible.length} of ${ids.length} examples · Mean scores across repetitions · First missing repetition shown`
          : "No matching examples."}
      </p>
      {visible.length > 0 && (
        <div className="frame" tabIndex={0}>
          <table aria-label="Example outcomes">
            <thead>
              <tr>
                <th>Example ID</th>
                <th>Outcome</th>
                <th>Baseline</th>
                <th>Candidate</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(({ id, row, label }) => (
                <tr key={id}>
                  <th scope="row">
                    <div>{id}</div>
                    <button
                      type="button"
                      className="link"
                      aria-label={"Inspect " + id}
                      aria-expanded={example === id}
                      onClick={() => inspect(example === id ? undefined : id)}
                    >
                      Inspect
                    </button>
                  </th>
                  <td>{label === "Regressions" ? "Regression" : label}</td>
                  <td>{evidence(row.baseline, row.baselineMissing)}</td>
                  <td>{evidence(row.candidate, row.candidateMissing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {example !== undefined && (
        <PairReview key={example} bridge={bridge} exampleId={example} />
      )}
    </section>
  );
}
