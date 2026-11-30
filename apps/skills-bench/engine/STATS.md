# How a Skills Bench engine experiment is analysed

The engine reads one experiment folder, `<runs>/<experiment id>/`, and works out, for each skill on its own, how the
runs with the skill differ from the runs without it, with error bars. The code is in `apps/skills-bench/engine/`:
`results.mjs` reads and checks the folder (`readExperiment`), `summary.mjs` works out the numbers
(`summarizeExperiment`), and `report.mjs` writes the Markdown report (`renderExperimentReport`). The statistics
themselves come from the pilot's `apps/skills-bench/lib/analysis/stats.mjs`, unchanged; `apps/skills-bench/ANALYSIS.md`
describes the pilot's round analysis, which this one follows except where this file says otherwise. The tests are
`tests/skills-bench-engine-stats.test.mjs` and `tests/skills-bench-engine-report.test.mjs`, on hand-written experiments
in `tests/fixtures/skills-bench/engine/runs/`.

## One skill at a time

Results show a task's outcome with a skill against without it, with error bars, never one skill against another
(docs/backlog/decisions.md, decision 39). So:

- Every number sits under `skills.<name>` in the summary and is worked out from that skill's runs alone. There is no
  overall figure, no ranking and no interval pooled over two skills; the spread for the plan is pooled within one skill.
  Outside `skills` the summary holds only the experiment's own settings (copied from experiment.json), the level and
  the problems.
- The report has one section per skill, in name order (by code unit, not by locale), so the order never depends on the
  results. No table row holds two skills.

## What is read, and what is left out

- `experiment.json` must have format `skills-bench-experiment/1`, an id of `<yyyy-mm-dd>` or `<yyyy-mm-dd>-<n>`, an `n`
  of 1 or more, whole micro-dollars in `capMicros`, `estimateMicros`, `spentMicros` and in `priceMicros` for simple,
  medium and complex, a `skills` object keyed by skill name, and a tasks list in which every task has usable skill and
  task names, a difficulty of simple, medium or complex, and appears once. Without that the read stops.
- Each `<skill>/<task>/<arm>/<n>/result.json` is left out and listed under Problems when its format is not
  `skills-bench-engine-run/1`; its experiment is not the id in experiment.json; its skill, task, arm or n is not the
  one its folder says; its difficulty is not the one experiment.json gives that task; its money is not whole
  micro-dollars (`costMicros` may be null only when `finished` is false; `hardStopMicros` may be null only when there
  is a cost; and `chargedMicros` must be `costMicros`, or `hardStopMicros` when there is no cost); its seconds are not 0 or more (null only when `finished` is false); or its
  grade is neither null nor an object with `pass` true or false, `score` and `outcomeScore` from 0 to 1 and a list of
  checks (each with a name, a kind, `required` and `pass`).
- A folder under a task that is not `with` or `without` is listed and left out: the arms are with and without only. A
  task folder that experiment.json does not list, and a run folder that is not a run number or holds no result.json,
  are listed and left out too.
- `transcript.jsonl`, `changes.diff` and `files/` are never read.

## Dropouts

A run whose grade is null is a dropout. It counts in runs, cost and seconds, and never in pass rate, mean score or
mean outcome score. An arm with fewer than 2 graded runs gets no interval and the flag "fewer than 2 graded runs".

## Per task and arm

Runs, graded runs, dropouts, pass rate (passes over graded runs), mean score, mean outcome score, the skill start rate
(runs where the skill started over the runs whose `skillStarted` is true or false, dropouts included), mean denials
(over the runs that record a whole number), cost per run (mean and max over the runs whose `costMicros` is not null),
the charged total (the sum of `chargedMicros` over every run, so a run with no cost counts at its hard stop) and
seconds per run (mean and max over the runs that have a value).

Money is in whole micro-dollars. Sums stay whole; a mean cost is rounded up once, when it is reported.

## With minus without, per task

