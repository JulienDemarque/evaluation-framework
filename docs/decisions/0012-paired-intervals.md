# ADR 0012 — Paired SDK estimates

STATS-01 accepts trusted, local SDK results. Recompute the canonical dataset digest and require a complete rectangular grid of distinct (example ID, repetition) slots. Match evaluator ID, version, direction and bounds. Keep incompatible metrics visible without estimates. The input checks are not an authentication or upload boundary.

For each eligible example average the repetitions on each side. A missing score on either side excludes the whole example for that evaluator. Retain every individual outcome and failure reason. Compute the equal-weight mean of candidate minus baseline differences in original score units. A numeric zero is observed. There is no estimate without pairs.

For a pointwise 95% percentile interval, resample whole paired differences in snapshot order with replacement, drawing the same number of examples as observed. Use 10,000 resamples and nearest ranks 250 and 9750. Reset the recorded 32-bit generator to seed 42 for each metric. The report pins both source checksums and the method. Run `python3 scripts/paired-reference.py` to regenerate the independent rational fixtures in the Playwright journey.

This assumes independent representative examples conditional on the observed repetitions and complete cases. Related examples, small samples and selective failures can invalidate inference. Suppress intervals with a single pair or constant differences. The intervals have no multiplicity correction and confer no release approval. Computation is synchronous and costs 10,000 draws per eligible example per nondegenerate evaluator. Persistent analysis storage and authorization remain separate work.

Compute the within-example contrast by averaging repetition differences before resampling. Equal repetition counts make this algebraically equivalent to subtracting means. Treat differences within eight machine epsilons relative to the larger absolute magnitude of each difference and the first as numerically constant.
