// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  act,
} from "@testing-library/react";
import { it, expect, afterEach, vi } from "vitest";
import { definition, task } from "@eval/contracts/example";
import { compileDefinition } from "@eval/contracts/compile";
import Inbox from "../apps/web/src/app/inbox/page";
const detail = {
  id: "one",
  queue: "support",
  role: "reviewer",
  closed: false,
  definition: compileDefinition(definition),
  task,
  events: [],
  target: "Answer",
};
const list = { tasks: [detail, { ...detail, id: "two", closed: true }] };
const entry = {
  actor: "alice",
  revision: 1,
  annotation: { supported: true, quality: 5, reason: "Complete" },
};
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(name) }));
  });
};
const mock = vi.fn();
const reply = (data: unknown, status = 200) =>
  mock.mockResolvedValueOnce(Response.json(data, { status }));
function start() {
  vi.stubGlobal("fetch", mock);
  render(<Inbox />);
  change("Reviewer key", "alice");
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mock.mockReset();
});
async function open() {
  start();
  reply(list);
  await click("Open queue");
}
function complete() {
  change("Is the answer supported?", "true");
  change("Answer quality", "5");
  change("Evidence match", "Complete");
}
it("saves once, requires reload on conflicts and forgets work on denial", async () => {
  await open();
  reply({}, 500);
  await click("one");
  expect(screen.getByText(/Unable to load task/)).toBeTruthy();
  reply(detail);
  await click("one");
  complete();
  reply(entry);
  await click("Submit review");
  expect(screen.getByText("Review saved")).toBeTruthy();
  reply({}, 409);
  await click("Update review");
  expect(screen.getByText(/Conflict/)).toBeTruthy();
  expect(JSON.parse(mock.mock.calls.at(-1)![1].body).expectedRevision).toBe(1);
  reply({ ...detail, events: [entry] });
  await click("Reload task");
  mock.mockRejectedValueOnce(Error());
  await click("Update review");
  expect(screen.getByText(/Save uncertain/)).toBeTruthy();
  reply({}, 403);
  await click("Reload task");
  expect(screen.getByText("Access denied")).toBeTruthy();
  expect(screen.queryByText("Answer")).toBeNull();
});
it("requires both evidence and justification, preserving the revision vector", async () => {
  await open();
  const judge = { ...detail, role: "adjudicator", reviewers: ["alice"] };
  reply(judge);
  await click("one");
  expect(screen.getByText("Pending: alice")).toBeTruthy();
  reply({ ...judge, events: [entry] });
  await click("Reload task");
  complete();
  await click("Finalize decision");
  expect(screen.getByText("Enter a rationale")).toBeTruthy();
  change("Rationale", " Confirmed ");
  reply({ ...entry, actor: "judge", rationale: "Confirmed" });
  await click("Finalize decision");
  expect(JSON.parse(mock.mock.calls.at(-1)![1].body)).toMatchObject({
    expectedRevisions: { alice: 1 },
    rationale: "Confirmed",
  });
  expect(screen.getByText("Decision final")).toBeTruthy();
  expect(screen.getByText("Rationale: Confirmed")).toBeTruthy();
});
it("ignores obsolete results and failures", async () => {
  start();
  for (const success of [true, false]) {
    let release!: () => void;
    mock.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          release = () =>
            success ? resolve(Response.json(list)) : reject(Error());
        }),
    );
    await click("Open queue");
    change("Reviewer key", success ? "bob" : "judge");
    await act(async () => release());
    expect(screen.queryByText("Choose a task")).toBeNull();
    expect(screen.queryByText("Unable to load queue")).toBeNull();
  }
  reply({}, 502);
  await click("Open queue");
  expect(screen.getByText("Unable to load queue")).toBeTruthy();
  reply({ tasks: [] });
  await click("Open queue");
  expect(screen.getByText("No assignments")).toBeTruthy();
});
