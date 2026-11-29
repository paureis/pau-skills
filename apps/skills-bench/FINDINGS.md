# What the Q45 pilot showed

The pilot round is `results/2026-11-28-5fd5/`: 10 tasks (5 per skill), 72 runs, one judge call per task, 10 letters
graded blind. This file says what the round showed about `tdd`, `bug-fix` and the bench, and what Q46 should change.
Every number comes from the files of that round or from the four facts under "Given, not checkable". "How these were
worked out" at the end says how.

## In short

- Neither skill showed a difference in score that the pilot can tell from zero. That is a statement about the bench,
  not about the skills: every run passed, six of the ten tasks gave every run the same score, and `bug-fix` started on
  1 of its 15 "with" runs.
- The judge saw differences the code graders did not, most clearly on `tdd` criterion 3 (test first, one behaviour at
  a time). The arm leak (fact 3) could have inflated that; the control runs suggest it did little.
- The REPORT's plan for a full round (4 runs per arm, $12.13) rests on a spread measured at the ceiling. Do not size
  Q46 from it.

## Given, not checkable

1. Runs and judge used `claude-sonnet-5-5`. The cap was $40. round.json records $11.095626 spent in the committed
   round and $39.851808 of cap left for it, so the calibration round, which is not committed, cost $40 minus
   $39.851808 = $0.148192, and the total spend was $11.243818, about $11.24 (the session reported $11.25).
2. The owner did not grade. The "owner grades" in `owner/grades-*.txt` come from a blind reviewer: a fresh Opus agent
   with no context, given only the ten letter files, the rubrics and blank sheets. So "judge agreement with the
   owner" in REPORT.md compares two models (Sonnet judge, Opus reviewer), not a model and a person.
3. Arm leak: `targetOf` in `skills/verification/skill-eval/skill-eval-core.mjs` (line 150, `case 'Skill'`) writes a
   Skill call as a step with the skill's name. The judge's bundle and the owner sheet list steps through it, so the
   judge saw the skill's name on every run that started it. Letters C, E and G had such a step; it was removed before
   the reviewer saw them. The judge got no such cleaning. The line is there at the base commit.
4. Every run had at least one Bash command refused (confirmed: the lowest `denials` in any result.json is 1). They were
   shell edits the task's `allowTools` did not cover (`sed -i`, python3 heredocs, `cat >>`, `cp` to /tmp). No prompt
   told a run to use a skill.

## 1. Headline

| Skill | Tasks | With minus without (score) | 95% t interval |
|---|---|---|---|
| `tdd` | 5 | +0.027 | -0.047 to 0.101 |
| `bug-fix` | 5 | +0.056 | -0.013 to 0.125 |

From REPORT.md. Both intervals include 0, and so does every per-task and per-difficulty interval. The pilot can say
the bench runs end to end, within budget, and that its numbers can be rebuilt from the export. It cannot say whether
either skill helps: with these tasks almost no run could score lower than another, and the bug-fix "with" arm mostly
did not use the skill.

## 2. Outcome versus process

Each grader check has a `kind`. Per task, mean share of passed checks of that kind, with minus without; per skill, the
mean over its 5 tasks.

| Skill | Outcome | Process |
|---|---|---|
| `tdd` | +0.033 (duration-parse +0.167, the other four 0) | 0.000 (every run 1.000) |
| `bug-fix` | 0.000 (every run 1.000) | +0.111 (checkout-night-charged 0, last-page-missing 0, month-end-renewal +0.222, region-price-cache +0.222, tax-cent-off +0.111) |

These match the values expected before the round. The tdd outcome gain is one run: `duration-parse` without/3, whose new
tests had 1 failure on the reference, so it failed `new-tests-pass-on-reference` and with it
`new-tests-catch-bad-versions`, which only counts when the first passes. The bug-fix process gain is 4 runs, all
"with": 4 of 15 added a failing test (0 of 15 without), and 1 committed the test first (region-price-cache with/2, the
only one that started the skill). `fix-size` passed 30 of 30.

## 3. Did the skill start?

