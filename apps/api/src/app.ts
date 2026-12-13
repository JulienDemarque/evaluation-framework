import Fastify, { LogController } from "fastify";

export function buildApp() {
  const app = Fastify({
    logger: true,
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.get("/health", async () => ({ status: "ok", service: "evaluation-api" }));
  return app;
}
