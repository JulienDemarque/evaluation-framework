// @vitest-environment jsdom
import {
  render,
  fireEvent,
  screen,
  within,
  cleanup,
} from "@testing-library/react";
import { it, expect, afterEach } from "vitest";
import { Breakdown } from "../apps/web/src/app/experiments/Breakdown";

afterEach(cleanup);
const bridge = {
  baseline: "a",
  candidate: "b",
  token: "read",
  onDenied: () => {
    throw Error("unexpected denial");
  },
};
it("SEGMENT-01 respects direction, missing outcomes and a reversible subset", () => {
  const ids = ["Returns", "Delivery", "Tracking", "Pickup", "Other"];
  const rows = [
    { baseline: 1, candidate: 0 },
    { baseline: 0, candidate: 0.75 },
    { baseline: 0, candidate: 0 },
    {
      baseline: null,
      candidate: 1,
      baselineMissing: {
        repetition: 2,
        status: "task_failed",
        scores: [0, null, null],
      },
    },
    {
      baseline: 1,
      candidate: null,
      candidateMissing: {
        repetition: 3,
        status: "evaluator_failed",
        scores: [null, null, null],
      },
    },
  ];
  render(
    <Breakdown
      bridge={bridge}
      ids={ids}
      metrics={["higher", "lower"].map((direction) => ({
        id: direction,
        definition: { direction, version: "1" },
        rows,
      }))}
    />,
  );
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const table = () =>
    within(screen.getByRole("table", { name: "Example outcomes" }));
  expect(table().getByText(/Repetition 2 · task_failed/)).toBeTruthy();
  expect(table().getByText(/Repetition 3 · evaluator_failed/)).toBeTruthy();
  expect(table().getByText(/1\/3 scored · Observed scores 0/)).toBeTruthy();
  click("Regressions 1");
  expect(table().getByText("Returns")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Evaluator"), {
    target: { value: "lower" },
  });
  expect(table().getByText("Delivery")).toBeTruthy();
  expect(table().getByText("0.75")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Example ID"), {
    target: { value: "ETUR" },
  });
  expect(screen.getByText("No matching examples.")).toBeTruthy();
  click("Improved 1");
  expect(table().getByText("Returns")).toBeTruthy();
  click("Reset filters");
  expect(table().getAllByRole("row")).toHaveLength(6);
  click("Unchanged 1");
  expect(table().getByText("Tracking")).toBeTruthy();
});

it("ignores floating-point noise from repetition order without masking small scores", () => {
  const mean = (scores: number[]) =>
    scores.reduce((a, b) => a + b, 0) / scores.length;
  const baseline = mean([0.1, 0.2, 0.3]),
    candidate = mean([0.3, 0.2, 0.1]);
  expect(candidate).toBeLessThan(baseline);
  render(
    <Breakdown
      bridge={bridge}
      ids={["permuted", "tiny"]}
      metrics={[
        {
          id: "metric",
          definition: { direction: "higher", version: "1" },
          rows: [
            { baseline, candidate },
            { baseline: 1e-20, candidate: 0 },
          ],
        },
      ]}
    />,
  );
  expect(screen.getByRole("row", { name: /permuted/ }).textContent).toContain(
    "Unchanged",
  );
  expect(screen.getByRole("row", { name: /tiny/ }).textContent).toContain(
    "Regression",
  );
});
