import { URL } from "node:url";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { problems } from "./check.mjs";

const template = readFileSync(
  new URL("../pull_request_template.md", import.meta.url),
  "utf8",
);
const head = "b".repeat(40);
const completed = template
  .replace("head: pending", "head: " + head)
  .replaceAll("[ ]", "[x]")
  .replaceAll("| | pending | |", "| reviewer | pass | checked diff |");

test("the template starts pending and supports a completed record", () => {
  assert.ok(problems(head, template).length);
  assert.deepEqual(problems(head, completed), []);
  assert.deepEqual(
    problems(
      head,
      completed.replace(
        "Design | reviewer | pass",
        "Design | reviewer | unaffected",
      ),
    ),
    [],
  );
});
test("reject missing, stale, ambiguous and unfinished records", () => {
  for (const record of [
    completed.replace(head, "a".repeat(40)),
    completed + "\nReviewed head: " + head,
    completed.replace("Engineering", "Other"),
    completed + "\n| SRE | agent | pass | ok |",
    completed.replace("| reviewer |", "| |"),
    completed.replace("| reviewer |", "| TBD |"),
    completed.replace("checked diff", ""),
    completed.replace("**CI**", ""),
    completed.replace("[x]", "[ ]"),
    completed.replace("pass", "block"),
    completed.replace("pass", "pending"),
  ])
    assert.ok(problems(head, record).length);
  for (const role of ["Engineering", "QA", "SecOps"])
    assert.ok(
      problems(
        head,
        completed.replace(
          role + " | reviewer | pass",
          role + " | reviewer | unaffected",
        ),
      ).length,
    );
});
