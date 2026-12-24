import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import process from "node:process";
import { performance } from "node:perf_hooks";
import { buildApp } from "../apps/api/src/app.js";
import { projectKeys } from "../apps/api/src/routes.js";
import { openPostgresStore } from "../apps/api/src/postgres.js";
import { socket, url } from "./drill-postgres.js";
import { workload } from "./load-fixture.js";

// No URL or path arguments. The shell owns the private cluster and cleanup.
const ctl = (...args: string[]) =>
  execFileSync("pg_ctl", ["-D", socket + "/data", "-w", "-t", "20", ...args], {
    timeout: 25000,
  });
const secret = () => randomBytes(32).toString("hex");
const credentials = Array.from({ length: 4 }, (_, i) => ({
  project: "load" + i,
  read: secret(),
  ingest: secret(),
}));
const keys = projectKeys(
  JSON.stringify(
    Object.fromEntries(
      credentials.map(({ project, read, ingest }) => [
        project,
        { read, ingest },
      ]),
    ),
  ),
);
const store = await openPostgresStore(url("postgres"));
const app = buildApp({ keys, store, dashboard: store.dashboard });
try {
  const origin = await app.listen({ host: "127.0.0.1", port: 0 });
  const stats = await workload(store, origin, credentials);
  const id = "e".repeat(32);
  const detail = "/api/v1/traces/" + id;
  const payload = (name: string) => ({
    resourceSpans: [
      {
        scopeSpans: [
          {
            spans: [
              {
                name,
                traceId: id,
                spanId: "1".repeat(16),
                startTimeUnixNano: "1",
                endTimeUnixNano: "2",
              },
            ],
          },
        ],
      },
    ],
  });
  const call = async (
    path: string,
    status: number,
    key?: string,
    body?: object,
  ) => {
    const response = await fetch(origin + path, {
      signal: AbortSignal.timeout(10000),
      redirect: "error",
      method: body ? "POST" : "GET",
      headers: key
        ? { authorization: "Bearer " + key, "content-type": "application/json" }
        : {},
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status);
    return response.json();
  };
  const [first, second] = credentials;
  await call("/v1/traces", 200, first.ingest, payload("before"));
  const prior = await call(detail, 200, first.read);
  assert.equal(prior.spans[0].name, "before");
  ctl("-m", "fast", "stop");
  assert.deepEqual(await call("/health", 200), {
    status: "ok",
    service: "evaluation-api",
  });
  assert.deepEqual(await call(detail, 500, first.read), {
    error: { code: "internal" },
  });
  assert.deepEqual(
    await call("/v1/traces", 500, second.ingest, payload("retry")),
    { code: 13, message: "Storage failure" },
  );
  const start = performance.now();
  ctl(
    "-l",
    socket + "/postgres.log",
    "-o",
    "-c listen_addresses='' -k " + socket + " -p 5432",
    "start",
  );
  assert.deepEqual(await call(detail, 200, first.read), prior);
  const recoveryMs = Math.ceil(performance.now() - start);
  await call(detail, 404, second.read);
  for (let i = 0; i < 2; i++)
    await call("/v1/traces", 200, second.ingest, payload("retry"));
  const recovered = await call(detail, 200, second.read);
  assert.equal(recovered.spans.length, 1);
  assert.equal(recovered.spans[0].name, "retry");
  assert.deepEqual(await call(detail, 200, first.read), prior);
  for (const { project, read } of credentials) {
    const summary = await call("/api/v1/experiments", 200, read, {});
    assert.equal(summary.experiments.length, 1);
    assert.equal(summary.experiments[0].name, project);
    const traces = await call("/api/v1/traces", 200, read);
    assert.equal(
      traces.traces.length,
      48 + Number(read === first.read || read === second.read),
    );
    assert(
      traces.traces.every((t: { spanCount: number }) => t.spanCount === 1),
    );
    for (let i = 1; i <= 48; i++) {
      const traceId = i.toString(16).padStart(32, "0");
      const previous = await call("/api/v1/traces/" + traceId, 200, read);
      assert.equal(previous.spans.length, 1);
      assert.equal(previous.spans[0].name, project + ".lookup");
    }
  }
  process.stdout.write(
    JSON.stringify({
      drill: "LOAD-01",
      ...stats,
      recoveryMs,
      recovered: true,
    }) + "\n",
  );
} finally {
  await app.close();
}
