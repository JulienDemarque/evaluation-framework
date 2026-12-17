import { expect, test, type Page } from "@playwright/test";

const token = process.env.COMPARE_TEST_KEY!;
const access = (key: string) => ({ authorization: "Bearer " + key });
const baseline = (page: Page) =>
  page.getByRole("combobox", { name: /baseline/i });
const candidate = (page: Page) =>
  page.getByRole("combobox", { name: /candidate/i });
const compare = (page: Page) =>
  page.getByRole("button", { name: "Compare", exact: true });
const input = (page: Page) => page.getByLabel("Project key");
const load = (page: Page) => page.getByRole("button", { name: "Load runs" });

test("COMPARE-01 EXP-12 enforce project, completion and compatibility at the API boundary", async ({
  request,
}) => {
  const headers = access(token);
  const data = { baseline: "baseline", candidate: "candidate" };
  expect((await request.get("/api/runs")).status()).toBe(401);
  expect((await request.post("/api/compare", { data })).status()).toBe(401);
  const list = await request.get("/api/runs", { headers });
  expect(list.headers()["cache-control"]).toBe("no-store");
  const { runs } = await list.json();
  expect(runs.map((r: { runId: string }) => r.runId)).toEqual([
    "archived",
    "baseline",
    "candidate",
    "judged-baseline",
    "judged-candidate",
  ]);
  expect(runs[1]).toMatchObject({
    experimentId: "support-policy",
    variantId: "retrieval",
    variantVersion: "1",
    datasetId: "support",
    datasetVersion: expect.stringMatching(/^[a-f0-9]{64}$/),
    evaluator: { id: "exact-json", version: "1" },
  });
  expect(JSON.stringify(runs)).not.toContain("private-other");
  const other = access(process.env.OTHER_TEST_KEY!);
  expect(
    (await (await request.get("/api/runs", { headers: other })).json()).runs,
  ).toEqual([
    expect.objectContaining({
      runId: "baseline",
      experimentId: "private-other",
    }),
  ]);
  expect(
    (await request.post("/api/compare", { headers: other, data })).status(),
  ).toBe(404);
  for (const [id, status] of [
    ["archived", 409],
    ["judged-candidate", 409],
    ["in-progress", 404],
  ] as const) {
    expect(
      (
        await request.post("/api/compare", {
          headers,
          data: { ...data, candidate: id },
        })
      ).status(),
    ).toBe(status);
  }
});

