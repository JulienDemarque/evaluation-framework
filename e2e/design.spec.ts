import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 320, height: 640 } });

test("[TRACE-01] inspect a span by keyboard at mobile width", async ({
  page,
  request,
}) => {
  const key = process.env.DESIGN_TEST_KEY;
  if (!key) throw new Error("Missing isolated design project key");
  const traceId = "dcba".repeat(8);
  const operation = "retrieval." + "x".repeat(72);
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
                  spanId: "d".repeat(16),
                  name: operation,
                  startTimeUnixNano: "1700000000000000000",
                  endTimeUnixNano: "1700000000000000042",
                  status: { code: 2 },
                },
              ],
            },
          ],
        },
      ],
    },
  });
  expect(result.status()).toBe(200);
  await page.goto("/");
  const credential = page.getByLabel("Project key");
  await expect(credential).toHaveAttribute("type", "password");
  await credential.focus();
  await page.keyboard.insertText(key);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Load traces" })).toBeFocused();
  await page.keyboard.press("Enter");
  const filter = page.getByRole("textbox", { name: "Filter by trace ID" });
  await expect(filter).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(filter).toBeFocused();
  await page.keyboard.insertText("ffff");
  await expect(page.getByText("No matching traces.")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText("DCBA");
  const trace = page.getByRole("button", { name: new RegExp(traceId) });
  await expect(trace).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(trace).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trace).toHaveAttribute("aria-pressed", "true");
  const operationSummary = page
    .locator("summary")
    .filter({ hasText: operation });
  await expect(operationSummary).toContainText("Error");
  await page.keyboard.press("Tab");
  await expect(operationSummary).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByText("Duration 42 ns")).toBeVisible();
  const layout = await page.locator("main").evaluate((main) => {
    const [list, detail] = main.querySelectorAll("section");
    return {
      stacked:
        detail.getBoundingClientRect().top >=
        list.getBoundingClientRect().bottom,
      fits:
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    };
  });
  expect(layout).toEqual({ stacked: true, fits: true });
  await page.keyboard.press("Enter");
  await expect(page.getByText("Duration 42 ns")).toBeHidden();
});
