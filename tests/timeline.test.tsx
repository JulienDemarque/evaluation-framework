// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { TraceWaterfall, type Span } from "../apps/web/src/app/TraceWaterfall";

afterEach(cleanup);

function span(spanId: string, parentSpanId?: string): Span {
  return {
    name: spanId,
    service: "orders",
    spanId,
    parentSpanId,
    startTimeUnixNano: "1800000000000000001",
    endTimeUnixNano: "1800000000000000001",
    status: 0,
  };
}

function show(spans: Span[]) {
  const { container } = render(
    <TraceWaterfall spans={spans} truncated={false} id="sample" />,
  );
  return () =>
    Array.from(container.querySelectorAll("details"), (el) => [
      el.dataset.spanId,
      el.dataset.depth,
    ]);
}

it("keeps a shared clock and parent order when filtering a skewed trace", () => {
  const rows = show([
    {
      ...span("lookup", "agent"),
      kind: "TOOL",
      status: 2,
      endTimeUnixNano: "1800000000000001001",
    },
    {
      ...span("agent"),
      kind: "AGENT",
      startTimeUnixNano: "1800000000001000001",
      endTimeUnixNano: "1800000001000000001",
    },
    {
      ...span("generate", "agent"),
      kind: "LLM",
      startTimeUnixNano: "1800000000250000001",
      endTimeUnixNano: "1800000000750000001",
    },
  ]);
  expect(rows()).toEqual([
    ["agent", "0"],
    ["lookup", "1"],
    ["generate", "1"],
  ]);
  expect(screen.getByText("1 µs")).toBeTruthy();
  expect(screen.getByText("500 ms")).toBeTruthy();
  expect(screen.getByText("Errors").nextElementSibling?.textContent).toBe("1");
  const filter = (value: string) =>
    fireEvent.change(screen.getByLabelText("Filter operations"), {
      target: { value },
    });
  filter(" llM ");
  expect(rows()).toEqual([["generate", "1"]]);
  expect(screen.getByTestId("span-bar").style.left).toBe("25%");
  expect(screen.getByTestId("span-bar").style.width).toBe("50%");
  expect(screen.getByText("Offset 250000000 ns")).toBeTruthy();
  filter("lookup");
  expect(rows()).toEqual([["lookup", "1"]]);
  filter("missing");
  expect(screen.getByText("No matching operations.")).toBeTruthy();
  filter("orders");
  expect(rows()).toHaveLength(3);
  filter("");
  expect(rows()).toHaveLength(3);
});

it("recovers orphan and cyclic components once, including zero-duration spans", () => {
  const rows = show([
    span("leaf", "a"),
    span("a", "b"),
    span("b", "a"),
    span("orphan", "unknown"),
    span("self", "self"),
  ]);
  expect(rows()).toEqual([
    ["orphan", "0"],
    ["a", "0"],
    ["leaf", "1"],
    ["b", "1"],
    ["self", "0"],
  ]);
  expect(screen.getAllByText("Cycle")).toHaveLength(2);
  expect(screen.getByText("Missing parent")).toBeTruthy();
  expect(
    screen.getAllByTestId("span-bar").every((bar) => bar.style.width === "0%"),
  ).toBe(true);
});

it("anchors the clock at the earliest timestamp even when input is unsorted", () => {
  show([
    {
      ...span("late"),
      startTimeUnixNano: "1800000000000000002",
      endTimeUnixNano: "1800000000000000002",
    },
    span("early"),
  ]);
  expect(screen.getByText("Offset 1 ns")).toBeTruthy();
  expect(screen.getByText("Offset 0 ns")).toBeTruthy();
});
