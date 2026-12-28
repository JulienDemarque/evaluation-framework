import { parseReviewKeys, reviewRoutes } from "./review-routes.js";
import {
  configureDispatch,
  type Dispatch,
  type Authorize,
} from "./dispatch.js";
import { traceRoutes } from "./routes.js";
import type { ApiStore, ProjectKeys } from "./routes.js";
import Fastify, { LogController } from "fastify";

export function buildApp(config?: {
  store: ApiStore;
  dashboard?: import("./store.js").Store["dashboard"];
  reviewerKeys?: string;
  dispatch?: Dispatch;
  keys: ProjectKeys;
}) {
  const app = Fastify({
    logger: true,
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.get("/health", async () => ({ status: "ok", service: "evaluation-api" }));
  if (config) {
    let authorize: Authorize | undefined;
    if (config.reviewerKeys !== undefined) {
      const identities = parseReviewKeys(config.reviewerKeys, config.keys);
      if (config.dispatch)
        authorize = configureDispatch(config.dispatch, config.keys, identities);
      app.register(async (scoped) =>
        reviewRoutes(scoped, config.store.reviews, identities),
      );
    }
    app.register(async (scoped) =>
      traceRoutes(
        scoped,
        config.store,
        config.keys,
        config.dashboard,
        authorize,
      ),
    );
  }
  return app;
}
