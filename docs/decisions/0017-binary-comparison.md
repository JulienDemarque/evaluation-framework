# 0017 · Paired binary evaluation

Call `testBinaryEvaluators(dataset, baseline, candidate, family)` from the TypeScript SDK. Specify the family of evaluator IDs before inspecting results. Both manifests pin evaluator definitions and versions. Source checksums identify local inputs. Save the output with the plan. This library call does not modify archived analyses.

## Observation and effect

Use one paired observation per independent dataset example. Require odd repetition counts on both sides and apply majority vote separately to each side. Single runs work as a special case. Accept only binary scores on a higher-is-better [0, 1] scale. If any score in a pair is missing, exclude that example for that evaluator and report its ID. Selective failures can bias estimates.

The effect is the change in the fraction of examples passing by majority. A gain changes failure to success and a loss changes success to failure. Divide gains minus losses by complete pairs, including concordant examples. This estimand differs from the mean repetition score used in the bootstrap report. Do not attach its interval to this test.

## Inference

Follow the [exact McNemar test](https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html). Conditional on n discordant pairs, the null assumes independent fair directions. Double the binomial lower tail through the smaller count and cap at one. With eight losses and one gain the numerator counts 20 of 512 equally likely assignments. Zero discordance gives p = 1. Zero complete pairs gives no estimate or test. Use integer coefficients through summation. Reject more than 1,023 discordances before conversion to binary64 to avoid overflow or returning a spurious zero.

Apply [Holm adjustment](https://stat.ethz.ch/R-manual/R-devel/library/stats/html/p.adjust.html) in ascending p order. Multiply by the remaining family size, take the cumulative maximum and cap at one. Unavailable tests count toward family size and remain unreported numerically. Preserve caller order. The adjustment covers only the specified family. Selecting metrics after inspection, repeated looks and dependencies between examples require additional design. No automatic release decision follows.
