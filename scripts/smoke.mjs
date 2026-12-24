import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { once } from "node:events";
import { createServer } from "node:net";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

const host = "127.0.0.1";
const key = randomBytes(32).toString("hex");
const children = [];
const stop = new globalThis.AbortController();
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => stop.abort(new Error(signal)));

async function start(cwd, args, env, path) {
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  socket.close();
  await once(socket, "close");

  const child = spawn(process.execPath, args, {
    cwd,
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port),
      ...env,
    },
  });
  children.push(child);
  child.on("error", (err) => stop.abort(err));
  child.on("exit", (code) => stop.abort(new Error(`${cwd} exited (${code})`)));
  const url = `http://${host}:${port}`;
  const signal = globalThis.AbortSignal.any([
    stop.signal,
    globalThis.AbortSignal.timeout(30000),
  ]);
  for (;;) {
    signal.throwIfAborted();
    const response = await globalThis
      .fetch(url + path, { signal })
      .catch((e) => {
        if (e.cause?.code !== "ECONNREFUSED") throw e;
      });
    if (response) {
      assert.equal(response.status, 200, cwd);
      return { url, port, response };
    }
    await delay(100, undefined, { signal });
  }
}

async function shutdown(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const timer = globalThis.setTimeout(() => child.kill("SIGKILL"), 5000);
  try {
    await exited;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

try {
  const api = await start(
    "apps/api",
    ["--import", "tsx", "src/server.ts"],
    {
      TRACE_KEYS: JSON.stringify({ smoke: { read: key } }),
      TRACE_DATABASE_URL: "",
      TRACE_DIR: "memory://",
    },
    "/health",
  );
  assert.deepEqual(await api.response.json(), {
    status: "ok",
    service: "evaluation-api",
  });
  const web = await start(
    "apps/web",
    ["../../node_modules/next/dist/bin/next", "start", "-H", host],
    { TRACE_API_PORT: String(api.port) },
    "/",
  );
  assert.match(await web.response.text(), /Trace explorer/);
  const signal = globalThis.AbortSignal.any([
    stop.signal,
    globalThis.AbortSignal.timeout(15000),
  ]);
  const endpoint = web.url + "/api/traces";
  const anonymous = await globalThis.fetch(endpoint, { signal });
  assert.equal(anonymous.status, 401);
  await anonymous.body.cancel();
  const authorized = await globalThis.fetch(endpoint, {
    signal,
    headers: { authorization: "Bearer " + key },
  });
  assert.equal(authorized.status, 200);
  assert.match(authorized.headers.get("cache-control") ?? "", /no-store/);
  assert.deepEqual(await authorized.json(), { traces: [] });
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ["scripts/probe.mjs"],
    {
      timeout: 15000,
      env: {
        PROBE_KEY: key,
        TRACE_API_PORT: String(api.port),
        WEB_PORT: String(web.port),
      },
    },
  );
  assert.equal(stderr, "");
  assert.deepEqual(JSON.parse(stdout), {
    api: "ok",
    guide: "ok",
    storage: "ok",
  });
  globalThis.console.log("Production smoke passed");
} finally {
  await Promise.all(children.map(shutdown));
}
