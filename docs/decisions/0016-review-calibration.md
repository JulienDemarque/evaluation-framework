# ADR 0016 — Binary reviewer agreement and judge calibration

ALIGN-01 is a trusted library read. The caller authenticates the project and adjudicator. Each selected task must be visible to that adjudicator and assigned to the same two distinct reviewers. An assignment binds its target to `sdk/<experiment ID>/<execution trace ID>`. The trusted assigner is responsible for showing the correct evidence. The target identifies an archived execution even after spans expire. Reject duplicate bindings, different annotation versions, optional or nonboolean fields and foreign targets. Never include task text, predictions or adjudication rationale in the report.

## Populations

The total counts all experiment executions. The selected count covers requested tasks. Keep an evidence row for every selected execution. A missing review, missing score and negative decision are distinct. The report includes the plan and observed revisions. Individual tasks are read sequentially, so open tasks may change during a report. Preserve the returned report for audit. This method does not store it or guarantee a single cross-task snapshot.

For agreement, take the latest review from each actor once. Include an item when both are present, even before resolution. Exclude adjudications from the raters. Observed agreement is the fraction of matching votes. [Cohen’s kappa](https://scikit-learn.org/stable/modules/generated/sklearn.metrics.cohen_kappa_score.html) subtracts chance agreement estimated from separate reviewer marginals and divides by one minus chance agreement. Return null for an undefined denominator. The 50-pair test has 20 joint positives, 15 joint negatives, 5 first-only and 10 second-only positives. Agreement is 0.7, chance agreement 0.5 and kappa 0.4.

For judge alignment, require both a recorded score and a final decision. Pin the evaluator ID and version. Require a higher-is-better zero-to-one scale. True is positive. At or above the specified threshold predicts positive. Report confusion counts, precision and recall. Zero denominators return null.

Binary mode accepts only 0 and 1. Probability mode requires the caller to assert that the score denotes the probability of true. Compute the [binary Brier score](https://scikit-learn.org/stable/modules/generated/sklearn.metrics.brier_score_loss.html) as mean squared error. Its published four-observation example yields 0.0375. Report ten equal-width [calibration bins](https://scikit-learn.org/stable/modules/generated/sklearn.calibration.calibration_curve.html) with counts, mean predicted probability and observed positive fraction. Include the lower endpoint of each bin and include 1 in the final bin. Empty bins have null estimates.

Results are descriptive. Repetitions count separately. Related examples and repeat judgments can be dependent. Selection, missingness and adjudicator bias limit generalization. These quantities provide no automatic release decision.
