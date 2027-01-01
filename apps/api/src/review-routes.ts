import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { digest, type ApiStore, type ProjectKeys } from "./routes.js";
import { ReviewError, type Identity } from "./review-types.js";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const actorName = id.refine(
  (value) => value !== "prototype" && !Object.hasOwn(Object.prototype, value),
);
const credentials = z
  .array(
    z.strictObject({
      project: z.string().regex(/^[a-z0-9_-]{1,64}$/),
      actor: actorName,
      key: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/),
    }),
  )
  .min(1);

export function parseReviewKeys(raw: string, keys: ProjectKeys) {
  const result = new Map<string, Identity>();
  try {
    for (const { project, actor, key } of credentials.parse(JSON.parse(raw))) {
      const hash = digest(key);
      if (keys.has(hash) || result.has(hash)) throw Error();
      result.set(hash, { project, actor });
    }
  } catch {
    throw Error("Invalid REVIEW_KEYS");
  }
  return result;
}

const version = z.string().regex(/^[a-f0-9]{64}$/);
const common = {
  versions: z.strictObject({
    task: version,
    layout: version,
    annotation: version,
  }),
  annotation: z.record(id, z.union([z.string(), z.boolean(), z.int()])),
};
const submission = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("review"),
    expectedRevision: z.int().nonnegative(),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("resolution"),
    expectedRevisions: z.record(actorName, z.int().positive()),
    rationale: z.string().trim().min(1).max(2000),
  }),
]);

export function reviewRoutes(
  app: FastifyInstance,
  store: ApiStore["reviews"],
  identities: Map<string, Identity>,
) {
  const actors = new WeakMap<object, Identity>();
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const token = /^Bearer ([A-Za-z0-9_-]{32,128})$/i.exec(
      req.headers.authorization ?? "",
    )?.[1];
    const actor = token && identities.get(digest(token));
    if (!actor)
      return reply.code(401).send({ error: { code: "unauthorized" } });
    actors.set(req, actor);
  });
  app.setErrorHandler((error, _req, reply) => {
    const code =
      error instanceof ReviewError
        ? error.status
        : error instanceof Error && "statusCode" in error
          ? error.statusCode
          : 500;
    const status =
      typeof code === "number" && [400, 404, 409, 413, 415, 422].includes(code)
        ? code
        : 500;
    return reply.code(status).send({ error: { code: "review_unavailable" } });
  });
  app.get("/api/v1/reviews", async (req) => ({
    tasks: await store.list(actors.get(req)!),
  }));
  const path = "/api/v1/reviews/:id";
  type Route = { Params: { id: string } };
  app.get<Route>(path, async (req) => {
    if (!id.safeParse(req.params.id).success) throw new ReviewError(400);
    return store.read(actors.get(req)!, req.params.id);
  });
  app.post<Route>(path, { bodyLimit: 1048576 }, async (req) => {
    const body = submission.safeParse(req.body);
    if (!body.success || !id.safeParse(req.params.id).success)
      throw new ReviewError(400);
    return store.submit(actors.get(req)!, req.params.id, body.data);
  });
}
