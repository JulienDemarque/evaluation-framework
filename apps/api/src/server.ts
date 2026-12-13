import { openPostgresStore } from "./postgres.js";
import { projectKeys } from "./routes.js";
import { openStore } from "./store.js";
import { buildApp } from "./app.js";

const raw = process.env.TRACE_KEYS;
async function configuredStore() {
  const url = process.env.TRACE_DATABASE_URL;
  if (
    url === undefined ||
    (url === "" && process.env.TRACE_DIR === "memory://")
  )
    return openStore(process.env.TRACE_DIR || ".trace-data");
  if (process.env.TRACE_DIR)
    throw new Error("Choose either TRACE_DATABASE_URL or TRACE_DIR");
  try {
    return await openPostgresStore(url);
  } catch {
    throw new Error("Trace database startup failed");
  }
}
const app = buildApp(
  raw === undefined
    ? undefined
    : {
        keys: projectKeys(raw),
        store: await configuredStore(),
      },
);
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