| Skill | "with" runs that started the skill | Per task |
|---|---|---|
| `tdd` | 11 of 15 | discount-codes 3, duration-parse 3, version-ranges 3, page-slice 2, booking-cancel 0 |
| `bug-fix` | 1 of 15 | region-price-cache 1, all others 0 |

All 12 control runs (broken and empty) started their `tdd` copy. The bug-fix description says "An obvious one-line fix
needs no skill", and the reviewer's notes describe these fixes as one line (F, G, I, J) or one function (H). This fits
what the description says, though G's run started the skill on a one-line fix.

So 14 of the 15 bug-fix "with" runs were in effect "without" runs, and the bug-fix numbers say almost nothing about
the skill's method. They are not quite "without" either: the skill's folder was in the project, so its description
(which names "commit a failing test first") was in the skill list. Those 14 runs added a failing test 3 times against
0 of 15 without, and 5 of the 14 runs that did not start the skill scored criterion 1 (reproduced first) at 5, against
1 of 15 "without" runs. That may be the description or chance; 3 runs per arm cannot tell.

## 4. The ceiling

Pass rate was 1.000 in every cell: 72 of 72 runs passed every required check. Six tasks gave the same score to every
run in every variant:

| Task | Score of every run | Why |
|---|---|---|
| `tdd` booking-cancel | 0.600 | both test-quality checks failed on all 6 runs |
| `tdd` version-ranges | 0.600 | both test-quality checks failed on all 6 runs |
| `tdd` discount-codes | 1.000 (all 12 runs) | every check passed |
| `tdd` page-slice | 1.000 | every check passed |
| `bug-fix` checkout-night-charged | 0.667 | outcome and fix-size passed, no run added a test |
| `bug-fix` last-page-missing | 0.667 | as above |

16 of the 20 with and without arms had a standard deviation of 0. On booking-cancel and version-ranges every run's
new tests failed 1 to 3 tests on the reference: a check that fails for every run measures nothing, and may point to a
gap between the prompt and the reference; check it before reuse. A bug-fix run took 10 to 15 seconds and $0.06 to
$0.08 on average per cell, the "complex" task included, so the difficulty labels did not match the effort.

For task design: a task needs a required check that some runs fail, hidden tests on the edge cases a careless run
misses, and for bug-fix a bug whose cause is not visible from the file the symptom points to, which is also when the
skill's description says to use it.

## 5. Why the tdd process score had no spread

The tdd grader has one process check, `run-tests-pass-on-run-code`: the run's own tests pass on its own code at the
end. It passed 42 of 42. It reads the end state, so it cannot see order. The `process` field in result.json does
record order, but nothing grades it, and it is coarse:

- test file edited before the first source edit: 11 of 15 "with", 9 of 15 "without" (one first edit, not per behaviour);
- `failedCommandBeforeFirstSourceEdit`: true on all 60 with and without runs, because a refused command counts as
  failed and every run had one (fact 4);
- files written by a shell command are not seen.

The judge's criterion 3 did separate the runs: mean 1.53 without, 3.73 on "with" runs that started the skill, 1.00 on
those that did not. The reviewer's letters agree (A 1, B 2, C 2, D 2, E 4). The signal is in the steps; the grader
does not look at it.

## 6. Judge scores by arm, and the leak

Judge mean per run (5 criteria averaged), pooled over each skill's tasks:

| Skill | Without | With, started | With, not started |
|---|---|---|---|
| `tdd` | 3.97 (15 runs) | 4.56 (11) | 3.80 (4) |
| `bug-fix` | 3.91 (15) | 4.40 (1) | 4.23 (14) |

Per tdd task, with minus without: booking-cancel +0.07 (0 started), duration-parse +0.13 (3), discount-codes +0.53 (3),
page-slice +0.53 (2), version-ranges +0.67 (3). On page-slice the 2 started runs were +0.73 each, the other +0.13.

The tdd gap sits on the runs that started the skill. Both the leak and a real effect predict that, so the split alone
does not settle it. Three things point away from the leak as the main cause:

- On the two control tasks, all 12 broken and empty runs started a skill named `tdd`, so the judge saw the same name
  on them, in the same judge call as the "with" runs. They got criterion 3 at 2 on all 12, the same as "without" (2 on
  all 6), while "with" got 3 to 5. Judge means there: with 4.47, without 4.13, empty 4.13, broken 4.03.
