import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Store } from "./store.js";
import { z } from "zod";

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function projectKeys(raw: string) {
  let entries;
  try {
    entries = z
      .record(
        z.string().regex(/^[a-z0-9_-]{1,64}$/),
        z.string().regex(/^[A-Za-z0-9_-]{32,128}$/),
      )
      .parse(JSON.parse(raw));
  } catch {
    throw Error("Invalid TRACE_KEYS");
  }
  const keys = new Map(
    Object.entries(entries).map(([project, key]) => [digest(key), project]),
  );
  if (!keys.size || keys.size !== Object.keys(entries).length)
    throw Error("Missing or duplicate project key");
  return keys;
}

export function traceRoutes(
  app: FastifyInstance,
  store: Store,
  keys: Map<string, string>,
) {
  const projects = new WeakMap<object, string>();
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const token = /^Bearer ([A-Za-z0-9_-]{32,128})$/i.exec(
      req.headers.authorization ?? "",
    )?.[1];
    const project = token && keys.get(digest(token));
    if (!project)
      return reply.code(401).send({ error: { code: "unauthorized" } });
    projects.set(req, project);
  });
  app.setErrorHandler((_error, _request, reply) =>
    reply.code(500).send({ error: { code: "internal" } }),
  );
  app.get("/api/v1/traces", async (req) => ({
    traces: await store.list(projects.get(req)!),
  }));
  app.get<{ Params: { id: string } }>(
    "/api/v1/traces/:id",
    async (req, reply) => {
      const id = req.params.id.toLowerCase();
      const spans = /^[a-f0-9]{32}$/.test(id)
        ? await store.read(projects.get(req)!, id)
        : [];
      if (!spans.length)
        return reply.code(404).send({ error: { code: "not_found" } });
      return { spans: spans.slice(0, 1000), truncated: spans.length > 1000 };
    },
  );
  app.addHook("onClose", async () => store.close());
}
