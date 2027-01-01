import type { Dataset, ExperimentResult } from "./index.js";
import { pairExperiments } from "./compare.js";

// Twice the smaller Binomial(n, 1/2) tail. Keep coefficients exact until division.
export function exactMcNemar(gains: number, losses: number) {
  const n = gains + losses;
  if (n > 1023)
    throw Error("Exact test supports up to 1023 discordant examples");
  let term = 1n,
    sum = term;
  for (let i = 1; i <= Math.min(gains, losses); i++) {
    term = (term * BigInt(n - i + 1)) / BigInt(i);
    sum += term;
  }
  return Math.min(1, Number(sum) * 2 ** (1 - n));
}
export function testBinaryEvaluators(
  dataset: Dataset,
  baseline: ExperimentResult,
  candidate: ExperimentResult,
  family: readonly string[],
) {
  if (!family.length || new Set(family).size !== family.length)
    throw Error("Specify unique binary evaluators");
  if (baseline.manifest.repetitions % 2 === 0)
    throw Error("Majority requires odd repetitions");
  const report = pairExperiments(dataset, baseline, candidate);
  const tests = Array.from(family, (id) => {
    const e = report.evaluations.find((x) => x.id === id);
    if (
      e?.status !== "compatible" ||
      e.definition.min !== 0 ||
      e.definition.max !== 1 ||
      e.definition.direction !== "higher"
    )
      throw Error("Incompatible binary evaluator");
    let gains = 0,
      losses = 0;
    const excluded: string[] = [];
    for (const row of e.examples) {
      for (const pair of row.repetitions) {
        for (const { score } of [pair.baseline, pair.candidate]) {
          if (score !== null && score !== 0 && score !== 1)
            throw Error("Nonbinary score");
        }
      }
      if (row.baseline === null || row.candidate === null) {
        excluded.push(row.exampleId);
        continue;
      }
      const before = row.baseline > 0.5,
        after = row.candidate > 0.5;
      if (before !== after) {
        if (after) gains++;
        else losses++;
      }
    }
    return {
      id,
      version: e.definition.version,
      paired: e.paired,
      excluded,
      gains,
      losses,
      difference: e.paired ? (gains - losses) / e.paired : null,
      p: e.paired ? exactMcNemar(gains, losses) : null,
      adjustedP: null as number | null,
    };
  });
  const ranked = tests.filter((t) => t.p !== null).sort((a, b) => a.p! - b.p!);
  let prior = 0;
  ranked.forEach((t, i) => {
    prior = Math.min(1, Math.max(prior, t.p! * (tests.length - i)));
    t.adjustedP = prior;
  });
  return {
    method: "majority-mcnemar-exact-holm-v1",
    baseline: report.baseline,
    candidate: report.candidate,
    familySize: tests.length,
    tests,
    assumptions: [
      "Prespecify the family before inspecting results. Holm adjusts only this family.",
      "Examples must be independent. Each side uses a majority of complete binary repetitions per example.",
      "Selective missingness can bias complete pairs. The null assumes equally likely directions of discordance.",
    ],
  };
}