- **Score and outcome score: Welch t interval.** The difference in means, with the standard error
  `sqrt(s1^2 / n1 + s2^2 / n2)` and the Welch-Satterthwaite degrees of freedom, which are usually fractional. When
  neither arm has any spread the interval is the point itself, flagged "no spread". Sources: B. L. Welch (1947),
  "The generalization of Student's problem when several different population variances are involved", Biometrika
  34:28-35; F. E. Satterthwaite (1946), Biometrics Bulletin 2:110-114.
- **Pass rate: Newcombe hybrid score interval**, built from the Wilson interval of each arm. It has no df. As in the
  pilot, there is no interval when an arm has fewer than 2 graded runs. Sources: R. G. Newcombe (1998), "Interval
  estimation for the difference between independent proportions: comparison of eleven methods", Statistics in
  Medicine 17:873-890, method 10; E. B. Wilson (1927), "Probable inference, the law of succession, and statistical
  inference", Journal of the American Statistical Association 22:209-212.

In the summary a Welch or Newcombe interval holds its point as `diff`; a paired interval holds it as `mean`. Each has
`lo`, `hi` and `flag`, and all but Newcombe have `df`, so an app can draw each one as an error bar.

## Per skill, and per skill and difficulty

The unit is the task, not the run. For each task with graded runs in both arms, the difference is the mean with minus
the mean without, for score and for outcome score. The skill's difference is the mean of those k differences, with a
Student t interval on k - 1 degrees of freedom (`mean +- t * sd / sqrt(k)`). A task with no graded run in one arm
drops out of k. When the sd of the differences is below 1e-12 the interval is the point itself, flagged "no spread",
so float noise (0.7 - 0.4 against 0.5 - 0.2) does not pass for a real interval. Source: Student (1908), "The probable
error of a mean", Biometrika 6:1-25.

Per difficulty it is the same over that difficulty's tasks. With 1 task there is no paired interval: the summary keeps
that task's Welch interval under `welch`, for score and for outcome, with the flag "one task: no paired interval, its
Welch interval is shown". With 0 tasks the flag is "no task with both arms".

## Skill start rate

For each skill, the with arm's start rate is a result of its own: the with runs where the skill started over the with
runs whose `skillStarted` is true or false, dropouts included. Under 0.5 it carries the flag "the with arm started the
skill in fewer than half its runs, so the difference says little about the skill's method". A run that does not say
(null) is not counted.

## Plan for a full round

Per skill, as in ANALYSIS.md "Recommendation for a full round", without the judge part:

- **Spread**: the pooled within-arm standard deviation of score over that skill's with and without arms with 2 or more
  graded runs: `sqrt(sum((n - 1) s^2) / sum(n - 1))`.
- **Runs per arm**: `n = ceil(2 (z_{1 - alpha/2} + z_power)^2 sd^2 / delta^2)` at alpha 0.05 and power 0.8, never
  fewer than 2. `delta` is 0.15 unless the caller gives another. Source: S. Chow, J. Shao and H. Wang (2008), Sample
  Size Calculations in Clinical Research, 2nd edition, section 3.2.
- **Budget**: the skill's tasks in experiment.json, 2n runs each, at experiment.json's `priceMicros` for the task's
  difficulty. Whole micro-dollars times whole runs, so nothing is rounded.

## Quantiles

The normal and Student t quantiles are those of `stats.mjs`, with the sources ANALYSIS.md "Quantiles" gives:
P. J. Acklam's approximation, checked against M. Abramowitz and I. A. Stegun (1964), Handbook of Mathematical Functions,
chapter 26; and the incomplete beta function of W. H. Press and others, Numerical Recipes, sections 6.1 and 6.4,
checked against the NIST/SEMATECH e-Handbook of Statistical Methods, table 1.3.6.7.2.

## Limits

- With few runs per arm the Welch df are small and the intervals wide; per difficulty, on df 1, wider still.
- The paired difference treats the tasks as a sample of tasks; a handful of tasks per skill is a small sample.
- No correction is made for the number of intervals in the report. Read a single interval that excludes 0 among many
  with care.
