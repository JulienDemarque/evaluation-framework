import { traceRoutes } from "./routes.js";
import type { ApiStore } from "./routes.js";
import Fastify, { LogController } from "fastify";

export function buildApp(config?: {
  store: ApiStore;
  keys: Map<string, string>;
}) {
  const app = Fastify({
    logger: true,
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.get("/health", async () => ({ status: "ok", service: "evaluation-api" }));
  if (config)
    app.register(async (scoped) =>
      traceRoutes(scoped, config.store, config.keys),
    );
  return app;
}
