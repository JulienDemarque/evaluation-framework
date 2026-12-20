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
it("SEGMENT-01 respects direction, missing outcomes and a reversible subset", () => {
  const ids = ["Returns", "Delivery", "Tracking", "Pickup", "Other"];
  const rows = [
    { baseline: 1, candidate: 0 },
    { baseline: 0, candidate: 0.75 },
    { baseline: 0, candidate: 0 },
    {
      baseline: null,
      candidate: 1,
      baselineMissing: { repetition: 2, status: "task_failed" },
    },
    {
      baseline: 1,
      candidate: null,
      candidateMissing: { repetition: 3, status: "evaluator_failed" },
    },
  ];
  render(
    <Breakdown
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
