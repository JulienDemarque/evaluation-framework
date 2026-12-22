import { openPostgresStore } from "./postgres.js";
import { projectKeys } from "./routes.js";
import { openStore } from "./store.js";
import { buildApp } from "./app.js";

const raw = process.env.TRACE_KEYS;
async function configuredStore() {
  const url = process.env.TRACE_DATABASE_URL;
  const embedded =
    url === undefined || (url === "" && process.env.TRACE_DIR === "memory://");
  if (!embedded && process.env.TRACE_DIR)
    throw new Error("Choose either TRACE_DATABASE_URL or TRACE_DIR");
  try {
    return embedded
      ? await openStore(process.env.TRACE_DIR || ".trace-data")
      : await openPostgresStore(url);
  } catch {
    throw new Error("Trace database startup failed");
  }
}
async function configuredApp() {
  const reviewerKeys = process.env.REVIEW_KEYS;
  if (raw === undefined) {
    if (reviewerKeys !== undefined)
      throw Error("REVIEW_KEYS requires TRACE_KEYS");
    return buildApp();
  }
  const keys = projectKeys(raw);
  const store = await configuredStore();
  try {
    return buildApp({
      keys,
      store,
      reviewerKeys,
      dashboard:
        process.env.EXPERIMENT_DASHBOARD === "1" ? store.dashboard : undefined,
    });
  } catch (error) {
    await store.close();
    throw error;
  }
}
const app = await configuredApp();
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => void app.close());
const port = Number(process.env.PORT ?? 4000);

try {
  await app.listen({ port, host: "127.0.0.1" });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
