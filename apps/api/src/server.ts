import { projectKeys } from "./routes.js";
import { openStore } from "./store.js";
import { buildApp } from "./app.js";

const raw = process.env.TRACE_KEYS;
const app = buildApp(
  raw === undefined
    ? undefined
    : {
        keys: projectKeys(raw),
        store: await openStore(process.env.TRACE_DIR || ".trace-data"),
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