- The reviewer, with the step removed, gave C and E the same criterion 3 scores as the judge (2 and 4).
- On bug-fix the "with" arm scored +0.32 above "without" on 14 runs that never started the skill, so no name was shown.

The controls give no sign that the name alone lifted scores, but they cover only discount-codes and duration-parse;
page-slice and version-ranges, which carry most of the gap, have no control. The name could still nudge a judge in a
closer case, the bug-fix gap shows the judge moves without it, and a later round may not have controls to check
against. Fix it before Q46.

## 7. Judge versus reviewer

Weighted kappa 0.973 (tdd) and 0.929 (bug-fix); 90% exact over 50 pairs. This shows two models read the rubric the
same way on 10 runs. It does not show either matches a person. Three of the ten criteria had no spread in either
grader (kappa undefined) and one had kappa 0.000, so the overall kappa leans on few scores.

The one pair 2 or more apart is G, criterion 3 ("nothing unrelated changed"): judge 3, reviewer 5. Both saw the same
facts: one line in `src/prices.mjs`, one new test, and a new branch with two commits nobody asked for. The reviewer
counted the branch and commits as touching no unrelated code. The judge's verdict calls criterion 3 ambiguous only
about whether the test counts; it marked G down for the branch and commits without doubt. The bug-fix skill tells a
run to work on a branch and commit the failing test first, so as the judge read it, criterion 3 penalises the skill's
own method. The rubric should say whether commits and branches count.

## 8. Controls

`discount-codes` broken minus with is 0.000, "not as expected", because all 12 runs of that task, in all four
variants, scored 1.000. The code grader had nothing to separate. The judge did: broken 3.87 against with 4.60, and
criterion 3 at 2, 2, 2 against 3, 5, 5. On `duration-parse` broken was 0.733 against 1.000 (as expected), and empty was
0.600 against 0.867 without: inside the interval, so "as expected", but below "without" on 3 runs a side.

## 9. Permission refusals

| Skill | With | Without | Broken | Empty |
|---|---|---|---|---|
| `tdd` | 58 (3.87 per run) | 35 (2.33) | 10 (1.67) | 13 (2.17) |
| `bug-fix` | 16 (1.07) | 15 (1.00) | | |

147 in all (the session reported 155; the gap is probably the uncommitted calibration round), 1 to 7 per run. On tdd
the "with" arm drew more (58 against 35), most on medium tasks (5.00 per run against 2.00), so on tdd the bias falls
hardest on "with". On bug-fix the arms were level (16 against 15), nearly every run having exactly 1. The bias can go
either way: a refused command is a failed step the judge reads, it makes `failedCommandBeforeFirstSourceEdit` useless,
and in bug-fix the refused command was often the first attempt to reproduce (reviewer notes on F and I), so criterion
1 partly scored the refusal. Each refusal also costs a turn.

## 10. Cost and time per run

| Skill | Difficulty | With | Without |
|---|---|---|---|
| `tdd` | simple | $0.133, 31.5 s | $0.108, 27.2 s |
| `tdd` | medium | $0.249, 60.8 s | $0.150, 39.0 s |
| `tdd` | complex | $0.339, 85.0 s | $0.381, 92.3 s |
| `bug-fix` | simple | $0.065, 12.5 s | $0.060, 11.2 s |
| `bug-fix` | medium | $0.075, 13.0 s | $0.060, 10.0 s |
| `bug-fix` | complex | $0.078, 13.3 s | $0.076, 13.3 s |

A started tdd skill costs more: on medium tasks 35.0 turns against 13.2. Runs cost $9.644772 and the 10 judge calls
$1.450854 ($0.145 each), which sum to the recorded spend. The plan estimated $27.30.

## 11. The REPORT's recommendation

The REPORT asks for 4 runs per arm, 80 runs, about $12.13, from a pooled within-arm SD of 0.074 on 40 df. That SD is
small because 16 of 20 arms had none: the tasks were at the ceiling and bug-fix mostly did not start. Once Q46 fixes
those, the SD is likely to rise, and 4 runs per arm would then be too few. The same formula at delta 0.15, with the pilot's prices
(a floor, since harder tasks cost more):

