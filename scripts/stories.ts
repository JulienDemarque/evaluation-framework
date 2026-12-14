import type {
  Reporter,
  TestCase,
  TestResult,
  FullResult,
} from "@playwright/test/reporter";
import { readFileSync, writeFileSync } from "node:fs";
export default class Stories implements Reporter {
  readonly passed = new Map<string, string[]>();
  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status !== "passed" || test.expectedStatus !== "passed") return;
    for (const id of test.title.match(/\b[A-Z]+-\d+\b/g) ?? []) {
      this.passed.set(id, [...(this.passed.get(id) ?? []), test.title]);
    }
  }
  onEnd(result: FullResult) {
    if (process.env.STORY_GATE !== "1") return;
    const stories: { id: string; story: string; acceptance: string[] }[] =
      JSON.parse(readFileSync("docs/stories.json", "utf8"));
    const ids = new Set(stories.map((s) => s.id));
    const missing = stories.filter(
      (s) =>
        !this.passed.has(s.id) || !s.story?.trim() || !s.acceptance?.length,
    );
    const unknown = [...this.passed.keys()].filter((id) => !ids.has(id));
    const report = stories.map((s) => ({
      ...s,
      tests: this.passed.get(s.id) ?? [],
    }));
    writeFileSync("story-results.json", JSON.stringify(report, null, 2));
    if (
      !ids.size ||
      ids.size !== stories.length ||
      missing.length ||
      unknown.length
    ) {
      console.error(
        "Check missing, duplicate or unknown story IDs",
        missing,
        unknown,
      );
      return { status: "failed" as const };
    }
    console.log(
      `${ids.size} stories have passing automated evidence. QA review is separate.`,
    );
    return { status: result.status };
  }
}
