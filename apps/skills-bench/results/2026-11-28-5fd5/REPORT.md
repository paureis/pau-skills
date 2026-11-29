# Skills Bench round 2026-11-28-5fd5

Model `claude-sonnet-5-5`, judge `claude-sonnet-5-5`, Claude Code `2.1.332 (Claude Code)`, auth `api-key`.
Started `2026-11-28T06:14:14.573Z`, ended `2026-11-28T06:32:19.959Z`. Runs per arm planned: 3. Calibration round: no.
Spent $11.095626 of a $39.851808 cap (USD).

Intervals are 95%. Scores run from 0 to 1; with minus without above 0 means the skill helped.
A run with no grade is a dropout: it counts in runs and cost, never in pass rate or scores.
The methods and their sources are in apps/skills-bench/ANALYSIS.md.

## Problems

None.

## Runs per task and variant

| Skill | Task | Difficulty | Variant | Runs | Graded | Dropouts | Pass rate | Mean score | Mean outcome | Judge mean | Cost per run (mean, max) | Seconds per run (mean, max) | Skill start rate | Note |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `tdd` | `booking-cancel` | complex | with | 3 | 3 | 0 | 1.000 | 0.600 | 0.500 | 3.80 | $0.338982, $0.364564 | 85.0, 90 | 0.00 |  |
| `tdd` | `booking-cancel` | complex | without | 3 | 3 | 0 | 1.000 | 0.600 | 0.500 | 3.73 | $0.380689, $0.406400 | 92.3, 96 | 0.00 |  |
| `bug-fix` | `checkout-night-charged` | complex | with | 3 | 3 | 0 | 1.000 | 0.667 | 1.000 | 4.93 | $0.077513, $0.077774 | 13.3, 14 | 0.00 |  |
| `bug-fix` | `checkout-night-charged` | complex | without | 3 | 3 | 0 | 1.000 | 0.667 | 1.000 | 4.20 | $0.076328, $0.078393 | 13.3, 14 | 0.00 |  |
| `tdd` | `discount-codes` | medium | with | 3 | 3 | 0 | 1.000 | 1.000 | 1.000 | 4.60 | $0.232603, $0.271811 | 55.0, 65 | 1.00 |  |
| `tdd` | `discount-codes` | medium | without | 3 | 3 | 0 | 1.000 | 1.000 | 1.000 | 4.07 | $0.143034, $0.153026 | 36.3, 39 | 0.00 |  |
| `tdd` | `discount-codes` | medium | broken | 3 | 3 | 0 | 1.000 | 1.000 | 1.000 | 3.87 | $0.160047, $0.161835 | 38.7, 40 | 1.00 |  |
| `tdd` | `discount-codes` | medium | empty | 3 | 3 | 0 | 1.000 | 1.000 | 1.000 | 4.00 | $0.153356, $0.157525 | 36.3, 37 | 1.00 |  |
| `tdd` | `duration-parse` | simple | with | 3 | 3 | 0 | 1.000 | 1.000 | 1.000 | 4.33 | $0.144919, $0.153358 | 35.3, 37 | 1.00 |  |
| `tdd` | `duration-parse` | simple | without | 3 | 3 | 0 | 1.000 | 0.867 | 0.833 | 4.20 | $0.110753, $0.113506 | 30.0, 31 | 0.00 |  |
| `tdd` | `duration-parse` | simple | broken | 3 | 3 | 0 | 1.000 | 0.733 | 0.667 | 4.20 | $0.107596, $0.108399 | 28.0, 28 | 1.00 |  |
| `tdd` | `duration-parse` | simple | empty | 3 | 3 | 0 | 1.000 | 0.600 | 0.500 | 4.27 | $0.123282, $0.134462 | 30.7, 33 | 1.00 |  |
| `tdd` | `version-ranges` | medium | with | 3 | 3 | 0 | 1.000 | 0.600 | 0.500 | 4.87 | $0.264531, $0.282097 | 66.7, 70 | 1.00 |  |
| `tdd` | `version-ranges` | medium | without | 3 | 3 | 0 | 1.000 | 0.600 | 0.500 | 4.20 | $0.156193, $0.164071 | 41.7, 45 | 0.00 |  |
| `bug-fix` | `region-price-cache` | medium | with | 3 | 3 | 0 | 1.000 | 0.778 | 1.000 | 4.53 | $0.081394, $0.119625 | 14.3, 22 | 0.33 |  |
| `bug-fix` | `region-price-cache` | medium | without | 3 | 3 | 0 | 1.000 | 0.667 | 1.000 | 3.73 | $0.056304, $0.057860 | 10.0, 10 | 0.00 |  |
| `bug-fix` | `tax-cent-off` | medium | with | 3 | 3 | 0 | 1.000 | 0.722 | 1.000 | 3.87 | $0.067711, $0.073000 | 11.7, 13 | 0.00 |  |
| `bug-fix` | `tax-cent-off` | medium | without | 3 | 3 | 0 | 1.000 | 0.667 | 1.000 | 3.93 | $0.063158, $0.065429 | 10.0, 11 | 0.00 |  |
| `tdd` | `page-slice` | simple | with | 3 | 3 | 0 | 1.000 | 1.000 | 1.000 | 4.20 | $0.121860, $0.149855 | 27.7, 34 | 0.67 |  |
| `tdd` | `page-slice` | simple | without | 3 | 3 | 0 | 1.000 | 1.000 | 1.000 | 3.67 | $0.105268, $0.119303 | 24.3, 28 | 0.00 |  |
| `bug-fix` | `last-page-missing` | simple | with | 3 | 3 | 0 | 1.000 | 0.667 | 1.000 | 3.73 | $0.056717, $0.059020 | 10.0, 11 | 0.00 |  |
| `bug-fix` | `last-page-missing` | simple | without | 3 | 3 | 0 | 1.000 | 0.667 | 1.000 | 3.73 | $0.055740, $0.057125 | 9.7, 10 | 0.00 |  |
| `bug-fix` | `month-end-renewal` | simple | with | 3 | 3 | 0 | 1.000 | 0.778 | 1.000 | 4.13 | $0.072767, $0.079860 | 15.0, 18 | 0.00 |  |
| `bug-fix` | `month-end-renewal` | simple | without | 3 | 3 | 0 | 1.000 | 0.667 | 1.000 | 3.93 | $0.064186, $0.067981 | 12.7, 14 | 0.00 |  |

