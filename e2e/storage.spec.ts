import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
test("[STORE-01] [JOB-02] [ANNOTATE-01] [ESCALATE-01] [GOLD-01] [BRIDGE-01] exercise concurrent stores on disposable PostgreSQL", () => {
  test.setTimeout(120000);
  const output = execFileSync("bash", ["scripts/test-postgres.sh"], {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
  });
  expect(output).toMatch(/Tests\s+6 passed \(6\)/);
});
