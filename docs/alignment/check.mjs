/* global document, data */
import process from "node:process";
import { URL } from "node:url";
import console from "node:console";
// Design smoke test only. Product stories require separate end-to-end tests.
import { chromium, expect } from "@playwright/test";
import { join } from "node:path";
const browser = await chromium.launch();
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    page.setDefaultTimeout(3500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!r.url().startsWith("file:")) errors.push(r.url());
    });
    const click = async (key) =>
      page.locator('[data-do="' + key + '"]').press("Enter");
    async function check(name) {
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (process.env.DESIGN_OUTPUT)
        await page.screenshot({
          path: join(process.env.DESIGN_OUTPUT, name + "-" + width + ".png"),
          fullPage: true,
        });
    }
    await page.goto(new URL("workbench.html", import.meta.url).href);
    await check("experiments");
    await click("open:1");
    await page
      .getByRole("button", { name: "Standard return window" })
      .press("Enter");
    await expect(page.getByText("exec-2-01-1")).toBeVisible();
    await click("next");
    await expect(page.getByText("exec-2-01-2")).toBeVisible();
    await click("next");
    await expect(page.getByText("exec-2-01-3")).toBeVisible();
    await check("execution");
    await page
      .getByRole("button", { name: "Review this execution" })
      .press("Enter");
    await click("yes");
    await expect(page.getByRole("status")).toHaveText("Supported");
    await click("experiments");
    await page.getByRole("button", { name: /Compare selected/ }).press("Enter");
    await expect(page.getByText("11 / 12")).toBeVisible();
    await expect(page.getByText("12 / 12")).toBeVisible();
    const stats = page.locator("tbody").first().locator("tr");
    await expect(stats.first().locator("td").nth(4)).toHaveText(/\[.+,.+\] pp/);
    await expect(stats.first().locator("td").nth(4)).toHaveText(
      "[-11.1, +33.3] pp",
    );
    await expect(stats.last().locator("td").nth(4)).toHaveText(
      "[-9.1, +15.2] pp",
    );
    await check("intervals");
    await click("pair:0");
    await click("exec:1:2");
    await expect(page.getByText("exec-2-01-3")).toBeVisible();
    await click("back");
    await click("swap");
    await expect(page.locator("thead").first().locator("th").nth(1)).toHaveText(
      "Hybrid retrieval",
    );
    // Drop one required score per example on one side only.
    await page.evaluate(() => {
      for (const repetitions of data[1]) repetitions[0].scores[1] = null;
    });
    await click("swap");
    await expect(stats.last().locator("td")).toHaveText([
      "Groundedness · v2",
      "—",
      "—",
      "Unavailable",
      "Unavailable",
      "0 / 12",
    ]);
    await click("sdk");
    await expect(page.getByText(/repetitions: 3/)).toBeVisible();
    await page.goto(new URL("trace-lab.html", import.meta.url).href);
    await check("search");
    await page.getByRole("textbox").fill("absent");
    await page.getByRole("textbox").press("Enter");
    await expect(page.getByText(/No matching/)).toBeVisible();
    await click("clear");
    await click("inspect");
    await check("inspect");
    await click("session");
    await expect(page.getByText(/ship internationally/)).toBeVisible();
    await click("span3");
    await expect(page.getByText(/312 input/)).toBeVisible();
    await page.getByRole("button", { name: /Add example/ }).press("Enter");
    await check("curate");
    const days = page.getByRole("spinbutton");
    await days.fill("14");
    await page.getByRole("checkbox").check();
    const publish = page.getByRole("button", { name: /Publish/ });
    await publish.click();
    await expect(days).toBeFocused();
    await days.fill("30");
    await publish.click();
    await click("advance");
    await expect(page.getByText(/2 pending/)).toBeVisible();
    await check("progress");
    await click("advance");
    await click("advance");
    await click("filter4");
    await expect(page.getByText("No prediction")).toBeVisible();
    await expect(page.getByText("null", { exact: true })).toHaveCount(2);
    await click("filter2");
    await check("compare");
    for (const [key, text] of [
      ["exec0", "EXEC-B01"],
      ["exec1", "EXEC-C01"],
      ["source", "SRC-001"],
    ]) {
      await click(key);
      await expect(page.getByText(new RegExp(text, "i"))).toBeVisible();
      await page.locator('[data-do="back"]').first().click();
      await expect(page.locator('[data-do="filter2"]')).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.locator('[data-do="item0"]')).toBeFocused();
    }
    expect(errors).toEqual([]);
    console.log(width, "px prototype passed");
    await page.close();
  }
} finally {
  await browser.close();
}
