// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../apps/web/src/app/api/traces/route";
import RootLayout, { metadata } from "../apps/web/src/app/layout";
import Home from "../apps/web/src/app/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const traceId = "a".repeat(32);
const traces = [
  { traceId, spanCount: 1 },
  { traceId: "b".repeat(32), spanCount: 1001 },
];
const span = {
  name: "retrieve",
  service: "demo",
  spanId: "1".repeat(16),
  startTimeUnixNano: "1800000000000000001",
  endTimeUnixNano: "1800000000000000003",
  status: 1,
};
const child = {
  ...span,
  spanId: "2".repeat(16),
  parentSpanId: span.spanId,
  status: 2,
};

function mockFetch() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  return request;
}

function edit(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function load() {
  fireEvent.click(screen.getByRole("button", { name: "Load traces" }));
}
function open() {
  render(<Home />);
  edit("Project key", "demo");
  load();
}

it("renders an English document with the explorer inside its body", () => {
  const html = renderToStaticMarkup(
    <RootLayout>
      <Home />
    </RootLayout>,
  );
  expect(metadata.title).toBe("Evaluation Framework");
  expect(html).toContain('<html lang="en">');
  const page = new DOMParser().parseFromString(html, "text/html");
  expect(page.body.querySelector("h1")?.textContent).toBe("Trace explorer");
});

describe("trace explorer", () => {
  it("filters by normalized ID, distinguishes roots from children and warns about truncated responses", async () => {
    const request = mockFetch()
      .mockResolvedValueOnce(Response.json({ traces }))
      .mockResolvedValueOnce(
        Response.json({ spans: [span, child], truncated: true }),
      )
      .mockResolvedValueOnce(
        Response.json({ spans: [span], truncated: false }),
      );
    open();
    const many = await screen.findByRole("button", { name: /1001 spans$/ });
    fireEvent.click(many);
    await screen.findByText("Showing the first 1,000 spans.");
    expect(many.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Root")).toBeTruthy();
    expect(screen.getAllByText(span.spanId)).toHaveLength(2);
    expect(screen.getByText("demo / retrieve · Error")).toBeTruthy();
    expect(screen.getAllByText("Duration 2 ns")).toHaveLength(2);
    edit("Filter by trace ID", "none");
    expect(screen.getByText("No matching traces.")).toBeTruthy();
    edit("Filter by trace ID", "  AA ");
    expect(screen.queryByRole("button", { name: /1001 spans$/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /1 span$/ }));
    await screen.findByText("Span details");
    expect(screen.queryByText(/Showing the first/)).toBeNull();
    expect(request).toHaveBeenLastCalledWith(
      "/api/traces?id=" + traceId,
      expect.objectContaining({
        headers: { Authorization: "Bearer demo" },
        cache: "no-store",
      }),
    );
    edit("Project key", "new");
    expect(screen.queryByText("Span details")).toBeNull();
    expect(screen.queryByLabelText("Filter by trace ID")).toBeNull();
  });

  it.each([
    [401, "Check your project key."],
    [404, "Trace unavailable."],
    [500, "Trace service unavailable."],
  ] as const)("reports HTTP %i and allows retry", async (status, message) => {
    mockFetch()
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValueOnce(Response.json({ traces: [] }));
    open();
    await screen.findByText(message);
    load();
    await screen.findByText("No traces yet. Send a synthetic batch.");
  });

  it("reports an unexpected rejection without exposing its contents", async () => {
    mockFetch().mockRejectedValueOnce(new Error("private"));
    open();
    await screen.findByText("Request failed.");
    expect(screen.queryByText("private")).toBeNull();
  });

  it.each([401, 403])(
    "clears evidence on denied detail (%i)",
    async (status) => {
      mockFetch()
        .mockResolvedValueOnce(Response.json({ traces }))
        .mockResolvedValueOnce(
          Response.json({ spans: [span], truncated: false }),
        )
        .mockResolvedValueOnce(new Response(null, { status }));
      open();
      fireEvent.click(await screen.findByRole("button", { name: /1 span$/ }));
      await screen.findByText("Span details");
      edit("Filter by trace ID", "aa");
      fireEvent.click(screen.getByRole("button", { name: /1 span$/ }));
      await screen.findByText("Check your project key.");
      expect(screen.queryByLabelText("Filter by trace ID")).toBeNull();
      expect(screen.queryByText(traceId)).toBeNull();
      expect(screen.queryByText("Span details")).toBeNull();
    },
  );

  it.each(["success", "failure", "denied"])(
    "discards late %s after the key changes",
    async (outcome) => {
      let finish!: () => void;
      const request = mockFetch().mockImplementationOnce(
        () =>
          new Promise<Response>((resolve, reject) => {
            finish = () =>
              outcome === "success"
                ? resolve(Response.json({ traces }))
                : outcome === "denied"
                  ? resolve(new Response(null, { status: 403 }))
                  : reject(new Error("stale"));
          }),
      );
      open();
      expect(screen.getByRole("status").textContent).toBe("Loading…");
      edit("Project key", "other");
      expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
      await act(async () => finish());
      expect(screen.getByRole("status").textContent).toBe("");
      expect(screen.queryByLabelText("Filter by trace ID")).toBeNull();
    },
  );
});

describe("read proxy", () => {
  const url = "http://localhost/api/traces";
  it("rejects malformed IDs without contacting the API", async () => {
    const request = mockFetch();
    const res = await GET(new Request(url + "?id=invalid"));
    expect(res.status).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });
  it("passes the authorization header and preserves a non-cacheable upstream response", async () => {
    vi.stubEnv("TRACE_API_PORT", "4311");
    const request = mockFetch().mockResolvedValue(
      Response.json({ error: "missing" }, { status: 404 }),
    );
    const res = await GET(
      new Request(url + "?id=" + traceId, {
        headers: { Authorization: "Bearer demo" },
      }),
    );
    expect(request).toHaveBeenCalledWith(
      "http://127.0.0.1:4311/api/v1/traces/" + traceId,
      expect.objectContaining({
        headers: { authorization: "Bearer demo" },
        cache: "no-store",
        redirect: "error",
      }),
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "missing" });
  });
  it("defaults to the loopback API and returns 502 on connection failure", async () => {
    vi.stubEnv("TRACE_API_PORT", undefined);
    const request = mockFetch().mockRejectedValue(new Error("private"));
    const res = await GET(new Request(url));
    expect(request).toHaveBeenCalledWith(
      "http://127.0.0.1:4000/api/v1/traces",
      expect.objectContaining({ headers: { authorization: "" } }),
    );
    expect(res.status).toBe(502);
    expect(await res.text()).toBe("");
  });
});
