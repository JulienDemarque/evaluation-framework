import { parseReviewKeys, reviewRoutes } from "./review-routes.js";
import { traceRoutes } from "./routes.js";
import type { ApiStore, ProjectKeys } from "./routes.js";
import Fastify, { LogController } from "fastify";

export function buildApp(config?: {
  store: ApiStore;
  dashboard?: import("./store.js").Store["dashboard"];
  reviewerKeys?: string;
  keys: ProjectKeys;
}) {
  const app = Fastify({
    logger: true,
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.get("/health", async () => ({ status: "ok", service: "evaluation-api" }));
  if (config) {
    if (config.reviewerKeys !== undefined) {
      const identities = parseReviewKeys(config.reviewerKeys, config.keys);
      app.register(async (scoped) =>
        reviewRoutes(scoped, config.store.reviews, identities),
      );
    }
    app.register(async (scoped) =>
      traceRoutes(scoped, config.store, config.keys, config.dashboard),
    );
  }
  return app;
}
