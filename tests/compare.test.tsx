// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import Compare from "../apps/web/src/app/compare/page";

const sample = {
  runId: "a",
  experimentId: "exp",
  variantId: "v",
  variantVersion: "1",
  datasetId: "d",
  datasetVersion: "hash",
  evaluator: { id: "exact", version: "1" },
};
const runs = [
  sample,
  { ...sample, runId: "b" },
  { ...sample, runId: "c", experimentId: "other" },
];
function edit(name: string, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
function setup() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  render(<Compare />);
  edit("Project key", "demo");
  return request;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function load() {
  const request = setup();
  request.mockResolvedValueOnce(Response.json({ runs }));
  click("Load runs");
  await screen.findByLabelText("Baseline");
  edit("Baseline", "c");
  expect(screen.getByRole("status").textContent).toMatch(/No compatible/);
  edit("Baseline", "a");
  edit("Candidate", "b");
  return request;
}
it("preserves missing scores on either side, valid null and failed predictions", async () => {
  const request = await load();
  const pairs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [null, 1],
    [0, null],
  ].map(([a, b], i) => ({
    item: { id: String(i), input: "example", reference: true },
    baseline: {
      score: a,
      status: a === null ? "failed" : "completed",
      output: null,
    },
    candidate: {
      score: b,
      status: "completed",
      output: 1,
      judgment: { status: b === null ? "invalid_output" : "completed" },
    },
  }));
  request.mockResolvedValueOnce(Response.json({ pairs }));
  click("Compare");
  await screen.findByText("Comparison ready.");
  expect(request.mock.calls[1]).toMatchObject([
    "/api/compare",
    { method: "POST", body: JSON.stringify({ baseline: "a", candidate: "b" }) },
  ]);
  expect(
    [...document.querySelectorAll("dd")].map((el) => el.textContent),
  ).toEqual(["5", "1", "1", "1", "2"]);
  expect(screen.getByText("No prediction")).toBeTruthy();
  expect(screen.getAllByText("null")).toHaveLength(4);
  expect(screen.getByText(/invalid_output/)).toBeTruthy();
  edit("Filter by outcome", "Unscored");
  expect(
    screen.getByText(/Showing 2 of 5 items · Scored pairs 3 of 5/),
  ).toBeTruthy();
  expect(document.querySelectorAll("details")).toHaveLength(2);
  expect(request).toHaveBeenCalledTimes(2);
  edit("Candidate", "");
  expect(screen.queryByText("Paired items")).toBeNull();
});
it.each([401, 403, 404])("clears runs after status %i", async (status) => {
  const request = await load();
  request.mockResolvedValueOnce(new Response(null, { status }));
  click("Compare");
  await screen.findByText(
    status === 404 ? /Run unavailable/ : /Check your project key/,
  );
  expect(screen.queryByLabelText("Baseline")).toBeNull();
});
it("retries without exposing failures", async () => {
  const request = setup();
  request.mockResolvedValueOnce(new Response(null, { status: 500 }));
  click("Load runs");
  await screen.findByText(/Try again/);
  request.mockResolvedValueOnce(Response.json({ runs: [] }));
  click("Load runs");
  await screen.findByText(/No completed/);
});
it.each(["ok", "denied", "failure"])(
  "ignores late %s after key changes",
  async (mode) => {
    const request = setup();
    let resolve!: (r: Response) => void;
    let reject!: (reason: Error) => void;
    request.mockReturnValueOnce(
      new Promise((ok, fail) => {
        resolve = ok;
        reject = fail;
      }),
    );
    click("Load runs");
    expect(screen.getByRole("status").textContent).toMatch(/Loading/);
    edit("Project key", "other");
    await act(async () => {
      if (mode === "failure") reject(Error("private"));
      else
        resolve(
          mode === "ok"
            ? Response.json({ runs })
            : new Response(null, { status: 401 }),
        );
    });
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.queryByLabelText("Baseline")).toBeNull();
  },
);

it("recovers from an empty category with no scored pairs", async () => {
  const request = await load();
  const outcome = { score: null, status: "failed" };
  request.mockResolvedValueOnce(
    Response.json({
      pairs: [
        { item: { id: "missing" }, baseline: outcome, candidate: outcome },
      ],
    }),
  );
  click("Compare");
  await screen.findByText("Comparison ready.");
  edit("Filter by outcome", "Improved");
  expect(screen.getByText(/No matches/)).toBeTruthy();
  expect(
    screen.getByText(/Showing 0 of 1 items · Scored pairs 0 of 1/),
  ).toBeTruthy();
  edit("Filter by outcome", "All");
  expect(document.querySelectorAll("details")).toHaveLength(1);
});
