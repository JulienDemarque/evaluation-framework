import { expect, test, type Page } from "@playwright/test";

const api = "/api/experiments";
const token = process.env.COMPARE_TEST_KEY!;
const other = process.env.OTHER_TEST_KEY!;
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const key = (page: Page) => page.getByLabel("Project key");
const load = (page: Page) => button(page, "Load experiments");
const access = (key: string) => ({ authorization: "Bearer " + key });

async function visit(page: Page) {
  await page.goto("/");
  await page.getByRole("link", { name: "Experiments", exact: true }).click();
  await expect(page).toHaveURL(/\/experiments$/);
  await expect(key(page)).toHaveAttribute("type", "password");
  await key(page).fill(token);
}

test("DASH-01 SEGMENT-01 isolate archived SDK results and reject incompatible comparison requests", async ({
  request,
}) => {
  const query = (data: object, secret = token) =>
    request.post(api, { data, headers: access(secret) });
  expect((await request.post(api, { data: {} })).status()).toBe(401);
  expect((await query({}, process.env.ALICE_REVIEW_KEY!)).status()).toBe(401);
  const result = await query({});
  expect(result.status()).toBe(200);
  expect(result.headers()["cache-control"]).toBe("no-store");
  const { experiments } = await result.json();
  for (const experiment of experiments) {
    expect(experiment.datasetVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(experiment).not.toHaveProperty("parameters");
    expect(experiment).not.toHaveProperty("executions");
  }
  expect(await (await query({}, other)).json()).toMatchObject({
    experiments: [],
  });
  const [baseline, candidate, incompatible] = names.map(
    (name) => experiments.find((row: { name: string }) => row.name === name).id,
  );
  for (const data of [{ id: baseline }, { baseline, candidate }]) {
    const denied = await query(data, other);
    expect(denied.status()).toBe(404);
    expect(await denied.text()).not.toContain(baseline);
  }
  for (const id of [baseline, incompatible])
    expect((await query({ baseline, candidate: id })).status()).toBe(409);
  const report = await (await query({ baseline, candidate })).json();
  const detailed = { baseline, candidate, includeExamples: true };
  expect((await query(detailed, other)).status()).toBe(404);
  expect((await query(detailed, process.env.ALICE_REVIEW_KEY!)).status()).toBe(
    401,
  );
  const breakdown = await (await query(detailed)).json();
  expect(breakdown.exampleIds).toHaveLength(4);
  expect(breakdown.evaluations[1].rows[2]).toMatchObject({
    baseline: 1,
    candidate: null,
    candidateMissing: { repetition: 2, status: "evaluator_failed" },
  });
  expect(JSON.stringify(breakdown)).not.toMatch(
    /"input"|"output"|"parameters"|"reference"|"traceId"/,
  );
  expect(report.evaluations).toHaveLength(2);
  expect(report).not.toHaveProperty("baseline");
  for (const metric of report.evaluations)
    expect(metric).not.toHaveProperty("examples");
});

test("DASH-01 drop late responses, retry errors and clear data on denial", async ({
  page,
}) => {
  await visit(page);
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route(
    "**" + api,
    async (route) => {
      try {
        const response = await route.fetch();
        await delay;
        await route.fulfill({ response });
      } finally {
        finish();
      }
    },
    { times: 1 },
  );
  await load(page).click();
  await expect(page.getByText(/Loading/)).toBeVisible();
  await key(page).fill(other);
  await load(page).click();
  await expect(page.getByText(/No experiments/)).toBeVisible();
  release();
  await finished;
  await expect(button(page, names[0])).toHaveCount(0);
  await key(page).fill(token);
  await page.route("**" + api, (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await load(page).click();
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await load(page).click();
  await button(page, names[0]).click();
  await button(page, "returns").click();
  const reps = page.getByTestId("repetition");
  await expect(reps).toHaveCount(3);
  await key(page).fill(other);
  await expect(reps).toHaveCount(0);
  await expect(button(page, names[0])).toHaveCount(0);
  await key(page).fill(token);
  await load(page).click();
  await button(page, names[0]).click();
  await button(page, "returns").click();
  await expect(reps).toHaveCount(3);
  await page.route("**" + api, (route) => route.fulfill({ status: 401 }), {
    times: 1,
  });
  await button(page, names[1]).click();
  await expect(page.getByText(/Access denied/)).toBeVisible();
  await expect(reps).toHaveCount(0);
  await expect(button(page, names[0])).toHaveCount(0);
});

const names = ["Baseline", "Hybrid retrieval", "Single pass"];

for (const width of [390, 1280]) {
  test(`DASH-01 SEGMENT-01 inspect archived executions and compare paired uncertainty by keyboard at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    const fits = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    await visit(page);
    await key(page).press("Enter");
    const hybrid = button(page, names[1]);
    const row = page.getByRole("row").filter({ has: hybrid });
    await expect(row).toContainText("v2");
    await expect(row).toContainText("3");
    await expect(row).toContainText("support");
    await expect(row).toContainText(/[a-f0-9]{64}/);
    await fits();
    const detail = page.waitForResponse(
      (r) => r.url().endsWith(api) && r.request().postDataJSON().id,
    );
    await hybrid.press("Enter");
    const { executions } = await (await detail).json();
    const returns = executions.filter(
      (e: { exampleId: string }) => e.exampleId === "returns",
    );
    await button(page, "returns").press("Enter");
    await expect(
      page.getByText(/How many days to return an order/),
    ).toBeVisible();
    await expect(page.locator("section > .pair pre").nth(1)).toHaveText("30");
    const reps = page.getByTestId("repetition");
    await expect(reps).toHaveCount(3);
    for (const [i, output] of ["14", "14", "30"].entries()) {
      const rep = reps.nth(i);
      await expect(rep.getByText(output, { exact: true })).toBeVisible();
      await expect(rep).toContainText("exact · 1 " + (i === 2 ? "1" : "0"));
    }
    for (const num of [1, 2]) {
      const trace = returns.find(
        (e: { repetition: number }) => e.repetition === num,
      );
      const request = page.waitForRequest((r) =>
        r.url().endsWith("/api/traces?id=" + trace.traceId),
      );
      await button(page, "Trace " + num).press("Enter");
      await request;
      if (num === 1) {
        await expect(
          reps.first().getByText(/support-sdk \/ policy.lookup/),
        ).toBeVisible();
        await expect(page.getByText(/experiment\.execute/)).toBeVisible();
      } else {
        await expect(page.getByText(/Trace unavailable/)).toBeVisible();
        await expect(page.getByText(/support-sdk/)).toHaveCount(0);
      }
    }
    await button(page, "pickup-" + "a".repeat(80)).press("Enter");
    await expect(reps.first().getByText("null", { exact: true })).toBeVisible();
    await expect(reps.nth(1)).toContainText("No prediction");
    await expect(reps.nth(1)).toContainText("Unscored");
    await fits();
    for (const name of names.slice(0, 2)) {
      const selection = page.getByRole("checkbox", { name: "Select " + name });
      await selection.press("Space");
      await expect(selection).toBeChecked();
    }
    await page.getByRole("button", { name: /Compare selected/ }).press("Enter");
    const comparison = page.getByRole("table", {
      name: "Evaluator comparison",
    });
    await expect(comparison).toContainText("95%");
    const exact = comparison.getByRole("row").filter({ hasText: "exact" });
    const quality = comparison.getByRole("row").filter({ hasText: "quality" });
    await expect(exact).toContainText("3 / 4");
    await expect(quality).toContainText("2 / 4");
    await expect(exact.locator("td")).toHaveText([
      "0.667",
      "0.778",
      "0.111",
      "[-0.667, 1.000]",
      "3 / 4",
    ]);
    await expect(quality.locator("td")).toHaveText([
      "0.750",
      "0.667",
      "-0.083",
      "[-0.667, 0.500]",
      "2 / 4",
    ]);
    await expect(page.getByText(/Candidate minus baseline/)).toBeVisible();
    await expect(page.getByText(/Pointwise 95%/)).toContainText(
      "No adjustment for multiple comparisons",
    );
    const original = await comparison.innerText();
    const outcomes = page.getByRole("table", { name: "Example outcomes" });
    for (const label of [
      "Improved 1",
      "Unchanged 1",
      "Unscored 1",
      "Regressions 1",
    ])
      await expect(button(page, label)).toBeVisible();
    await button(page, "Regressions 1").press("Enter");
    await expect(outcomes).toContainText("returns");
    await expect(outcomes).toContainText("0.333");
    await expect(outcomes).not.toContainText("delivery");
    const search = page.getByLabel("Example ID", { exact: true });
    await search.fill("delivery");
    await expect(page.getByText("No matching examples.")).toBeVisible();
    await button(page, "Reset filters").press("Enter");
    await expect(outcomes).toContainText("delivery");
    const evaluator = page.getByRole("combobox", { name: "Evaluator" });
    await evaluator.selectOption("quality");
    await button(page, "Unscored 2").press("Space");
    await expect(outcomes).toContainText("tracking");
    await expect(outcomes).toContainText("Repetition 2 · evaluator_failed");
    await expect(outcomes).toContainText("Repetition 2 · task_failed");
    await expect(outcomes).toContainText("pickup-" + "a".repeat(80));
    await fits();
    await search.fill("track");
    await expect(outcomes).not.toContainText("pickup-");
    await expect(outcomes).toContainText("tracking");
    expect(await comparison.innerText()).toBe(original);
    const toggle = page.getByRole("checkbox", {
      name: "Select Hybrid retrieval",
    });
    await toggle.press("Space");
    await expect(outcomes).toHaveCount(0);
    await toggle.press("Space");
    await button(page, "Compare selected").press("Enter");
    await expect(outcomes).toContainText("returns");
    await key(page).fill(other);
    await expect(outcomes).toHaveCount(0);
    await expect(comparison).toHaveCount(0);
  });
}
