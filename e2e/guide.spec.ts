import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { ExperimentResult } from "@eval/sdk";

test("DOCS-01 reproduce both documented local SDK examples", () => {
  const run = (file: string) =>
    execFileSync(process.execPath, ["--import", "tsx", file], {
      encoding: "utf8",
    });
  const guide = readFileSync("docs/guide/sdk.md", "utf8");
  expect(guide.split("```ts\n")[1].split("```")[0]).toEqual(
    readFileSync("examples/quickstart.ts", "utf8"),
  );
  expect(JSON.parse(run("examples/quickstart.ts"))).toEqual([0, 1, 1]);
  const report: ExperimentResult = JSON.parse(run("examples/experiment.ts"));
  expect(report.manifest).toMatchObject({
    name: "Support policy",
    repetitions: 3,
    datasetId: "support",
  });
  expect(report.executions).toHaveLength(12);
  expect(new Set(report.executions.map((e) => e.traceId)).size).toBe(12);
  expect(report.executions.flatMap((e) => e.scores)).toHaveLength(24);
  expect(report.executions[0]).toMatchObject({
    exampleId: "returns",
    repetition: 1,
    output: "14 days",
    scores: [
      { id: "exact", score: 0 },
      { id: "answered", score: 1 },
    ],
  });
  expect(report.executions.at(-1)).toMatchObject({
    exampleId: "pickup",
    repetition: 3,
    output: null,
    scores: [{ score: 1 }, { score: 0 }],
  });
  const piped = spawnSync(process.execPath, ["scripts/guide-demo.mjs"], {
    encoding: "utf8",
  });
  expect(piped.status).toBe(1);
  expect(piped.stdout).toBe("");
  expect(piped.stderr).toContain("private interactive terminal");
});

for (const width of [390, 1280])
  test(
    "DOCS-01 RESTORE-01 SECURITY-01 OPS-02 follow public instructions from guide to paired experiments at " +
      width +
      "px",
    async ({ page }) => {
      test.setTimeout(60000);
      await page.setViewportSize({ width, height: 850 });
      await page.goto("/");
      const docs = page.getByRole("link", { name: "Documentation" });
      await docs.press("Enter");
      await expect(page).toHaveURL(/\/docs$/);
      const chapters = page.getByRole("navigation", { name: "Guide chapters" });
      for (const [label, id, expected] of [
        ["Get started", "start", "Access denied"],
        ["TypeScript SDK", "sdk", "12 executions"],
        ["Annotation UI", "annotation", "defineAnnotationUI"],
        ["Human review", "review", "Finalize decision"],
        ["Security", "security", "If a key is exposed"],
        ["Self-hosting", "hosting", "npm run --silent probe"],
        ["Recovery", "operations", "npm run drill:restore"],
        ["Using the app", "app", "3 / 4"],
      ]) {
        await chapters.getByRole("link", { name: label }).press("Enter");
        await expect(page).toHaveURL(new RegExp("#" + id + "$"));
        await expect(page.locator("#" + id)).toContainText(expected);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
      }
      const security = page.locator("#security");
      const publicGuide = await security.innerText();
      expect(publicGuide).toContain("synthetic data only");
      expect(publicGuide).toContain("seven days");
      expect(publicGuide).toContain("500 spans");
      for (const [name, destination] of [
        ["rotation checks", "app"],
        ["recovery procedures", "operations"],
      ]) {
        await chapters.getByRole("link", { name: "Security" }).press("Enter");
        await security.getByRole("link", { name }).press("Enter");
        await expect(page).toHaveURL(new RegExp("#" + destination + "$"));
      }
      await expect(
        page.getByRole("link", { name: "Review preview", exact: true }),
      ).toHaveAttribute("href", "/review");
      await expect(
        page.locator("#review").getByRole("link", { name: "Review queue" }),
      ).toHaveAttribute("href", "/inbox");
      await page
        .locator("#app")
        .getByRole("link", { name: "Experiments", exact: true })
        .press("Enter");
      await page.getByLabel("Project key").fill(process.env.COMPARE_TEST_KEY!);
      await page
        .getByRole("button", { name: "Load experiments" })
        .press("Enter");
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await button("Hybrid retrieval").press("Enter");
      await button("returns").press("Enter");
      await expect(page.getByTestId("repetition")).toHaveCount(3);
      const trace = await page
        .getByTestId("repetition")
        .first()
        .locator("small")
        .last()
        .innerText();
      expect(trace).toMatch(/^[a-f0-9]{32}$/);
      for (const name of ["Baseline", "Hybrid retrieval"])
        await page
          .getByRole("checkbox", { name: "Select " + name })
          .press("Space");
      await button("Compare selected").press("Enter");
      const table = page.getByRole("table", { name: "Evaluator comparison" });
      await expect(table).toContainText("3 / 4");
      await expect(table).toContainText("2 / 4");
      await docs.press("Enter");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Evaluation Framework guide",
      );
      await expect(security).toHaveText(publicGuide);
      const html = await page.content();
      expect(html.includes(process.env.COMPARE_TEST_KEY!)).toBe(false);
      expect(html.includes(trace)).toBe(false);
      const anonymous = await page.request.get("/docs");
      expect(anonymous.status()).toBe(200);
      const raw = await anonymous.text();
      expect(raw).toContain("If a key is exposed");
      expect(raw.includes(trace)).toBe(false);
      expect(raw.includes(process.env.COMPARE_TEST_KEY!)).toBe(false);
    },
  );
