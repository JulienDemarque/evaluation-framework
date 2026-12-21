import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { test, expect } from "@playwright/test";
test("GATE-01 block regressions and insufficient evidence with portable SDK reports", () => {
  for (const [scenario, expected, status] of [
    ["pass", 0, "pass"],
    ["regress", 1, "fail"],
    ["missing", 2, "insufficient"],
    ["typo", 2, "invalid"],
  ] as const) {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "examples/gate.ts", scenario],
      { encoding: "utf8" },
    );
    expect(result.status).toBe(expected);
    expect(result.stdout).not.toMatch(
      /private|30 days|14 days|parameters|input|reference|traceId|exampleId|output/i,
    );
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({ exitCode: expected, status });
    if (scenario === "typo") continue;
    for (const key of [
      "policyChecksum",
      "baselineChecksum",
      "candidateChecksum",
      "datasetVersion",
    ])
      expect(report[key]).toMatch(/^[a-f0-9]{64}$/);
    expect(report.baselineChecksum).not.toBe(report.candidateChecksum);
    expect(report.intervalMethod).toMatchObject({
      level: 0.95,
      unit: "example",
      multiplicity: "pointwise",
    });
    expect(report.metrics).toHaveLength(2);
    for (const [i, metric] of report.metrics.entries()) {
      expect(metric).toMatchObject({
        id: i ? "errors" : "exact",
        direction: i ? "lower" : "higher",
        total: 4,
        status,
      });
      if (scenario === "missing")
        expect(metric).toMatchObject({
          paired: 3,
          reasons: ["missing_scores", "too_few_pairs"],
        });
      else {
        expect(metric.paired).toBe(4);
        expect(metric.interval.low).toBeLessThanOrEqual(metric.interval.high);
        expect(metric.difference).toBe(
          scenario === "pass" ? (i ? -0.25 : 0.25) : 0,
        );
        expect(metric.regressions).toBe(expected);
        expect(metric.reasons).toEqual(
          scenario === "pass" ? [] : ["regression_count"],
        );
      }
    }
  }
});

test("GATE-01 invalid policy initialization fails with a sanitized report", () => {
  const example = readFileSync("examples/gate.ts", "utf8");
  const file = test.info().outputPath("bad-policy.ts");
  writeFileSync(
    file,
    example.replace("minimumExamples: 4", "minimumExamples: 0"),
  );
  const result = spawnSync(process.execPath, ["--import", "tsx", file], {
    encoding: "utf8",
  });
  expect(result.status).toBe(2);
  expect(JSON.parse(result.stdout)).toEqual({ status: "invalid", exitCode: 2 });
  expect(result.stderr).not.toMatch(
    /ZodError|minimumExamples|private-model|at main/,
  );
});
