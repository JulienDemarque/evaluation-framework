import { it, expect, vi, afterEach } from "vitest";
import { GET as list } from "../apps/web/src/app/api/reviews/route";
import { GET, POST } from "../apps/web/src/app/api/reviews/[id]/route";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("restricts paths, strips cookies and streams only the submission", async () => {
  const fetch = vi
    .fn()
    .mockImplementation(() => Promise.resolve(Response.json({})));
  vi.stubGlobal("fetch", fetch);
  const request = new Request("http://localhost/?other", {
    headers: { cookie: "s", authorization: "Bearer test" },
  });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  expect((await GET(request, params("../runs"))).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
  await list(request);
  await GET(request, params("x"));
  await POST(new Request(request, { method: "POST", body: "{}" }), params("x"));
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/api/v1/reviews",
    "/api/v1/reviews/x",
    "/api/v1/reviews/x",
  ]);
  expect(fetch.mock.calls[1][1].headers).toEqual({
    authorization: "Bearer test",
  });
  expect(await new Response(fetch.mock.calls[2][1].body).text()).toBe("{}");
});