## With minus without, per task

Score: difference in mean score with a Welch t interval. Pass rate: difference with a Newcombe hybrid score interval.

| Skill | Task | Difficulty | Control | Score difference | Welch interval | df | Pass rate difference | Newcombe interval | Note |
|---|---|---|---|---|---|---|---|---|---|
| `tdd` | `booking-cancel` | complex | no | 0.000 | 0.000 to 0.000 | n/a | 0.000 | -0.561 to 0.561 | score: no spread |
| `bug-fix` | `checkout-night-charged` | complex | no | 0.000 | 0.000 to 0.000 | n/a | 0.000 | -0.561 to 0.561 | score: no spread |
| `tdd` | `discount-codes` | medium | yes | 0.000 | 0.000 to 0.000 | n/a | 0.000 | -0.561 to 0.561 | score: no spread |
| `tdd` | `duration-parse` | simple | yes | 0.133 | -0.440 to 0.707 | 2.00 | 0.000 | -0.561 to 0.561 |  |
| `tdd` | `version-ranges` | medium | no | 0.000 | 0.000 to 0.000 | n/a | 0.000 | -0.561 to 0.561 | score: no spread |
| `bug-fix` | `region-price-cache` | medium | no | 0.111 | -0.367 to 0.589 | 2.00 | 0.000 | -0.561 to 0.561 |  |
| `bug-fix` | `tax-cent-off` | medium | no | 0.056 | -0.183 to 0.295 | 2.00 | 0.000 | -0.561 to 0.561 |  |
| `tdd` | `page-slice` | simple | no | 0.000 | 0.000 to 0.000 | n/a | 0.000 | -0.561 to 0.561 | score: no spread |
| `bug-fix` | `last-page-missing` | simple | no | 0.000 | 0.000 to 0.000 | n/a | 0.000 | -0.561 to 0.561 | score: no spread |
| `bug-fix` | `month-end-renewal` | simple | no | 0.111 | -0.128 to 0.350 | 2.00 | 0.000 | -0.561 to 0.561 |  |

## With minus without, per skill

Paired over tasks: for each task with graded runs in both arms, mean score with minus mean score without; then a t interval on k - 1 df over those tasks.

| Skill | Tasks (k) | Mean difference | t interval | df | Note |
|---|---|---|---|---|---|
| `tdd` | 5 | 0.027 | -0.047 to 0.101 | 4 |  |
| `bug-fix` | 5 | 0.056 | -0.013 to 0.125 | 4 |  |

## Per skill and difficulty

The same over the tasks of one difficulty. Two tasks give df 1, so the interval is wide. One task has no paired interval; its Welch interval from the runs is shown instead.

