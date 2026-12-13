export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (id !== null && !/^[a-f0-9]{32}$/i.test(id))
    return new Response(null, { status: 400 });
  const port = process.env.TRACE_API_PORT ?? "4000";
  const upstream = await fetch(
    `http://127.0.0.1:${port}/api/v1/traces` + (id ? "/" + id : ""),
    {
      headers: { authorization: request.headers.get("authorization") ?? "" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    },
  ).catch(() => null);
  return new Response(upstream?.body ?? null, {
    status: upstream?.status ?? 502,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}
