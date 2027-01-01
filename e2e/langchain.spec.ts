import { expect, test } from "@playwright/test";
import capture from "../examples/fixtures/langchain-trace.json" with { type: "json" };

const api = "http://127.0.0.1:4311";
const key = process.env.LANGCHAIN_TEST_KEY!;
const headers = { Authorization: "Bearer " + key };
const spans = capture.resourceSpans[0].scopeSpans[0].spans;
const traceId = spans[0].traceId;

for (const width of [390, 1280]) {
  test(`[TRACE-02] [UI-01] inspect a captured LangChain tool call at ${width}px`, async ({
    request,
    page,
  }) => {
    const data = structuredClone(capture);
    for (const span of data.resourceSpans[0].scopeSpans[0].spans) {
      for (const key of ["input.value", "output.value", "tool.parameters"]) {
        span.attributes.push({ key, value: { stringValue: "private-marker" } });
      }
    }
    expect(
      (await request.post(api + "/v1/traces", { headers, data })).status(),
    ).toBe(200);
    const url = api + "/api/v1/traces/" + traceId;
    const result = await request.get(url, { headers });
    expect(result.status()).toBe(200);
    expect(await result.text()).not.toMatch(/private-marker|attributes/);
    const stored = (await result.json()).spans;
    expect(stored).toHaveLength(7);
    for (const { attributes, status, ...span } of spans) {
      expect(stored).toContainEqual({
        ...span,
        service: "langchain-local",
        kind: attributes[0].value.stringValue,
        status: status.code,
      });
    }
    expect(
      (
        await request.get(url, {
          headers: { Authorization: "Bearer " + process.env.OTHER_TEST_KEY },
        })
      ).status(),
    ).toBe(404);
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/");
    const credential = page.getByLabel("Project key");
    await expect(credential).toHaveAttribute("type", "password");
    await expect(credential).toHaveAttribute("data-slot", "input");
    await credential.fill(key);
    const load = page.getByRole("button", { name: "Load traces" });
    await page.keyboard.press("Tab");
    await expect(load).toBeFocused();
    await expect(load).toHaveAttribute("data-slot", "button");
    await expect(load).toHaveCSS("height", "36px");
    await expect(load).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Enter");
    const idFilter = page.getByLabel("Filter by trace ID");
    await expect(idFilter).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(idFilter).toBeFocused();
    await idFilter.fill(traceId);
    const count = page.locator('[data-slot="badge"]');
    await expect(count).toHaveText("1");
    await expect(count).toHaveCSS("display", "inline-flex");
    const trace = page.getByRole("button", { name: new RegExp(traceId) });
    await page.keyboard.press("Tab");
    await expect(trace).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(trace).toHaveAttribute("aria-pressed", "true");
    const panel = page.getByRole("region", { name: "Trace waterfall" });
    const rows = panel.locator("details");
    await expect(rows).toHaveCount(7);
    expect(
      await rows.evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute("data-depth")),
      ),
    ).toEqual(["0", "1", "2", "1", "2", "1", "2"]);
    await expect(rows.first().locator("summary")).toContainText(
      "returns_agent",
    );
    const filter = panel.getByLabel("Filter operations");
    await filter.fill("llm");
    await expect(rows).toHaveCount(2);
    await filter.fill("lookup_policy");
    await expect(rows).toHaveCount(1);
    await expect(rows.locator("summary")).toContainText("TOOL");
    const tool = spans.find((s) => s.name === "lookup_policy")!;
    const root = spans.find((s) => !s.parentSpanId)!;
    const length = (s: typeof tool) =>
      BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano);
    const bar = await rows
      .getByTestId("span-bar")
      .evaluate((el) => [
        parseFloat(el.style.left),
        parseFloat(el.style.width),
      ]);
    expect(bar[0]).toBeCloseTo(
      (100 *
        Number(
          BigInt(tool.startTimeUnixNano) - BigInt(root.startTimeUnixNano),
        )) /
        Number(length(root)),
      2,
    );
    expect(bar[1]).toBeCloseTo(
      (100 * Number(length(tool))) / Number(length(root)),
      2,
    );
    await page.keyboard.press("Tab");
    await expect(rows.locator("summary")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      rows.getByText("Duration " + length(tool) + " ns"),
    ).toBeVisible();
    await expect(rows.getByText(tool.spanId)).toBeVisible();
    await expect(rows.getByText(tool.parentSpanId!)).toBeVisible();
    await filter.fill("unknown-operation");
    await expect(panel.getByText("No matching operations.")).toBeVisible();
    await filter.clear();
    await expect(rows).toHaveCount(7);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await credential.fill("invalid");
    await expect(trace).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await load.click();
    await expect(page.getByText("Check your project key.")).toBeVisible();
    await expect(panel).toHaveCount(0);
  });
}
test("[TRACE-02] identify incomplete links and failures", async ({
  request,
  page,
}) => {
  const id = "ce".repeat(16);
  const broken = ["b", "a", "d"].map((parent, i) => ({
    traceId: id,
    spanId: "abc"[i].repeat(16),
    parentSpanId: parent.repeat(16),
    name: "step-" + i,
    startTimeUnixNano: "1",
    endTimeUnixNano: "2",
    status: { code: 2 },
  }));
  expect(
    (
      await request.post(api + "/v1/traces", {
        headers,
        data: { resourceSpans: [{ scopeSpans: [{ spans: broken }] }] },
      })
    ).status(),
  ).toBe(200);
  await page.goto("/");
  await page.getByLabel("Project key").fill(key);
  await page.getByRole("button", { name: "Load traces" }).click();
  await page.getByRole("button", { name: new RegExp(id) }).click();
  for (const span of broken)
    await expect(
      page.locator(`details[data-span-id="${span.spanId}"] summary`),
    ).toContainText("Error");
  await expect(page.getByText("Missing parent")).toBeVisible();
  await expect(page.getByText("Cycle")).toBeVisible();
});
