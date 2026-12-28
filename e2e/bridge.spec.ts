import { expect, test } from "@playwright/test";
import { comparisonReviewUI, defineAnnotationUI, annotation } from "@eval/sdk";

test("FORM-01 compile safe custom bindings and reject broken annotation templates", () => {
  const { task, layout, annotation: fields } = comparisonReviewUI;
  const form = defineAnnotationUI({
    task,
    layout: annotation.stack(layout),
    annotation: fields,
  });
  expect(form.versions.layout).not.toEqual(comparisonReviewUI.versions.layout);
  expect(form.versions.task).toBe(comparisonReviewUI.versions.task);
  expect(form.versions.annotation).toBe(comparisonReviewUI.versions.annotation);
  for (const bad of [
    annotation.json("missing", "Question"),
    { type: "script" } as never,
  ]) {
    expect(() =>
      defineAnnotationUI({
        task,
        layout: annotation.stack(layout, bad),
        annotation: fields,
      }),
    ).toThrow();
  }
});

for (const width of [390, 1280]) {
  test(`BRIDGE-01 FORM-01 send selected repetitions to independent annotation and adjudication at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    page.setDefaultTimeout(12000);
    await page.setViewportSize({ width, height: 850 });
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const press = (name: string) => button(name).press("Enter");
    const fits = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    const table = page.getByRole("table", { name: "Evaluator comparison" });
    const compare = async () => {
      await page.goto("/experiments");
      await page.getByLabel("Project key").fill(process.env.COMPARE_TEST_KEY!);
      await press("Load experiments");
      for (const name of ["Baseline", "Hybrid retrieval"])
        await page
          .getByRole("checkbox", { name: "Select " + name })
          .press("Space");
      await press("Compare selected");
      await expect(table.getByText("Incomplete evidence")).toHaveCount(2);
      await expect(table).toContainText("3 / 4");
      await expect(table).toContainText("2 / 4");
      return table.innerText();
    };
    const before = await compare();
    const panel = page.getByRole("region", { name: "Pair review" });
    const trial = panel.getByLabel("Candidate repetition");
    const secret = panel.getByLabel("Dispatch key");
    const send = button("Send to review");
    await page
      .getByRole("combobox", { name: "Evaluator" })
      .selectOption("quality");
    await press("Unscored 2");
    await expect(page.getByRole("row", { name: /tracking/ })).toContainText(
      "evaluator_failed",
    );
    await expect(page.getByRole("row", { name: /tracking/ })).toContainText(
      "2/3 scored · Observed scores",
    );
    await press("Inspect tracking");
    await trial.press("2");
    await expect(trial).toHaveValue("2");
    await expect(panel.locator("pre").last()).toHaveText("true");
    await expect(secret).toBeEnabled();
    await press("Inspect pickup-" + "a".repeat(80));
    await expect(panel.locator("pre").last()).toHaveText("null");
    await trial.press("2");
    await expect(trial).toHaveValue("2");
    await expect(panel).toContainText("No prediction");
    await expect(send).toBeDisabled();
    await fits();
    await press("Reset filters");
    await page
      .getByRole("combobox", { name: "Evaluator" })
      .selectOption("exact");
    await press("Regressions 1");
    await press("Inspect returns");
    await panel
      .getByLabel("Baseline repetition")
      .press(width === 390 ? "3" : "2");
    await expect(panel.getByLabel("Baseline repetition")).toHaveValue(
      width === 390 ? "3" : "2",
    );
    await trial.press("3");
    await expect(trial).toHaveValue("3");
    await expect(panel.locator("pre").last()).toHaveText("30");
    await trial.selectOption("1");
    await expect(trial).toHaveValue("1");
    await expect(panel.locator("pre").nth(1)).toHaveText("30");
    await expect(panel.locator("pre").last()).toHaveText("14");
    expect(await table.innerText()).toBe(before);
    await secret.fill(process.env.COMPARE_TEST_KEY!);
    await send.press("Enter");
    await expect(panel).toContainText("Dispatch denied");
    const dispatch = async () => {
      await secret.fill(process.env.COMPARE_DISPATCH_KEY!);
      await send.press("Enter");
      await expect(panel).toContainText("Review queued");
      return (await panel.getByRole("status").innerText()).match(
        /pair_[0-9a-f]{64}/,
      )![0];
    };
    const id = await dispatch();
    expect(await dispatch()).toBe(id);
    await fits();
    const inbox = page.getByRole("link", { name: "Open review queue" });
    await inbox.press("Enter");
    await expect(page).toHaveURL(/\/inbox$/);
    const history = page.getByTestId("history");
    const preference = page.getByLabel("Which answer is better?");
    const reason = page.getByLabel("Explain your choice");
    const rating = page.getByLabel("How confident are you?");
    const open = async (actor: string) => {
      await page
        .getByLabel("Reviewer key")
        .fill(process.env[actor + "_REVIEW_KEY"]!);
      await press("Open queue");
      const task = page.getByRole("button", { name: new RegExp(id) });
      await expect(task).toHaveCount(1);
      await task.press("Enter");
      await expect(rating).toBeVisible();
      const outputs = await page.locator("article pre").allTextContents();
      expect(outputs.slice(1).sort()).toEqual(["14", "30"]);
      await expect(page.locator("article")).not.toContainText(
        "Hybrid retrieval",
      );
      await expect(page.locator("article")).not.toContainText("exact");
      await fits();
    };
    await open("ALICE");
    await preference.press("l");
    await reason.fill("First independent decision");
    await press("Submit review");
    await expect(rating).toBeFocused();
    await rating.press("5");
    await press("Submit review");
    await expect(history).toContainText("First independent decision");
    await press("Reload task");
    await expect(rating).toHaveValue("5");
    await open("BOB");
    await expect(history).not.toContainText("First independent decision");
    await preference.press("r");
    await reason.fill("Second independent decision");
    await rating.press("4");
    await press("Submit review");
    await expect(history).toContainText("Second independent decision");
    await open("JUDGE");
    for (const label of [
      "First independent decision",
      "Second independent decision",
      "Left",
      "Right",
    ])
      await expect(history).toContainText(label);
    await page.getByLabel("Rationale").fill("Verified the policy");
    await preference.press("l");
    await reason.fill("Policy checked");
    await rating.press("5");
    await press("Finalize decision");
    await expect(history).toContainText("Verified the policy");
    await page.reload();
    await open("ALICE");
    await expect(rating).toBeDisabled();
    await expect(page.locator("main")).toContainText("Decision final");
    expect(await compare()).toBe(before);
    await press("Inspect returns");
    await secret.fill("draft");
    await page.getByLabel("Project key").clear();
    await expect(panel).toHaveCount(0);
    await expect(table).toHaveCount(0);
  });
}
