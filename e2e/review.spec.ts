import { test, expect } from "@playwright/test";
import { compileDefinition } from "@eval/contracts/compile";
import { definition, task } from "@eval/contracts/example";
import { validateAnnotation, validateTask } from "@eval/contracts/review";

const answers = {
  supported: false,
  reason: "Contradiction",
  quality: 1,
  correction: "Return standard orders within 30 days.",
};
test("SCHEMA-01 compile and enforce independent review contracts for a retrieval task", () => {
  const review = compileDefinition(definition);
  for (const key of ["task", "layout", "annotation"] as const) {
    expect(Object.isFrozen(review[key])).toBe(true);
    expect(review.versions[key]).toMatch(/^[a-f0-9]{64}$/);
  }
  expect(Object.isFrozen(review.annotation[0])).toBe(true);
  const reordered = definition.task.map(({ type, name }) => ({ type, name }));
  expect(
    compileDefinition({ ...definition, task: reordered }).versions,
  ).toEqual(review.versions);
  const revised = compileDefinition({
    ...definition,
    layout: { type: "stack", children: [definition.layout] },
  });
  expect(revised.versions.layout).not.toBe(review.versions.layout);
  expect(revised.versions.annotation).toBe(review.versions.annotation);
  expect(revised.versions.task).toBe(review.versions.task);
  for (const node of [
    { type: "html" },
    { type: "json", source: "evidence", label: "Data", style: "hidden" },
    { type: "markdown", source: "evidence", label: "Text" },
    { type: "markdown", source: "question.name", label: "Text" },
    { type: "boolean", name: "supported" },
    { type: "rating", name: "reason" },
  ])
    expect(() =>
      compileDefinition({
        ...definition,
        layout: { type: "stack", children: [node, definition.layout] },
      }),
    ).toThrow();
  expect(() =>
    compileDefinition({
      ...definition,
      layout: { type: "markdown", label: "Text", source: "question" },
    }),
  ).toThrow();
  expect(() =>
    compileDefinition({
      ...definition,
      annotation: [...definition.annotation, definition.annotation[0]],
    }),
  ).toThrow();
  expect(() =>
    compileDefinition({
      ...definition,
      annotation: definition.annotation.map((f) =>
        f.type === "correction"
          ? { ...f, when: { field: "quality", equals: true } }
          : f,
      ),
    }),
  ).toThrow();
  expect(validateTask(review, task)).toEqual(task);
  expect(() => validateTask(review, { ...task, question: 1 })).toThrow();
  expect(validateAnnotation(review, answers)).toEqual(answers);
  for (const patch of [
    { extra: true },
    { quality: 6 },
    { reason: "incorrect" },
    { supported: true },
  ])
    expect(() =>
      validateAnnotation(review, { ...answers, ...patch }),
    ).toThrow();
  expect(() =>
    validateAnnotation(review, {
      supported: false,
      quality: 1,
      reason: "Partial",
    }),
  ).toThrow();
});

for (const width of [390, 1280]) {
  test(`RENDER-01 validate and revise a local retrieval annotation at ${width}px`, async ({
    page,
    baseURL,
  }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      if (
        new URL(request.url()).origin !== baseURL ||
        request.method() !== "GET"
      )
        requests.push(request.url());
    });
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/");
    await page.getByRole("link", { name: "Review preview" }).click();
    await expect(page.getByText(/nothing is submitted/i)).toBeVisible();
    await expect(
      page.locator("strong").filter({ hasText: "14 days" }),
    ).toBeVisible();
    await expect(
      page.getByText(/Return standard orders within 30 days/),
    ).toBeVisible();
    const button = page.getByRole("button", { name: "Validate preview" });
    const result = page.getByTestId("preview-result");
    const supported = page.locator('[name="field-supported"]');
    const reason = page.locator('[name="field-reason"]');
    const rating = page.locator('[name="field-quality"]');
    const correction = page.locator('[name="field-correction"]');
    await expect(button).toBeEnabled();
    await button.focus();
    await button.press("Enter");
    await expect(page.locator("main").getByRole("alert")).toBeVisible();
    await expect(supported).toBeFocused();
    await expect(supported).toHaveAttribute("aria-invalid", "true");
    await supported.press("n");
    await expect(supported).toHaveValue("false");
    await page.keyboard.press("Tab");
    await expect(reason).toBeFocused();
    await reason.pressSequentially("contr");
    await expect(reason).toHaveValue("Contradiction");
    await page.keyboard.press("Tab");
    await expect(rating).toBeFocused();
    await rating.press("1");
    await page.keyboard.press("Tab");
    await expect(correction).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(correction).toBeFocused();
    await expect(correction).toHaveAttribute("aria-invalid", "true");
    await correction.pressSequentially(answers.correction);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(result).toBeVisible();
    expect(JSON.parse(await result.innerText())).toEqual({
      annotation: answers,
      versions: compileDefinition(definition).versions,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await supported.press("y");
    await expect(result).toHaveCount(0);
    await expect(correction).toHaveCount(0);
    await button.press("Enter");
    const next = JSON.parse(await result.innerText());
    expect(next.annotation.supported).toBe(true);
    expect(next.annotation).not.toHaveProperty("correction");
    await supported.press("n");
    await expect(correction).toHaveValue("");
    expect(requests).toEqual([]);
  });
}