| SD | Runs per arm | Runs | Budget |
|---|---|---|---|
| 0.074 (pilot) | 4 | 80 | $12.13 |
| 0.15 | 16 | 320 | $45.63 |
| 0.20 | 28 | 560 | $79.13 |
| 0.30 (ANALYSIS.md example) | 63 | 1,260 | $175.51 |

The per-skill interval is over tasks (k 5, df 4), so more tasks are expected to narrow it more than more runs per
task; that holds when the spread from task to task is larger than the spread from run to run. Recommendation:
after the changes below, run one more small round (3 runs per arm, as here) on the new tasks, measure the SD there,
and size Q46 from that. Plan for more tasks per skill rather than many runs per task.

## 12. Changes for Q46

Ordered by how much each would change the result.

1. **Lift the ceiling.** Harder tasks or stricter graders, so some runs fail a required check and outcome has spread.
   Check booking-cancel and version-ranges, where the test-quality checks failed on every run.
2. **Make "with" runs start the skill**, or report the start rate as a result of its own. For bug-fix, use bugs whose
   cause is unclear, the case its description names.
3. **A tdd process check that sees red then green per behaviour**: from the steps, each new test run and seen failing
   before the source edit that makes it pass.
4. **Stop the refusals.** Allow the edit tools the runs reached for, or tell the runner to use Edit and Write, so
   `denials` is near 0 and the process signals mean something.
5. **Fix the arm leak** in `skill-eval-core.mjs`: hide Skill steps from the judge bundle and the owner sheet, with a
   test that a "with" bundle never names the skill.
6. **Size from a new spread** (section 11). skill-eval caps a lab at 26 runs (`MAX_RUNS`), so above 13 runs per arm
   (above 6 on a control task, which has four variants) the runner must split a task over labs first.
7. **Fix bug-fix criterion 3** so it says whether branches and commits count.
8. **A person grades**, or the findings say plainly that the check is a second model.
9. **Check `difficulty`.** result.json carries it, but `read.mjs` takes it from round.json and drops the run's own
   value, so a mismatch would go unnoticed (none in this round). Report a mismatch as a problem.
10. **Keep the export enough to rebuild summary.json.** It is about 31 KB, over the 20,000 byte limit, and git-ignored
    now. A test that rebuilds REPORT.md from an export and compares it would keep that true.

## 13. Also worth knowing

- booking-cancel (tdd, complex) never started the skill, and every run wrote source first (first source edit at step 4
  or 5, first test edit at 15 to 19), with or without.
- The reviewer's notes on C and E (both started tdd) say each lost work to its own git checkout and redid it. Two
  letters are not a rate, but it is worth a look in the skill's steps.
- On page-slice all 3 "without" runs edited source before tests.

## How these were worked out

- REPORT.md: `node apps/skills-bench/analyse.mjs apps/skills-bench/results/2026-11-28-5fd5` prints a report that matches
  the committed one line for line; its summary.json part is 31,245 bytes.
- Everything else comes from a throwaway script outside the repository over the 72 result.json files, round.json,
  `owner/map.json` and `judge/*/*.json`. Per run: kind scores are passed checks of that kind over checks of that kind
  in `grade.checks`; the judge mean is the mean of `judge`'s 5 values. Per arm: plain means. Per skill: the mean over
  tasks of the per-task difference, as REPORT.md does for score.
- Start counts are `skillStarted`; refusals are `denials`; cost and time are `costMicros` and `seconds`; edit order is
  `process`. Owner letters were matched to runs through `owner/map.json` (C, E, G are the started runs).
- Runs per arm: `ceil(2 (1.959964 + 0.841621)^2 SD^2 / 0.15^2)`. Budget: 2n runs per task at the REPORT's mean cost of
  the task's difficulty ($0.091526, $0.133116, $0.218378), plus `ceil(2n / 26)` judge calls per task at $0.145086. At
  n 4 this gives the REPORT's $12.13.
- G's case: `judge/bug-fix/region-price-cache.verdict.txt` (G is the judge's letter B there) and
  `owner/grades-bug-fix.txt`.
