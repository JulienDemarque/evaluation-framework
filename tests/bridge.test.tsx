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

const request = vi.fn();
const select = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const click = async (name: string) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const respond = (body: unknown, status = 200) =>
  request.mockResolvedValueOnce(Response.json(body, { status }));
const selection = { baseline: "a", candidate: "b", exampleId: "returns" };
const evidence = {
  input: "How long?",
  baseline: [
    { repetition: 1, status: "completed", output: null },
    { repetition: 2, status: "completed", output: 30 },
    { repetition: 3, status: "failed" },
  ],
  candidate: [
    { repetition: 1, status: "completed", output: 14 },
    { repetition: 2, status: "failed" },
    { repetition: 3, status: "completed", output: "<script>bad()</script>" },
  ],
};
const inspect = "Inspect returns",
  send = "Send to review",
  key = "Dispatch key";
async function compare() {
  vi.stubGlobal("fetch", request);
  render(<Dashboard />);
  select("Project key", "read");
  respond({
    experiments: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ],
  });
  await click("Load experiments");
  for (const name of ["A", "B"])
    fireEvent.click(screen.getByLabelText("Select " + name));
  respond({
    exampleIds: ["returns"],
    evaluations: ["exact", "quality"].map((id, i) => ({
      status: "compatible",
      id,
      definition: { version: "1", direction: "higher" },
      rows: [{ baseline: 1, candidate: 0 }],
      paired: 1,
      total: 1 + i,
      baseline: 1,
      candidate: 0,
      difference: -1,
      interval: { low: -1, high: -1 },
    })),
  });
  await click("Compare selected");
}
async function open() {
  respond(evidence);
  await click(inspect);
}
function defer() {
  let resolve!: (value: Response) => void;
  request.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  return async (status = 200) =>
    act(async () => {
      resolve(Response.json({ taskId: "stale" }, { status }));
    });
}
afterEach(() => {
  cleanup();
  request.mockReset();
  vi.unstubAllGlobals();
});

it("BRIDGE-01 inspects one pair, distinguishes null from failure and sends only exact repetition identifiers", async () => {
  await compare();
  expect(screen.getAllByText("Incomplete evidence")).toHaveLength(1);
  const original = screen.getByRole("table", {
    name: "Evaluator comparison",
  }).textContent;
  await open();
  expect(request.mock.calls.at(-1)![1]).toMatchObject({
    body: JSON.stringify(selection),
    headers: { authorization: "Bearer read" },
  });
  expect(document.activeElement?.textContent).toContain(
    "Review pair · returns",
  );
  expect(screen.getByText("null")).toBeTruthy();
  expect(screen.getByText("14")).toBeTruthy();
  expect(button(send).disabled).toBe(true);
  select(key, "secret");
  expect(button(send).disabled).toBe(false);
  select("Baseline repetition", "3");
  expect(screen.getByText("No prediction")).toBeTruthy();
  expect(button(send).disabled).toBe(true);
  select("Baseline repetition", "2");
  select("Candidate repetition", "2");
  expect(screen.getByText("No prediction")).toBeTruthy();
  expect(button(send).disabled).toBe(true);
  select("Candidate repetition", "3");
  expect(screen.getByText("30")).toBeTruthy();
  expect(screen.getByText(/<script>/)).toBeTruthy();
  expect(
    screen.getByRole("table", { name: "Evaluator comparison" }).textContent,
  ).toBe(original);
  expect(button(send).disabled).toBe(true);
  select(key, "dispatch");
  request.mockRejectedValueOnce(Error());
  await click(send);
  expect(screen.getByText(/Delivery uncertain/)).toBeTruthy();
  respond({ taskId: "task-1" });
  await click(send);
  for (const [path, init] of request.mock.calls.slice(-2)) {
    expect(path).toBe("/api/experiments");
    expect(JSON.parse(init.body)).toEqual({
      ...selection,
      baselineRepetition: 2,
      candidateRepetition: 3,
      dispatchKey: "dispatch",
    });
  }
  expect(screen.getByText("Review queued · task-1")).toBeTruthy();
  expect(
    screen
      .getByRole("link", { name: "Open review queue" })
      .getAttribute("href"),
  ).toBe("/inbox");
  expect(button(send).disabled).toBe(true);
  select(key, "replacement");
  expect(screen.queryByText("Review queued · task-1")).toBeNull();
  await click(inspect);
  expect(screen.queryByLabelText(key)).toBeNull();
});

it("clears the key on dispatch denial and removes the comparison on read denial", async () => {
  await compare();
  await open();
  select(key, "wrong");
  respond({}, 403);
  await click(send);
  expect(screen.getByText(/Dispatch denied/)).toBeTruthy();
  expect(button(send).disabled).toBe(true);
  select(key, "dispatch");
  for (const [code, text] of [
    [413, /review size limit/],
    [422, /Missing prediction/],
    [409, /Incompatible experiments/],
    [401, /Access denied/],
  ] as const) {
    respond({}, code);
    await click(send);
    expect(screen.getByText(text)).toBeTruthy();
  }
  expect(screen.queryByText("How long?", { exact: false })).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
  expect((screen.getByLabelText("Project key") as HTMLInputElement).value).toBe(
    "",
  );
});

it("handles inspect errors, filters and late replies across authorization changes", async () => {
  await compare();
  for (const [code, text] of [
    [409, /Incompatible experiments/],
    [500, /Unable to load/],
  ] as const) {
    respond({}, code);
    await click(inspect);
    expect(screen.getByText(text)).toBeTruthy();
    await click(inspect);
  }
  for (const code of [200, 403]) {
    const finish = defer();
    await click(inspect);
    await click("Reset filters");
    await finish(code);
    expect(screen.queryByRole("region", { name: "Pair review" })).toBeNull();
  }
  for (const code of [200, 401]) {
    await open();
    select(key, "first");
    const finish = defer();
    await click(send);
    expect(button(send).disabled).toBe(true);
    select(key, "another");
    await finish(code);
    expect(screen.queryByText(/stale/)).toBeNull();
    expect(button(send).disabled).toBe(false);
    await click(inspect);
  }
  respond({}, 403);
  await click(inspect);
  expect(screen.getByText("Access denied.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});
