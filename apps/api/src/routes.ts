import { pairRuns, type Run } from "./domain/experiment.js";
import { decode } from "./otlp.js";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Store } from "./store.js";
import { repetitions, type Authorize } from "./dispatch.js";
import { z } from "zod";

export type ApiStore = Omit<
  Store,
  | "history"
  | "jobs"
  | "reviews"
  | "experiments"
  | "dashboard"
  | "checkpoint"
  | "alignment"
  | "escalate"
  | "curate"
> & {
  reviews: Pick<Store["reviews"], "list" | "read" | "submit">;
  history: Pick<Store["history"], "listRuns" | "loadRun">;
};
const id = z
  .string()
  .min(1)
  .refine((value) => value === value.trim() && !value.includes("\0"));
const comparison = z.strictObject({ baseline: id, candidate: id });

function outcome(result: Run["results"][number]) {
  return {
    status: result.status,
    score: result.score,
    ...(result.status === "completed" && { output: result.output }),
    ...(result.judgment && { judgment: { status: result.judgment.status } }),
  };
}
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
type Operation = "read" | "ingest";
type Grant = { project: string; role: Operation | "combined" };
export type ProjectKeys = ReadonlyMap<string, Grant>;

declare module "fastify" {
  interface FastifyContextConfig {
    projectOperation?: Operation;
  }
}

const secret = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/);
const projectsConfig = z.record(
  z.string().regex(/^[a-z0-9_-]{1,64}$/),
  z.union([
    secret,
    z
      .strictObject({
        read: secret.optional(),
        ingest: secret.optional(),
      })
      .refine((value) => Object.keys(value).length > 0),
  ]),
);

export function projectKeys(raw: string): ProjectKeys {
  const keys = new Map<string, Grant>();
  function add(project: string, role: Grant["role"], key: string) {
    const hash = digest(key);
    if (keys.has(hash)) throw Error();
    keys.set(hash, { project, role });
  }
  try {
    const entries = projectsConfig.parse(JSON.parse(raw));
    for (const [project, entry] of Object.entries(entries)) {
      if (typeof entry === "string") add(project, "combined", entry);
      else {
        if (entry.read) add(project, "read", entry.read);
        if (entry.ingest) add(project, "ingest", entry.ingest);
      }
    }
    if (!keys.size) throw Error();
  } catch {
    throw Error("Invalid TRACE_KEYS");
  }
  return keys;
}

export function traceRoutes(
  app: FastifyInstance,
  store: ApiStore,
  keys: ProjectKeys,
  dashboard?: Store["dashboard"],
  authorize?: Authorize,
) {
  const projects = new WeakMap<object, string>();
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const token = /^Bearer ([A-Za-z0-9_-]{32,128})$/i.exec(
      req.headers.authorization ?? "",
    )?.[1];
    const grant = token && keys.get(digest(token));
    const operation = req.routeOptions.config.projectOperation;
    if (
      !grant ||
      !operation ||
      (grant.role !== "combined" && grant.role !== operation)
    ) {
      if (operation === "ingest")
        return reply.code(401).send({ code: 16, message: "Unauthorized" });
      return reply.code(401).send({ error: { code: "unauthorized" } });
    }
    projects.set(req, grant.project);
  });
  app.setErrorHandler((_error, _request, reply) =>
    reply.code(500).send({ error: { code: "internal" } }),
  );
  app.post(
    "/v1/traces",
    {
      config: { projectOperation: "ingest" },
      bodyLimit: 1048576,
      errorHandler(error, _req, reply) {
        const status =
          error instanceof Error && "statusCode" in error
            ? error.statusCode
            : 500;
        if (status === 413)
          return reply.code(413).send({ code: 8, message: "Batch too large" });
        if (status === 400 || status === 415)
          return reply
            .code(status)
            .send({ code: 3, message: "Invalid JSON export" });
        return reply.code(500).send({ code: 13, message: "Storage failure" });
      },
    },
    async (req, reply) => {
      if (
        req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
          "application/json" ||
        (req.headers["content-encoding"] ?? "identity") !== "identity"
      )
        return reply
          .code(415)
          .send({ code: 3, message: "Expected uncompressed JSON" });
      const spans = decode(req.body);
      if (spans === 400)
        return reply.code(400).send({ code: 3, message: "Invalid span batch" });
      if (spans === 413)
        return reply.code(413).send({ code: 8, message: "Batch too large" });
      await store.save(projects.get(req)!, spans);
      return {};
    },
  );
  const read = { config: { projectOperation: "read" as const } };
  app.get("/api/v1/traces", read, async (req) => ({
    traces: await store.list(projects.get(req)!),
  }));
  app.get<{ Params: { id: string } }>(
    "/api/v1/traces/:id",
    read,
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
  app.get("/api/v1/runs", read, async (req) => ({
    runs: await store.history.listRuns(projects.get(req)!),
  }));
  const readJsonOptions: import("fastify").RouteShorthandOptions = {
    ...read,
    errorHandler(error, _req, reply) {
      const status = error.statusCode;
      if (status === 400 || status === 413 || status === 415)
        return reply.code(status).send({ error: { code: "invalid_request" } });
      return reply.code(500).send({ error: { code: "internal" } });
    },
  };
  if (dashboard) {
    const selection = comparison.extend({ exampleId: id });
    const query = z.union([
      selection,
      selection.extend(repetitions),
      z.strictObject({}),
      z.strictObject({ after: id }),
      z.strictObject({ id }),
      comparison.extend({ includeExamples: z.literal(true).optional() }),
    ]);
    app.post(
      "/api/v1/experiments",
      { ...readJsonOptions, bodyLimit: 4096 },
      async (req, reply) => {
        const parsed = query.safeParse(req.body);
        if (!parsed.success)
          return reply.code(400).send({ error: { code: "invalid_request" } });
        const project = projects.get(req)!;
        let input: Parameters<typeof dashboard>[1] = parsed.data;
        if ("dispatchKey" in parsed.data) {
          const {
            dispatchKey,
            baseline,
            candidate,
            exampleId,
            baselineRepetition,
            candidateRepetition,
          } = parsed.data;
          const send = authorize?.(project, dispatchKey);
          if (!send)
            return reply.code(403).send({ error: { code: "dispatch_denied" } });
          input = {
            baseline,
            candidate,
            exampleId,
            baselineRepetition,
            candidateRepetition,
            send,
          };
        }
        const result = await dashboard(project, input);
        if (typeof result === "number")
          return reply.code(result).send({ error: { code: "unavailable" } });
        return result;
      },
    );
  }
  app.post("/api/v1/compare", readJsonOptions, async (req, reply) => {
    const parsed = comparison.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ error: { code: "invalid_request" } });
    const project = projects.get(req)!;
    const [baseline, candidate] = await Promise.all([
      store.history.loadRun(project, parsed.data.baseline),
      store.history.loadRun(project, parsed.data.candidate),
    ]);
    if (!baseline || !candidate)
      return reply.code(404).send({ error: { code: "not_found" } });
    let paired;
    try {
      paired = pairRuns(baseline, candidate);
    } catch {
      return reply.code(409).send({ error: { code: "incompatible_runs" } });
    }
    const byId = new Map(
      candidate.results.map((result) => [result.item.id, result]),
    );
    return {
      pairs: paired.map(({ itemId }, i) => ({
        item: baseline.results[i].item,
        baseline: outcome(baseline.results[i]),
        candidate: outcome(byId.get(itemId)!),
      })),
    };
  });
  app.addHook("onClose", async () => store.close());
}
