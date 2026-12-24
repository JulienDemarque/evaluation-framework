import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { isDeepStrictEqual } from "node:util";
import { expect, test } from "@playwright/test";

const healthy = { api: "ok", guide: "ok", storage: "ok" };
const unavailable = { ...healthy, storage: "failed" };
const demo = {
  TRACE_API_PORT: "4311",
  WEB_PORT: "3311",
  PROBE_KEY: process.env.COMPARE_TEST_KEY!,
};

async function check(env: typeof demo, status: number, expected: object) {
  const result = await new Promise<{
    code: unknown;
    stdout: string;
    stderr: string;
  }>((resolve) => {
    execFile(
      process.execPath,
      ["scripts/probe.mjs"],
      {
        env,
        encoding: "utf8",
        timeout: 15000,
        killSignal: "SIGKILL",
        maxBuffer: 4096,
      },
      (error, stdout, stderr) =>
        resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });
  // Never echo unexpected output into Playwright failure reports.
  expect(result.code).toBe(status);
  expect(result.stderr.length).toBe(0);
  let safe = false;
  try {
    safe = isDeepStrictEqual(JSON.parse(result.stdout), expected);
  } catch {
    // Keep invalid output private as well.
  }
  expect(safe, "Expected only the aggregate probe status").toBe(true);
}

test("OPS-02 use a reader through the web proxy and reject a collector", async () => {
  test.setTimeout(60000);
  await check(demo, 0, healthy);
  await check(
    { ...demo, PROBE_KEY: process.env.COMPARE_INGEST_KEY! },
    1,
    unavailable,
  );
  await check(demo, 0, healthy);
});

test("OPS-02 reject invalid keys and non-port destinations", async () => {
  test.setTimeout(60000);
  for (const override of [
    { PROBE_KEY: "short" },
    { WEB_PORT: "3311/path" },
    { TRACE_API_PORT: "65536" },
  ]) {
    await check({ ...demo, ...override }, 2, { error: "invalid_config" });
  }
});

test("OPS-02 keep credentials scoped, refuse redirects and recover from storage failure", async () => {
  test.setTimeout(60000);
  const key = randomBytes(32).toString("hex");
  let mode: "down" | "redirect" | "stalled" | "up" = "down";
  let followed = false;
  let wrongCredential = false;
  const service = createServer((req, res) => {
    const storage = req.url === "/api/traces";
    if (req.headers.authorization !== (storage ? "Bearer " + key : undefined))
      wrongCredential = true;
    if (req.url === "/redirected") {
      followed = true;
      res.writeHead(200).end("private redirect target");
    } else if (mode === "redirect") {
      res.writeHead(302, { location: "/redirected" }).end();
    } else if (req.url === "/health") {
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ status: "ok", service: "evaluation-api" }));
    } else if (req.url === "/docs") {
      res
        .writeHead(200, { "content-type": "text/html" })
        .end("<h1>Evaluation Framework guide</h1>");
    } else if (storage) {
      if (mode === "stalled") return; // Probe deadline must beat the subprocess guard.
      const down = mode === "down";
      res
        .writeHead(down ? 500 : 200, {
          "content-type": "application/json",
          "cache-control": "no-store",
        })
        .end(
          JSON.stringify(
            down ? { error: "private storage detail" } : { traces: [] },
          ),
        );
    } else {
      res.writeHead(404).end();
    }
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  try {
    const address = service.address();
    if (!address || typeof address === "string")
      throw Error("Missing fixture port");
    const port = String(address.port);
    const env = { WEB_PORT: port, TRACE_API_PORT: port, PROBE_KEY: key };
    await check(env, 1, unavailable);
    mode = "redirect";
    await check(env, 1, { api: "failed", guide: "failed", storage: "failed" });
    expect(followed).toBe(false);
    mode = "stalled";
    await check(env, 1, unavailable);
    mode = "up";
    await check(env, 0, healthy);
    expect(wrongCredential).toBe(false);
  } finally {
    const closed = once(service, "close");
    service.close();
    service.closeAllConnections();
    await closed;
  }
});
