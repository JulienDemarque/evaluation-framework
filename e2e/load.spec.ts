import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

test("LOAD-01 concurrent isolated traffic recovers after a disposable database outage", () => {
  test.setTimeout(120000);
  const output = execFileSync("npm", ["run", "drill:load"], {
    encoding: "utf8",
    timeout: 100000,
    env: {
      ...process.env,
      PGHOSTADDR: "invalid",
      TRACE_DATABASE_URL: "invalid",
    },
  });
  expect(
    output.trimEnd().endsWith("Disposable PostgreSQL directory removed"),
  ).toBe(true);
  const line = output
    .split("\n")
    .find((row) => row.startsWith('{"drill":"LOAD-01"'));
  const result = JSON.parse(line!);
  expect(result).toEqual({
    drill: "LOAD-01",
    projects: 4,
    workers: 16,
    requests: 768,
    recovered: true,
    durationMs: expect.any(Number),
    requestsPerSecond: expect.any(Number),
    p50Ms: expect.any(Number),
    p95Ms: expect.any(Number),
    p99Ms: expect.any(Number),
    recoveryMs: expect.any(Number),
  });
  expect(result.durationMs).toBeGreaterThan(0);
  expect(result.requestsPerSecond).toBeGreaterThan(0);
  expect(result.p50Ms).toBeGreaterThanOrEqual(0);
  expect(result.p95Ms).toBeGreaterThanOrEqual(result.p50Ms);
  expect(result.p99Ms).toBeGreaterThanOrEqual(result.p95Ms);
  expect(result.recoveryMs).toBeGreaterThan(0);
  if (process.env.STORY_GATE === "1")
    writeFileSync("load-report.json", JSON.stringify(result, null, 2) + "\n");
});
