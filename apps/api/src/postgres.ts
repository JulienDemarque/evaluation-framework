import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { createStore, type Store } from "./store.js";

export async function openPostgresStore(
  url: string,
  now = Date.now,
): Promise<Store> {
  if (!/^postgres(ql)?:\/\//.test(url))
    throw new Error("Expected a PostgreSQL URL");
  if (new URL(url).searchParams.has("options"))
    throw new Error("Custom PostgreSQL options are unsupported");
  const pool = new Pool({
    connectionString: url,
    options: "-c search_path=eval_traces",
    max: 5,
    connectionTimeoutMillis: 5000,
  });
  pool.on("error", () =>
    console.error("Idle trace database connection failed"),
  );
  return createStore(drizzle(pool), () => pool.end(), now, true);
}
