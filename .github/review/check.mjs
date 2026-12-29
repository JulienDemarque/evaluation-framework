import { readFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

const roles = [
  "Engineering",
  "QA",
  "SecOps",
  "Architecture",
  "Product",
  "Design",
  "DevX",
  "SRE",
];
export function problems(head, body) {
  const issues = [];
  const revisions = [...body.matchAll(/^Reviewed head: (.+)$/gm)];
  if (
    !/^[0-9a-f]{40}$/.test(head) ||
    revisions.length !== 1 ||
    revisions[0][1] !== head
  )
    issues.push("Missing, ambiguous or stale reviewed head");
  const rows = body
    .split(/\r?\n/)
    .filter((line) => line.startsWith("|") && line.endsWith("|"))
    .map((line) =>
      line
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim()),
    );
  for (const role of roles) {
    const matches = rows.filter((row) => row[0] === role);
    if (matches.length !== 1 || matches[0].length !== 4) {
      issues.push(role + " needs exactly one complete row");
      continue;
    }
    const [, reviewer, decision, evidence] = matches[0];
    if (
      !reviewer ||
      !evidence ||
      [reviewer, evidence].some((value) =>
        /^(pending|tbd|n\/a|-)$/i.test(value),
      )
    )
      issues.push(role + " needs a reviewer and evidence");
    if (
      decision !== "pass" &&
      !(
        decision === "unaffected" &&
        !["Engineering", "QA", "SecOps"].includes(role)
      )
    )
      issues.push(role + " has no qualifying decision");
  }
  if (/^\s*- \[ \]/m.test(body)) issues.push("Unfinished checklist");
  for (const label of ["Criteria", "CI", "Risks", "Merge"]) {
    if (
      !body
        .split(/\r?\n/)
        .some((line) => line.startsWith("- [x] **" + label + "** "))
    )
      issues.push(label + " check missing");
  }
  return issues;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const errors = problems(process.argv[2], readFileSync(0, "utf8"));
  for (const error of errors) process.stderr.write(error + "\n");
  process.exitCode = errors.length ? 1 : 0;
}
