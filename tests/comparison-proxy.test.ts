import { afterEach, it, expect, vi } from "vitest";
import { GET } from "../apps/web/src/app/api/runs/route";
import { POST } from "../apps/web/src/app/api/compare/route";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("forwards only project authorization to the fixed run list endpoint", async () => {
  vi.stubEnv("TRACE_API_PORT", "4311");
  const mock = vi.fn().mockResolvedValue(Response.json({ runs: [] }));
  vi.stubGlobal("fetch", mock);
  const result = await GET(
    new Request("http://localhost/api/runs?project=other", {
      headers: { authorization: "Bearer demo", cookie: "private" },
    }),
  );
  expect(mock).toHaveBeenCalledWith(
    "http://127.0.0.1:4311/api/v1/runs",
    expect.objectContaining({
      headers: { authorization: "Bearer demo" },
      redirect: "error",
      cache: "no-store",
    }),
  );
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(await result.json()).toEqual({ runs: [] });
});
it("streams comparison IDs to loopback while preserving denial responses", async () => {
  vi.stubEnv("TRACE_API_PORT", undefined);
  const mock = vi
    .fn()
    .mockResolvedValue(
      Response.json({ error: { code: "unauthorized" } }, { status: 401 }),
    );
  vi.stubGlobal("fetch", mock);
  const body = JSON.stringify({ baseline: "a", candidate: "b" });
  const result = await POST(
    new Request("http://localhost/api/compare", { method: "POST", body }),
  );
  const [url, options] = mock.mock.calls[0];
  expect(url).toBe("http://127.0.0.1:4000/api/v1/compare");
  expect(options.headers).toEqual({
    authorization: "",
    "content-type": "application/json",
  });
  expect(options.method).toBe("POST");
  expect(await new Response(options.body).text()).toBe(body);
  expect(result.status).toBe(401);
  expect(result.headers.get("cache-control")).toBe("no-store");
});
it("streams dashboard requests only to the loopback reader", async () => {
  const { POST } = await import("../apps/web/src/app/api/experiments/route");
  vi.stubEnv("TRACE_API_PORT", "4311");
  const fetch = vi.fn().mockResolvedValue(Response.json({ experiments: [] }));
  vi.stubGlobal("fetch", fetch);
  const response = await POST(
    new Request("http://localhost/api/experiments?project=bad", {
      method: "POST",
      headers: { authorization: "Bearer local", cookie: "secret" },
      body: "{}",
    }),
  );
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(fetch.mock.calls[0][0]).toBe(
    "http://127.0.0.1:4311/api/v1/experiments",
  );
  expect(fetch.mock.calls[0][1].headers).toEqual({
    authorization: "Bearer local",
    "content-type": "application/json",
  });
  expect(await new Response(fetch.mock.calls[0][1].body).text()).toBe("{}");
});
