import { useEffect, useRef, useState } from "react";

type Pair = { baseline: string; candidate: string };
export type Bridge = Pair & { token: string; onDenied: () => void };
type Trial = {
  repetition: number;
  status: "completed" | "failed";
  output?: unknown;
};
type Evidence = { input: unknown; baseline: Trial[]; candidate: Trial[] };
type Selection = {
  dispatchKey: string;
  baselineRepetition: number;
  candidateRepetition: number;
};

async function post(
  bridge: Bridge,
  exampleId: string,
  signal: AbortSignal,
  selection?: Selection,
) {
  const { baseline, candidate, token } = bridge;
  const response = await fetch("/api/experiments", {
    method: "POST",
    signal,
    cache: "no-store",
    redirect: "error",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
    },
    body: JSON.stringify({ baseline, candidate, exampleId, ...selection }),
  });
  if (!response.ok) throw response.status;
  return response.json();
}

type Props = { bridge: Bridge; exampleId: string };
export function PairReview({ bridge, exampleId }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [evidence, show] = useState<Evidence>();
  const [message, status] = useState("Loading pair…");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    heading.current!.focus();
    post(bridge, exampleId, signal)
      .then((data: Evidence) => {
        if (signal.aborted) return;
        show(data);
        status("");
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error === 401 || error === 403) bridge.onDenied();
        else
          status(
            error === 409
              ? "Incompatible experiments."
              : "Unable to load this pair. Close and inspect again.",
          );
      });
    return () => controller.abort();
  }, [bridge, exampleId]);
  return (
    <section className="pair-review" aria-label="Pair review">
      <h3 ref={heading} tabIndex={-1}>
        Review pair · {exampleId}
      </h3>
      {evidence ? (
        <Outputs bridge={bridge} exampleId={exampleId} evidence={evidence} />
      ) : (
        <div role="status">{message}</div>
      )}
    </section>
  );
}

function Outputs({
  bridge,
  exampleId,
  evidence,
}: Props & { evidence: Evidence }) {
  const [selected, choose] = useState({
    baseline: evidence.baseline[0],
    candidate: evidence.candidate[0],
  });
  const missing =
    selected.baseline.status === "failed" ||
    selected.candidate.status === "failed";
  return (
    <>
      <p>Shared input</p>
      <pre>{JSON.stringify(evidence.input, null, 2)}</pre>
      <div className="pair">
        {(["baseline", "candidate"] as const).map((side) => (
          <div key={side}>
            <label>
              {side === "baseline" ? "Baseline" : "Candidate"} repetition
              <select
                value={selected[side].repetition}
                onChange={(event) =>
                  choose({
                    ...selected,
                    [side]: evidence[side][event.target.selectedIndex],
                  })
                }
              >
                {evidence[side].map((trial) => (
                  <option key={trial.repetition} value={trial.repetition}>
                    {trial.repetition}
                  </option>
                ))}
              </select>
            </label>
            <small>{bridge[side]}</small>
            <pre>
              {selected[side].status === "failed"
                ? "No prediction"
                : JSON.stringify(selected[side].output, null, 2)}
            </pre>
          </div>
        ))}
      </div>
      {missing && (
        <p className="incomplete">
          Choose a repetition with a prediction on each side.
        </p>
      )}
      <Dispatch
        key={selected.baseline.repetition + "-" + selected.candidate.repetition}
        bridge={bridge}
        exampleId={exampleId}
        missing={missing}
        baselineRepetition={selected.baseline.repetition}
        candidateRepetition={selected.candidate.repetition}
      />
    </>
  );
}

function Dispatch({
  bridge,
  exampleId,
  missing,
  baselineRepetition,
  candidateRepetition,
}: Props & Omit<Selection, "dispatchKey"> & { missing: boolean }) {
  const [dispatchKey, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, status] = useState("");
  const [taskId, queued] = useState<string>();
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  async function send() {
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setBusy(true);
    status("Sending…");
    try {
      const result = await post(bridge, exampleId, signal, {
        dispatchKey,
        baselineRepetition,
        candidateRepetition,
      });
      if (signal.aborted) return;
      setKey("");
      queued(result.taskId);
      status("Review queued · " + result.taskId);
    } catch (error) {
      if (signal.aborted) return;
      if (error === 401) bridge.onDenied();
      else if (error === 403) {
        setKey("");
        status("Dispatch denied. Check the dispatch key.");
      } else
        status(
          error === 409
            ? "Incompatible experiments."
            : error === 413
              ? "This pair exceeds the review size limit."
              : error === 422
                ? "Missing prediction. Choose another repetition."
                : "Delivery uncertain. Retry the same pair.",
        );
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <>
      <h3>Human review</h3>
      <p>
        The comparisons queue receives the input and both selected outputs
        without machine scores. Reviewers may see them in either order. Check
        the content before sending.
      </p>
      <form
        className="controls"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label>
          Dispatch key
          <input
            type="password"
            autoComplete="off"
            required
            maxLength={128}
            value={dispatchKey}
            disabled={missing}
            onChange={(event) => {
              current.current?.abort();
              setBusy(false);
              setKey(event.target.value);
              status("");
              queued(undefined);
            }}
          />
        </label>
        <button className="primary" disabled={missing || busy || !dispatchKey}>
          Send to review
        </button>
      </form>
      <p role="status">{message}</p>
      {taskId && <a href="/inbox">Open review queue</a>}
    </>
  );
}
