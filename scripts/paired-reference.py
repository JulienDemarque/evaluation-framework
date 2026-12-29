"""Independent integer and rational reference for e2e/analysis.spec.ts."""
from fractions import Fraction


def reference(changes):
    # Each integer is the difference in successes over three repetitions.
    seed = 42
    samples = []
    n = len(changes)
    for _ in range(10000):
        total = 0
        for _ in range(n):
            seed = (1664525 * seed + 1013904223) % 2**32
            total += changes[seed * n // 2**32]
        samples.append(Fraction(total, 3 * n))
    samples.sort()
    return Fraction(sum(changes), 3 * n), samples[249], samples[9749]


fixture = [-3, 0, 1, 2, 0, 1, -1, 3, 1, 2, 3, 2]
for cohort in (fixture, fixture[:-1]):
    print(len(cohort), *reference(cohort))
