// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import Dashboard from "../apps/web/src/app/experiments/page";

const sample = {
  name: "Baseline",
  id: "base",
  datasetId: "support",
  datasetVersion: "8",
  taskVersion: "1",
  examples: 1,
  repetitions: 2,
};
const list = {
  experiments: [
    sample,
    { ...sample, id: "next", name: "Revised" },
    { ...sample, id: "third", name: "Third" },
  ],
};
const mock = vi.fn();
const reply = (body: unknown, status = 200) =>
  mock.mockResolvedValueOnce(Response.json(body, { status }));
const edit = (value: string) =>
  fireEvent.change(screen.getByLabelText("Project key"), { target: { value } });
const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};
const select = (name: string) =>
  fireEvent.click(screen.getByLabelText("Select " + name));
const status = () => screen.getByRole("status").textContent;
function setup() {
  vi.stubGlobal("fetch", mock);
  render(<Dashboard />);
  edit("secret");
}
afterEach(() => {
  cleanup();
  mock.mockReset();
  vi.unstubAllGlobals();
});

it("isolates trace evidence and clears the detail on denial", async () => {
  setup();
  reply(list);
  await click("Load experiments");
  const execution = {
    exampleId: "returns",
    traceId: "a".repeat(32),
    spanId: "aaa",
    repetition: 1,
    status: "completed",
    output: null,
    scores: [{ id: "exact", score: 0 }],
  };
  reply({
    items: [{ id: "returns", input: "When?", reference: 30 }],
    executions: [
      execution,
      {
        ...execution,
        traceId: "b".repeat(32),
        repetition: 2,
        status: "failed",
        scores: [{ id: "quality", score: null, status: "task_failed" }],
      },
    ],
  });
  await click("Revised");
  await click("returns");
  expect(screen.getByText("null")).toBeTruthy();
  expect(screen.getByText("0")).toBeTruthy();
  expect(screen.getByText("No prediction")).toBeTruthy();
  expect(screen.getByText(/Unscored/)).toBeTruthy();
  const span = {
    spanId: "aaa",
    name: "lookup",
    service: "sdk",
    status: 1,
    startTimeUnixNano: "10",
    endTimeUnixNano: "1000010",
  };
  reply({ spans: [span], truncated: true });
  await click("Trace 1");
  expect(screen.getByText(/lookup.*1 ms/)).toBeTruthy();
  expect(screen.getByText("Partial trace")).toBeTruthy();
  reply({ spans: [{ ...span, spanId: "bbb" }] });
  await click("Trace 2");
  expect(status()).toBe("Trace unavailable");
  expect(screen.queryByText(/lookup/)).toBeNull();
  reply({ spans: [span], truncated: false });
  await click("Trace 1");
  expect(screen.queryByText("Partial trace")).toBeNull();
  reply({}, 403);
  await click("Trace 2");
  expect(status()).toMatch(/Access denied/);
  expect(screen.queryByText("When?")).toBeNull();
  expect(screen.queryByText("Baseline")).toBeNull();
});

