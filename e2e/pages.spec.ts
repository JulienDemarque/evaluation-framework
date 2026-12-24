import { expect, test } from "@playwright/test";

const api = "/api/experiments";
const key = process.env.PAGES_TEST_KEY!;
const other = process.env.OTHER_TEST_KEY!;
const auth = (secret: string) => ({ authorization: "Bearer " + secret });
const pair = { baseline: "trial-001", candidate: "trial-026" };

test("DASH-02 traverse 101 scoped summaries without exposing executions or accepting mixed queries", async ({
  request,
}) => {
  const query = (data: object, secret = key) =>
    request.post(api, { headers: auth(secret), data });
  const ids: string[] = [];
  let after: string | undefined;
  for (const count of [25, 25, 25, 25, 1]) {
    const response = await query(after ? { after } : {});
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");
    const body = await response.json();
    expect(body.experiments).toHaveLength(count);
    expect(JSON.stringify(body)).not.toMatch(
      /private-page-fixture|parameters|executions|traceId|output|reference/,
    );
    for (const row of body.experiments) {
      if (row.id === "trial-050")
        expect(row.name).toBe("🌐".repeat(256) + "… [truncated]");
      ids.push(row.id);
    }
    expect(body.next).toBe(count === 25 ? ids.at(-1) : undefined);
    after = body.next;
  }
  expect(ids).toEqual(
    Array.from(
      { length: 101 },
      (_, i) => "trial-" + String(i + 1).padStart(3, "0"),
    ),
  );
  const cursor = { after: ids[24] };
  const isolated = await query(cursor, other);
  expect(isolated.status()).toBe(200);
  expect(await isolated.json()).toEqual({ experiments: [] });
  expect((await query(pair, other)).status()).toBe(404);
  expect((await query(cursor, process.env.ALICE_REVIEW_KEY!)).status()).toBe(
    401,
  );
  for (const invalid of [
    { after: 0 },
    { after: null },
    { after: " " },
    { ...cursor, id: pair.baseline },
    { ...cursor, ...pair },
    { ...cursor, project: "pages" },
  ])
    expect((await query(invalid)).status()).toBe(400);
});

for (const width of [390, 1280]) {
  test(
    "DASH-02 compare duplicate names across pages and recover by keyboard at " +
      width +
      "px",
    async ({ page, request }) => {
      test.setTimeout(60000);
      await page.setViewportSize({ width, height: 850 });
      await page.goto("/experiments");
      const field = page.getByLabel("Project key");
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      const nav = page.getByRole("navigation", { name: "Experiment pages" });
      const next = button("Next page"),
        previous = button("Previous page");
      const selected = (id: string) =>
        page.getByRole("checkbox", {
          name: "Select Policy · " + id,
          exact: true,
        });
      const baseline = selected(pair.baseline),
        candidate = selected(pair.candidate);
      const table = page.getByRole("table", { name: "Evaluator comparison" });
      const load = () => button("Load experiments").press("Enter");
      await field.fill(key);
      await load();
      await expect(nav).toContainText("Page 1");
      await expect(previous).toBeDisabled();
      await baseline.press("Space");
      await page.route("**" + api, (route) => route.fulfill({ status: 503 }), {
        times: 1,
      });
      await next.press("Enter");
      await expect(
        page.getByText("Request failed. Try again.", { exact: true }),
      ).toBeVisible();
      await expect(nav).toContainText("Page 1");
      await expect(baseline).toBeChecked();
      await next.press("Enter");
      await expect(nav).toContainText("Page 2");
      const headings = page
        .getByRole("table", { name: "Archived experiments" })
        .getByRole("columnheader");
      expect(
        await headings.evaluateAll((cells) =>
          cells.map((cell) => {
            const range = document.createRange();
            range.selectNodeContents(cell);
            return (
              range.getClientRects().length === 1 &&
              cell.scrollWidth <= cell.clientWidth + 1
            );
          }),
        ),
      ).toEqual([true, true, true, true, true, true]);
      await candidate.press("Space");
      await previous.press("Enter");
      await expect(baseline).toBeChecked();
      await next.press("Enter");
      await expect(candidate).toBeChecked();

      const direct = await request.post(api, {
        headers: auth(key),
        data: pair,
      });
      expect(direct.status()).toBe(200);
      const { evaluations } = await direct.json();
      expect(evaluations).toHaveLength(2);
      expect(evaluations).toMatchObject([
        { id: "exact", difference: 0.5 },
        { id: "answered", difference: 0.25 },
      ]);
      await button("Compare selected").press("Enter");
      await expect(
        table.getByRole("columnheader", {
          name: "Baseline · Policy · " + pair.baseline,
        }),
      ).toBeVisible();
      await expect(
        table.getByRole("columnheader", {
          name: "Candidate · Policy · " + pair.candidate,
        }),
      ).toBeVisible();
      for (const metric of evaluations) {
        expect(metric.interval).not.toBeNull();
        const row = table.getByRole("row").filter({ hasText: metric.id });
        await expect(row.getByRole("cell")).toHaveText([
          metric.baseline.toFixed(3),
          metric.candidate.toFixed(3),
          metric.difference.toFixed(3),
          "[" +
            metric.interval.low.toFixed(3) +
            ", " +
            metric.interval.high.toFixed(3) +
            "]",
          "4 / 4",
        ]);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await field.fill(other);
      await expect(table).toHaveCount(0);
      await expect(nav).toHaveCount(0);
      await expect(candidate).toHaveCount(0);
      await load();
      await expect(
        page.getByText("No experiments", { exact: true }),
      ).toBeVisible();
      await field.fill(key);
      await load();
      await expect(baseline).not.toBeChecked();
      await expect(nav).toContainText("Page 1");
      await baseline.press("Space");
      await page.route("**" + api, (route) => route.fulfill({ status: 401 }), {
        times: 1,
      });
      await next.press("Enter");
      await expect(
        page.getByText("Access denied.", { exact: true }),
      ).toBeVisible();
      await expect(nav).toHaveCount(0);
      await expect(baseline).toHaveCount(0);
      await load();
      await expect(nav).toContainText("Page 1");
      await expect(baseline).not.toBeChecked();
    },
  );
}
