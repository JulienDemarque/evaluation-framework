import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name });
const key = (page: Page) => page.getByLabel("Reviewer key");
const history = (page: Page) => page.getByTestId("history");
const correction = (page: Page) => page.locator('[name="field-correction"]');
const question = /How long do I have to return/;
async function open(page: Page, actor: string, id: string) {
  await page.goto("/inbox");
  await key(page).fill(process.env[actor + "_REVIEW_KEY"]!);
  await button(page, "Open queue").click();
  await button(page, id).click();
  await expect(page.getByText(question)).toBeVisible();
}
async function decide(page: Page, answer?: string) {
  await page
    .locator('[name="field-supported"]')
    .selectOption(answer ? "false" : "true");
  await page
    .locator('[name="field-reason"]')
    .selectOption(answer ? "Contradiction" : "Complete");
  await page.locator('[name="field-quality"]').selectOption(answer ? "1" : "5");
  if (answer) await correction(page).fill(answer);
}

test("INBOX-01 clear drafts and ignore late results after key changes, denial or failed saves", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Review queue" }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(key(page)).toHaveAttribute("type", "password");
  const queue = button(page, "Open queue");
  const id = "returns-errors";
  await key(page).fill(process.env.ALICE_REVIEW_KEY!);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const delayed = new Promise<void>((resolve) => {
    void page.route(
      "**/api/reviews",
      async (route) => {
        const response = await route.fetch();
        await gate;
        await route.fulfill({ response });
        resolve();
      },
      { times: 1 },
    );
  });
  await queue.click();
  await expect(page.getByText(/Loading/)).toBeVisible();
  await key(page).fill(process.env.EMPTY_REVIEW_KEY!);
  await queue.click();
  await expect(page.getByText(/No assignments/)).toBeVisible();
  release();
  await delayed;
  await expect(button(page, id)).toHaveCount(0);
  await page.route("**/api/reviews", (route) => route.abort(), { times: 1 });
  await queue.click();
  await expect(page.getByText(/Unable to load queue/)).toBeVisible();
  await key(page).fill(process.env.ALICE_REVIEW_KEY!);
  await queue.click();
  await button(page, id).click();
  await decide(page, "Private draft");
  await key(page).fill(process.env.BOB_REVIEW_KEY!);
  await expect(button(page, id)).toHaveCount(0);
  await expect(page.getByText(question)).toHaveCount(0);
  await expect(correction(page)).toHaveCount(0);
  await queue.click();
  await button(page, id).click();
  await page.locator('[name="field-supported"]').selectOption("false");
  await expect(correction(page)).toHaveValue("");
  await decide(page, "Network draft");
  let posts = 0;
  await page.route("**/api/reviews/" + id, (route) => {
    if (route.request().method() !== "POST") return route.continue();
    posts++;
    return posts === 1 ? route.abort() : route.fulfill({ status: 403 });
  });
  await button(page, "Submit review").click();
  await expect(page.getByText(/Save uncertain/)).toBeVisible();
  await expect(
    button(page, "Submit review").and(page.locator(":enabled")),
  ).toHaveCount(0);
  await button(page, "Reload task").click();
  await decide(page, "Denied draft");
  expect(posts).toBe(1);
  await button(page, "Submit review").click();
  await expect(page.getByText(/Access denied/)).toBeVisible();
  await expect(button(page, id)).toHaveCount(0);
  await expect(page.getByText(question)).toHaveCount(0);
  await expect(correction(page)).toHaveCount(0);
  expect(posts).toBe(2);
});