it("compares in selection order with explicit unavailable states", async () => {
  setup();
  reply(list);
  await click("Load experiments");
  select("Revised");
  select("Baseline");
  expect(
    (screen.getByLabelText("Select Third") as HTMLInputElement).disabled,
  ).toBe(true);
  select("Revised");
  select("Revised");
  reply({}, 409);
  await click("Compare selected");
  expect(status()).toMatch(/Incompatible/);
  const result = {
    id: "exact",
    status: "compatible",
    definition: { version: "1", direction: "higher" },
    rows: [{ baseline: 0, candidate: 1 }],
    paired: 3,
    total: 4,
    baseline: 0,
    candidate: 1,
    difference: 1,
    interval: { low: 0, high: 1 },
  };
  reply({
    exampleIds: ["first"],
    evaluations: [
      result,
      {
        ...result,
        id: "cost",
        interval: null,
        reason: "no_pairs",
        candidate: null,
        baseline: null,
        difference: null,
      },
      { id: "quality", status: "incompatible" },
    ],
  });
  await click("Compare selected");
  expect(mock.mock.calls.at(-1)![1]).toMatchObject({
    body: JSON.stringify({
      baseline: "base",
      candidate: "next",
      includeExamples: true,
    }),
    headers: { authorization: "Bearer secret" },
  });
  expect(
    screen.getByText("3 / 4", { selector: "tr:first-child td" }),
  ).toBeTruthy();
  expect(screen.getByText("[0.000, 1.000]")).toBeTruthy();
  expect(screen.getByText("Incompatible evaluator")).toBeTruthy();
  expect(screen.getByText(/no pairs/)).toBeTruthy();
  expect(screen.getByText("first")).toBeTruthy();
  reply({
    exampleIds: ["first"],
    evaluations: [{ id: "x", status: "incompatible" }],
  });
  await click("Compare selected");
  expect(screen.queryByText("first")).toBeNull();
  reply({ experiments: [] });
  await click("Load experiments");
  expect(status()).toBe("No experiments");
  expect(JSON.parse(mock.mock.calls.at(-1)![1].body)).toEqual({});
});
it("ignores late success and failure after credential changes", async () => {
  setup();
  for (const success of [true, false]) {
    let release!: () => void;
    mock.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          release = () =>
            success ? resolve(Response.json(list)) : reject(Error());
        }),
    );
    await click("Load experiments");
    expect(status()).toMatch(/Loading/);
    edit(success ? "second" : "third");
    await act(async () => release());
    expect(status()).toBe("");
    expect(screen.queryByText("Baseline")).toBeNull();
  }
  reply({}, 503);
  await click("Load experiments");
  expect(status()).toMatch(/Try again/);
  reply({}, 401);
  await click("Load experiments");
  expect(status()).toMatch(/Access denied/);
});
it("keeps identical SDK names distinct when choosing the baseline and reading the result", async () => {
  setup();
  reply({ experiments: [sample, { ...sample, id: "next" }] });
  await click("Load experiments");
  select("Baseline · next");
  select("Baseline · base");
  reply({ evaluations: [] });
  await click("Compare selected");
  expect(
    screen.getByRole("columnheader", { name: "Baseline · Baseline · next" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("columnheader", { name: "Candidate · Baseline · base" }),
  ).toBeTruthy();
  expect(JSON.parse(mock.mock.calls.at(-1)![1].body)).toEqual({
    baseline: "next",
    candidate: "base",
    includeExamples: true,
  });
});

it("DASH-02 compares distinct pages by ID, retries and removes off-page selections", async () => {
  setup();
  const first = { experiments: [sample], next: "step-1" };
  const middle = { experiments: [{ ...sample, id: "second" }], next: "step-2" };
  reply(first);
  await click("Load experiments");
  const lastQuery = () => JSON.parse(mock.mock.calls.at(-1)![1].body);
  const selected = (id: string) =>
    (screen.getByLabelText("Select Baseline · " + id) as HTMLInputElement)
      .checked;
  await click("Previous page");
  expect(mock).toHaveBeenCalledTimes(1);
  select("Baseline · base");
  reply({}, 503);
  await click("Next page");
  expect(status()).toMatch(/Try again/);
  expect(screen.getByText("Page 1")).toBeTruthy();
  expect(selected("base")).toBe(true);
  expect(lastQuery()).toEqual({ after: "step-1" });
  reply(middle);
  await click("Next page");
  expect(lastQuery()).toEqual({ after: "step-1" });
  expect(status()).toMatch(/page 2/);
  expect(selected("second")).toBe(false);
  select("Baseline · second");
  reply({ experiments: [{ ...sample, id: "third" }] });
  await click("Next page");
  expect(lastQuery()).toEqual({ after: "step-2" });
  await click("Next page");
  expect(mock).toHaveBeenCalledTimes(4);
  reply(middle);
  await click("Previous page");
  expect(selected("second")).toBe(true);
  expect(lastQuery()).toEqual({ after: "step-1" });
  reply(first);
  await click("Previous page");
  expect(lastQuery()).toEqual({});
  expect(selected("base")).toBe(true);
  reply({ evaluations: [] });
  await click("Compare selected");
  expect(lastQuery()).toEqual({
    baseline: "base",
    candidate: "second",
    includeExamples: true,
  });
  expect(
    screen.getByRole("columnheader", { name: "Baseline · Baseline · base" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("columnheader", { name: "Candidate · Baseline · second" }),
  ).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Compare experiments" }),
  );
  await click("Remove candidate");
  expect(screen.queryByText("Compare experiments")).toBeNull();
  expect(selected("base")).toBe(true);
  await click("Remove baseline");
  expect(selected("base")).toBe(false);
  reply({ items: [], executions: [] });
  await click("Baseline · base");
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Baseline · base · Examples" }),
  );
});

it("DASH-02 blocks repeat navigation, ignores late pages and clears cursors on denial", async () => {
  setup();
  const first = { experiments: [sample], next: "private" };
  reply(first);
  await click("Load experiments");
  select("Baseline · base");
  let release!: () => void;
  mock.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(Response.json(list));
      }),
  );
  await click("Next page");
  await click("Previous page");
  await click("Next page");
  expect(mock).toHaveBeenCalledTimes(2);
  edit("other");
  await act(async () => release());
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove baseline" })).toBeNull();
  expect(screen.queryByText("Revised")).toBeNull();
  reply(first);
  await click("Load experiments");
  expect(JSON.parse(mock.mock.calls.at(-1)![1].body)).toEqual({});
  select("Baseline · base");
  reply({}, 403);
  await click("Next page");
  expect(status()).toMatch(/Access denied/);
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove baseline" })).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
});
