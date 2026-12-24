import process from "node:process";
import { get } from "node:http";

const key = process.env.PROBE_KEY ?? "";
const api = process.env.TRACE_API_PORT ?? "4000";
const web = process.env.WEB_PORT ?? "3000";
const port = (value) =>
  /^[1-9][0-9]{0,4}$/.test(value) && Number(value) <= 65535;

// Direct loopback requests only. No redirects, cookies, proxy settings or body logs.
function check(port, path, validate, authenticated = false) {
  return new Promise((resolve) => {
    const fail = () => resolve("failed");
    const request = get(
      {
        host: "127.0.0.1",
        port,
        path,
        agent: false,
        signal: globalThis.AbortSignal.timeout(10000),
        headers: authenticated ? { authorization: "Bearer " + key } : {},
      },
      (response) => {
        response.on("error", fail);
        if (response.statusCode !== 200) {
          response.destroy();
          return fail();
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
          if (body.length > 2 * 1024 * 1024) {
            response.destroy();
            fail();
          }
        });
        response.on("end", () => {
          try {
            resolve(
              response.complete && validate(body, response.headers)
                ? "ok"
                : "failed",
            );
          } catch {
            fail();
          }
        });
      },
    );
    request.on("error", fail);
  });
}
function report(status, code) {
  process.stdout.write(JSON.stringify(status) + "\n");
  process.exitCode = code;
}
if (!port(api) || !port(web) || !/^[A-Za-z0-9_-]{32,128}$/.test(key)) {
  report({ error: "invalid_config" }, 2);
} else {
  const [live, guide, storage] = await Promise.all([
    check(api, "/health", (body) => {
      const health = JSON.parse(body);
      return health.status === "ok" && health.service === "evaluation-api";
    }),
    check(
      web,
      "/docs",
      (body, headers) =>
        headers["content-type"]?.startsWith("text/html") &&
        body.includes("Evaluation Framework guide"),
    ),
    check(
      web,
      "/api/traces",
      (body, headers) =>
        headers["cache-control"] === "no-store" &&
        Array.isArray(JSON.parse(body).traces),
      true,
    ),
  ]);
  const result = { api: live, guide, storage };
  report(
    result,
    Object.values(result).every((value) => value === "ok") ? 0 : 1,
  );
}
