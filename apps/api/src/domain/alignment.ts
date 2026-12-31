type Decision = { value: boolean; revision: number } | null;
export type Observation = {
  first: Decision;
  second: Decision;
  resolution: boolean | null;
  score: number | null;
};
const ratio = (numerator: number, denominator: number) =>
  denominator === 0 ? null : numerator / denominator;

export function alignmentMetrics(
  rows: Observation[],
  mode: "probability" | "binary",
  threshold: number,
) {
  let paired = 0,
    same = 0,
    firstYes = 0,
    secondYes = 0;
  let tp = 0,
    fp = 0,
    tn = 0,
    fn = 0,
    loss = 0;
  const buckets = Array.from({ length: 10 }, () => ({
    count: 0,
    sum: 0,
    yes: 0,
  }));
  for (const { first, second, resolution, score } of rows) {
    if (first && second) {
      paired++;
      same += Number(first.value === second.value);
      firstYes += Number(first.value);
      secondYes += Number(second.value);
    }
    if (score === null) continue;
    if (
      !Number.isFinite(score) ||
      score < 0 ||
      score > 1 ||
      (mode === "binary" && score !== 0 && score !== 1)
    )
      throw Error("Unexpected judge score");
    if (resolution === null) continue;
    if (score >= threshold) {
      if (resolution) tp++;
      else fp++;
    } else if (resolution) fn++;
    else tn++;
    const bucket = buckets[Math.min(9, Math.floor(score * 10))];
    bucket.count++;
    bucket.sum += score;
    bucket.yes += Number(resolution);
    loss += (score - Number(resolution)) ** 2;
  }
  // Use counts to avoid dividing by zero when both raters are constant.
  const expected =
    firstYes * secondYes + (paired - firstYes) * (paired - secondYes);
  const judged = tp + tn + fp + fn;
  return {
    agreement: {
      paired,
      observed: ratio(same, paired),
      kappa: ratio(same * paired - expected, paired * paired - expected),
    },
    judge: {
      paired: judged,
      tp,
      fp,
      tn,
      fn,
      precision: ratio(tp, tp + fp),
      recall: ratio(tp, tp + fn),
      brier: mode === "probability" ? ratio(loss, judged) : null,
      bins:
        mode === "probability"
          ? buckets.map(({ count, sum, yes }, i) => ({
              lower: i / 10,
              upper: (i + 1) / 10,
              count,
              mean: ratio(sum, count),
              frequency: ratio(yes, count),
            }))
          : null,
    },
  };
}
