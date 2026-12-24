import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";

test("RESTORE-01 reject damaged backups and recover evaluation evidence on isolated PostgreSQL", () => {
  test.setTimeout(120000);
  const output = execFileSync("npm", ["run", "drill:restore"], {
    encoding: "utf8",
    env: {
      ...process.env,
      PGHOSTADDR: "invalid",
      PGDATABASE: "unused",
      TRACE_DATABASE_URL: "invalid",
    },
  });
  const summary = output
    .split("\n")
    .find((line) => line.startsWith('{"drill":'));
  expect(JSON.parse(summary!)).toEqual({
    drill: "RESTORE-01",
    sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    bytes: expect.any(Number),
    damaged: "rejected",
    restored: "verified",
  });
  expect(
    output.trimEnd().endsWith("Disposable PostgreSQL directory removed"),
  ).toBe(true);
});
