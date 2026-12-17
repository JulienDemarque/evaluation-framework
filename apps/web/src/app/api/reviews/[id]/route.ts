import { forward } from "../../forward";
async function handle(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id))
    return new Response(null, { status: 400 });
  return forward(request, `reviews/${id}`);
}
export { handle as GET, handle as POST };
