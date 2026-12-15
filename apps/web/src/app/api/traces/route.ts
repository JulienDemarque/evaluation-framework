import { forward } from "../forward";
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (id !== null && !/^[a-f0-9]{32}$/i.test(id))
    return new Response(null, { status: 400 });
  return forward(request, id ? `traces/${id}` : "traces");
}