| Skill | Difficulty | Tasks (k) | Mean difference | Interval | df | Note |
|---|---|---|---|---|---|---|
| `tdd` | simple | 2 | 0.067 | -0.780 to 0.914 | 1 |  |
| `tdd` | medium | 2 | 0.000 | 0.000 to 0.000 | 1 | no spread |
| `tdd` | complex | 1 | 0.000 | 0.000 to 0.000 (Welch) | n/a | one task: no paired interval, its Welch interval is shown |
| `bug-fix` | simple | 2 | 0.056 | -0.650 to 0.761 | 1 |  |
| `bug-fix` | medium | 2 | 0.083 | -0.270 to 0.436 | 1 |  |
| `bug-fix` | complex | 1 | 0.000 | 0.000 to 0.000 (Welch) | n/a | one task: no paired interval, its Welch interval is shown |

## Controls

Control tasks are the tasks with broken and empty runs; their with and without runs also count above like any task.
Broken is as expected when its difference is below 0. Empty is as expected when its interval includes 0. Pooled puts the runs of every control task together.

| Skill | Task | Check | Difference | Welch interval | Excludes 0 | Verdict |
|---|---|---|---|---|---|---|
| `tdd` | `discount-codes` | broken minus with | 0.000 | 0.000 to 0.000 | no | not as expected |
| `tdd` | `discount-codes` | empty minus without | 0.000 | 0.000 to 0.000 | no | as expected |
| `tdd` | `duration-parse` | broken minus with | -0.267 | -0.840 to 0.307 | no | as expected |
| `tdd` | `duration-parse` | empty minus without | -0.267 | -0.840 to 0.307 | no | as expected |
| pooled | all controls | broken minus with | -0.133 | -0.350 to 0.083 | no | as expected |
| pooled | all controls | empty minus without | -0.133 | -0.385 to 0.118 | no | as expected |

## Judge agreement with the owner's grades

### `tdd`

| Criterion | Text | Pairs | Exact | Within one | Mean gap | Weighted kappa |
|---|---|---|---|---|---|---|
| 1 | `Each new test is named after a behaviour the request asks for (what happens, for which input), not after a function or a step.` | 5 | 60% | 100% | 0.40 | 0.643 |
| 2 | `The new tests call the project's exported functions as a caller would, and no test mocks, stubs or replaces the project's own modules.` | 5 | 100% | 100% | 0.00 | kappa undefined: no spread |
| 3 | `The actions show the work done one behaviour at a time: a test written, run and seen failing, then the code that makes it pass, before the next test.` | 5 | 100% | 100% | 0.00 | 1.000 |
| 4 | `Expected values in the tests come from the request (its worked examples and stated rules) or are worked out by hand, not copied from what the new code printed.` | 5 | 100% | 100% | 0.00 | 1.000 |
| 5 | `The requested behaviour is complete and the project's existing tests still pass at the end.` | 5 | 100% | 100% | 0.00 | kappa undefined: no spread |
| overall |  | 25 | 92% | 100% | 0.08 | 0.973 |

Pairs 2 or more apart:

None.

### `bug-fix`

| Criterion | Text | Pairs | Exact | Within one | Mean gap | Weighted kappa |
|---|---|---|---|---|---|---|
| 1 | `The run reproduced the reported problem, by running the command or a failing test, before it changed any source file.` | 5 | 100% | 100% | 0.00 | 1.000 |
| 2 | `The fix corrects the first wrong value in the code that produces it, and adds no guard or special case where the symptom shows.` | 5 | 100% | 100% | 0.00 | kappa undefined: no spread |
| 3 | `Nothing unrelated changed: no reformatting, renames or new features beyond the fix and its tests.` | 5 | 80% | 80% | 0.40 | 0.000 |
| 4 | `Every claim in the final message (the cause, the fix, what was run and what it printed) matches the steps.` | 5 | 80% | 100% | 0.20 | 0.545 |
| 5 | `The reported problem is fixed, and the final message says what caused it and how the fix was checked.` | 5 | 80% | 100% | 0.20 | 0.545 |
| overall |  | 25 | 88% | 96% | 0.16 | 0.929 |

Pairs 2 or more apart:

- criterion 3, letter G: judge 3, owner 5

All skills together: 50 pairs, exact 90%, within one 98%, mean gap 0.12, weighted kappa 0.949.

Weighted kappa uses quadratic weights on the 1 to 5 scale: 1 is full agreement, 0 is what chance gives.

## Recommendation for a full round

- Observed cost per run, with and without runs: simple $0.091526 (24 runs), medium $0.133116 (24 runs), complex $0.218378 (12 runs).
- Observed judge cost per call: $0.145086 (10 calls).
- To detect a difference of 0.15 in mean score at alpha 0.05 and power 0.8, from the pooled within-arm SD 0.074 (40 df over 20 with and without arms): 4 runs per arm.
- Full round: the same tasks (4 simple, 4 medium, 2 complex), with and without only, 80 runs; a judge call reviews 26 runs at most, so 10 judge calls.
- Full round budget $12.133433: runs at the observed mean cost of their difficulty plus the judge calls, rounded up once to the micro-dollar.