for (const width of [390, 1280]) {
  test(`INBOX-01 RAG-01 revise a retrieval judgment and resolve disagreements at ${width}px`, async ({
    page: alice,
    browser,
  }) => {
    test.setTimeout(90000);
    const viewport = { width, height: 850 };
    await alice.setViewportSize(viewport);
    const bob = await browser.newPage({ viewport });
    const judge = await browser.newPage({ viewport });
    const stale = await browser.newPage({ viewport });
    const id = "returns-" + width;
    try {
      await open(alice, "ALICE", id);
      await expect(
        alice.getByText(/Return standard orders within 30 days/),
      ).toBeVisible();
      await expect(alice.getByText(/Sale items have a 14-day/)).toBeVisible();
      await expect(
        alice.locator("strong").filter({ hasText: "14 days" }),
      ).toBeVisible();
      const submit = button(alice, "Submit review");
      await submit.press("Enter");
      const supported = alice.locator('[name="field-supported"]');
      await expect(supported).toBeFocused();
      await supported.press("n");
      await alice.keyboard.press("Tab");
      await alice.keyboard.type("contr");
      await alice.keyboard.press("Tab");
      await alice.keyboard.press("1");
      await alice.keyboard.press("Tab");
      await expect(correction(alice)).toBeFocused();
      await alice.keyboard.type("Thirty days.");
      await submit.press("Enter");
      await expect(alice.getByText(/Review saved/)).toBeVisible();
      await open(alice, "ALICE", id);
      await expect(correction(alice)).toHaveValue("Thirty days.");
      await open(stale, "ALICE", id);
      await open(judge, "JUDGE", id);
      await expect(judge.getByText(/Pending: bob/)).toBeVisible();
      const finalize = button(judge, "Finalize decision");
      await expect(finalize.and(judge.locator(":enabled"))).toHaveCount(0);
      await open(bob, "BOB", id);
      await expect(bob.locator("main")).not.toContainText("Thirty days.");
      await decide(bob);
      await button(bob, "Submit review").click();
      await expect(bob.getByText(/Review saved/)).toBeVisible();
      await open(judge, "JUDGE", id);
      await expect(history(judge)).toContainText("alice");
      await expect(history(judge)).toContainText("bob");
      await expect(history(judge)).toContainText("Complete");
      const rationale = judge.getByLabel("Rationale");
      await decide(judge, "Standard orders have 30 days.");
      await expect(rationale).toBeVisible();
      await finalize.click();
      await expect(judge.getByText(/Enter a rationale/)).toBeVisible();
      await expect(judge.getByText(/Decision final/)).toHaveCount(0);
      await rationale.fill("Old evidence");
      await correction(alice).fill("30 days after delivery.");
      await button(alice, "Update review").click();
      await expect(history(alice)).toContainText("30 days after delivery.");
      await expect(history(alice)).not.toContainText("Complete");
      await correction(stale).fill("Lost edit");
      await button(stale, "Update review").click();
      await expect(stale.getByText(/Conflict/)).toBeVisible();
      await button(stale, "Reload task").click();
      await expect(correction(stale)).toHaveValue("30 days after delivery.");
      await expect(history(stale)).not.toContainText("Lost edit");
      await finalize.click();
      await expect(judge.getByText(/Conflict/)).toBeVisible();
      await button(judge, "Reload task").click();
      await expect(history(judge)).toContainText("30 days after delivery.");
      await expect(rationale).toHaveValue("");
      await rationale.fill("Policy section two governs standard orders.");
      await finalize.click();
      await expect(judge.locator('[name="field-supported"]')).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await decide(judge, "Standard orders have 30 days.");
      await finalize.click();
      await expect(judge.getByText(/Decision final/).first()).toBeVisible();
      for (const [page, actor] of [
        [judge, "JUDGE"],
        [alice, "ALICE"],
        [bob, "BOB"],
      ] as const) {
        await open(page, actor, id);
        await expect(page.locator("main")).toContainText("Decision final");
        await expect(page.locator('main [name^="field-"]:enabled')).toHaveCount(
          0,
        );
        await expect(
          page.getByRole("button", {
            name: /Submit review|Update review|Finalize decision/,
          }),
        ).toHaveCount(0);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
      }
      for (const value of [
        "Thirty days.",
        "30 days after delivery.",
        "Complete",
        "Standard orders have 30 days.",
        "Policy section two governs standard orders.",
      ])
        await expect(history(judge)).toContainText(value);
    } finally {
      await Promise.all([bob.close(), judge.close(), stale.close()]);
    }
  });
}