test("COMPARE-01 recover from errors and clear project data during a delayed comparison", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Compare runs" }).click();
  await input(page).fill("wrong");
  await load(page).click();
  await expect(page.getByRole("status")).toContainText(/project key/i);
  await input(page).fill(process.env.SERVICE_TEST_KEY!);
  await load(page).click();
  await expect(page.getByRole("status")).toContainText(/no completed/i);
  await input(page).fill(token);
  await page.route("**/api/runs", (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await load(page).click();
  await expect(page.getByRole("status")).toContainText(/try again/i);
  await load(page).click();
  await baseline(page).selectOption("archived");
  await expect(page.getByText("Experiment archive")).toBeVisible();
  await expect(page.getByText(/no compatible candidate/i)).toBeVisible();
  await baseline(page).selectOption("baseline");
  await candidate(page).selectOption("candidate");
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route(
    "**/api/compare",
    async (route) => {
      const response = await route.fetch();
      await delay;
      await route.fulfill({ response });
      finish();
    },
    { times: 1 },
  );
  const sent = page.waitForRequest("**/api/compare");
  await compare(page).click();
  await sent;
  await expect(page.getByRole("status")).toContainText(/loading/i);
  await input(page).fill(process.env.OTHER_TEST_KEY!);
  release();
  await finished;
  await load(page).click();
  await expect(baseline(page).locator("option[value=baseline]")).toHaveCount(1);
  await expect(baseline(page).locator("option[value=candidate]")).toHaveCount(
    0,
  );
  await expect(page.locator("details")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("support-policy");
});

for (const width of [1280, 390]) {
  test(`COMPARE-02 EXP-12 inspect paired outcomes by keyboard at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/compare");
    await input(page).fill(token);
    await input(page).press("Enter");
    await baseline(page).focus();
    await page.keyboard.press("b");
    await expect(baseline(page)).toHaveValue("baseline");
    await page.keyboard.press("Tab");
    await expect(candidate(page)).toBeFocused();
    await page.keyboard.press("c");
    await expect(candidate(page)).toHaveValue("candidate");
    await expect(page.getByText("Experiment support-policy")).toHaveCount(2);
    await expect(page.getByText(/Dataset support · [a-f0-9]{64}/)).toHaveCount(
      2,
    );
    await expect(page.getByText("Evaluator exact-json · 1")).toHaveCount(2);
    await page.keyboard.press("Tab");
    await expect(compare(page)).toBeFocused();
    await page.keyboard.press("Enter");
    const rows = page.locator("details");
    await expect(rows).toHaveCount(4);
    for (const label of [
      "Improved",
      "Regressed",
      "Unchanged",
      "Unscored",
      "Total",
    ]) {
      await expect(
        page
          .locator("dt")
          .filter({ hasText: new RegExp("^" + label + "$", "i") })
          .locator("+ dd"),
      ).toHaveText(label === "Total" ? "4" : "1");
    }
    for (const [i, name] of [
      "Improved",
      "Regressed",
      "Unchanged",
      "Unscored",
    ].entries()) {
      const summary = rows.nth(i).locator("summary");
      await expect(summary).toContainText(new RegExp(name, "i"));
      await summary.focus();
      await expect(summary).toBeFocused();
      await page.keyboard.press("Space");
      await expect(rows.nth(i)).toHaveAttribute("open", "");
    }
    await expect(rows.first()).toContainText(/standard delivery/);
    await expect(rows.first().locator("summary")).toContainText(/0\s*→\s*1/);
    await expect(rows.last()).toContainText(/no prediction/i);
    await expect(rows.last()).toContainText("null");
    await expect(rows.last()).toContainText(/failed/i);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const filter = page.getByLabel("Filter by outcome");
    await filter.focus();
    await page.keyboard.press("r");
    await expect(filter).toHaveValue("Regressed");
    await expect(rows).toHaveCount(1);
    await expect(rows.locator("summary")).toContainText(/returns.*1\s*→\s*0/);
    await expect(rows).toContainText("14");
    await expect(rows).toContainText("30");
    await expect(
      page.getByText("retrieval · 1", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("retrieval · 2", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Counts alone/)).toBeVisible();
    const context = page.locator('[aria-live="polite"]');
    await expect(context).toHaveText(
      "Showing 1 of 4 items · Scored pairs 3 of 4",
    );
    await filter.selectOption("Unscored");
    await expect(filter).toHaveValue("Unscored");
    await expect(rows).toHaveCount(1);
    await expect(rows.locator("summary")).toContainText("pickup");
    await rows.locator("summary").click();
    await expect(rows.getByText("No prediction")).toBeVisible();
    const candidateOutput = rows
      .locator(".columns > div")
      .filter({
        has: page.getByRole("heading", { name: /Candidate ·/ }),
      })
      .locator("pre");
    await expect(candidateOutput).toBeVisible();
    await expect(candidateOutput).toHaveText("null");
    await expect(context).toHaveText(
      "Showing 1 of 4 items · Scored pairs 3 of 4",
    );
    await expect(page.locator("dd")).toHaveText(["4", "1", "1", "1", "1"]);
    await filter.selectOption("All");
    await expect(rows).toHaveCount(4);
    await expect(context).toHaveText(
      "Showing 4 of 4 items · Scored pairs 3 of 4",
    );
    await filter.selectOption("Unscored");
    await baseline(page).selectOption("judged-baseline");
    await expect(rows).toHaveCount(0);
    await candidate(page).selectOption("judged-candidate");
    await compare(page).click();
    await expect(filter).toHaveValue("All");
    await expect(rows.nth(2).locator("summary")).toContainText(/unscored/i);
    await rows.nth(2).locator("summary").click();
    await expect(rows.nth(2)).toContainText(/invalid[ _]output/i);
    await page.route(
      "**/api/compare",
      (route) => route.fulfill({ status: 401 }),
      { times: 1 },
    );
    await compare(page).click();
    await expect(page.getByRole("status")).toContainText(/project key/i);
    await expect(rows).toHaveCount(0);
    await expect(filter).toHaveCount(0);
    await expect(baseline(page).locator("option[value=baseline]")).toHaveCount(
      0,
    );
  });
}
