// Only route handlers supply paths. Never forward cookies, query strings or redirects.
export async function forward(
  request: Request,
  path:
    | "reviews"
    | `reviews/${string}`
    | "runs"
    | "experiments"
    | "compare"
    | "traces"
    | `traces/${string}`,
) {
  const authorization = request.headers.get("authorization") ?? "";
  const options: RequestInit & { duplex?: "half" } =
    path === "compare" ||
    path === "experiments" ||
    (path.startsWith("reviews/") && request.method === "POST")
      ? {
          method: "POST",
          headers: { authorization, "content-type": "application/json" },
          body: request.body,
          duplex: "half",
        }
      : { headers: { authorization } };
  const port = process.env.TRACE_API_PORT ?? "4000";
  const upstream = await fetch(`http://127.0.0.1:${port}/api/v1/${path}`, {
    ...options,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  return new Response(upstream?.body ?? null, {
    status: upstream?.status ?? 502,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}
