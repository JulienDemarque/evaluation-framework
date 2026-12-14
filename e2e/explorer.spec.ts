import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
test("[AUTH-01] [OTLP-02] inspect an authenticated synthetic export", async ({
  page,
  request,
}) => {
  const key = process.env.PILOT_TEST_KEY!;
  await page.goto("/");
  const input = page.getByLabel("Project key");
  const load = page.getByRole("button", { name: "Load traces" });
  await input.fill("invalid");
  await load.click();
  await expect(page.getByText("Check your project key.")).toBeVisible();
  await input.fill(key);
  await load.click();
  await expect(page.getByText(/No traces yet/)).toBeVisible();
  const traceId = "a".repeat(32);
  const result = await request.post("http://127.0.0.1:4311/v1/traces", {
    headers: { Authorization: "Bearer " + key },
    data: {
      resourceSpans: [
        {
          scopeSpans: [
            {
              spans: [
                {
                  traceId,
                  spanId: "b".repeat(16),
                  name: "retrieval",
                  startTimeUnixNano: "1",
                  endTimeUnixNano: "20",
                },
              ],
            },
          ],
        },
      ],
    },
  });
  expect(result.status()).toBe(200);
  await load.click();
  const filter = page.getByLabel("Filter by trace ID");
  await filter.fill("ffff");
  await expect(page.getByText("No matching traces.")).toBeVisible();
  await filter.fill("AA");
  await page.getByRole("button", { name: new RegExp(traceId) }).click();
  await page.getByText(/retrieval/).click();
  await expect(page.getByText("Duration 19 ns")).toBeVisible();
  await input.clear();
  await expect(
    page.getByRole("button", { name: new RegExp(traceId) }),
  ).toHaveCount(0);
  await expect(page.getByText(/retrieval/)).toHaveCount(0);
  await expect(filter).toHaveCount(0);
  const sdkId = execFileSync(process.execPath, ["examples/trace.mjs"], {
    encoding: "utf8",
    env: { ...process.env, TRACE_KEY: key, TRACE_API_PORT: "4311" },
  }).trim();
  await input.fill(key);
  await load.click();
  await page.getByRole("button", { name: new RegExp(sdkId) }).click();
  await expect(page.getByText(/synthetic.lookup/)).toBeVisible();
});
