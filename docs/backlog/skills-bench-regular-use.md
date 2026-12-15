# Skills Bench for regular use

[Back to the backlog index](../BACKLOG.md)

**Skills Bench for regular use** (Order items 51 to 53; asked by the owner on 2026-12-12). The owner wants to use
Skills Bench often, even for fun: try a skill, on a model and a kind of task, and see what it really changes. Today the
tool is built and tested, but it has not yet produced a result anyone can trust:

- The only committed round is the pilot (`results/2026-11-28-5fd5/`, on the old runner). Every one of its 72 runs
  passed, and 16 of its 20 arms had no spread at all (FINDINGS.md, section 4), so no difference could show.
- The engine (`engine.mjs`) has never run a real round. Its plan for the whole registry is about $22.80.
- Tasks belong to one skill each (`registry.json`, `tasks/tdd`, `tasks/bug-fix`). A skill without its own tasks
  folder cannot be tried, and two skills are never tried on the same work.
- Codex has adapter checks, not an experiment.

## Decisions to settle first (in item 51's session)

1. **Comparing skills.** Decision 39 and both repositories say Skills Bench never ranks one skill against another,
   and "no skill against skill comparison anywhere" (Q46). The owner now wants to see "what really has the best
   effects". Options: (a) keep the rule, and show each skill's own with-minus-without side by side by model and task,
   with no order and no winner; (b) allow a ranking, with its own error bars and a note on what it cannot say; (c)
   something in between. This changes item 53, the README and the CLAUDE.md of skills-bench.
2. **Money.** Calibration rounds and the first real round cost real money. The owner sets a cap for each.
3. **Models.** Which ones to cover first (for example `claude-sonnet-5-5`, `claude-opus-5-5`, `claude-haiku-5-5`,
   and codex `gpt-6-sol`, the one model whose newest adapter check passed).
4. **Skills.** Which skills to try first, beyond `tdd` and `bug-fix`.

Settled by the owner on 2026-12-15, in item 51's session: (1) the middle way: skills that ran on the same shared tasks
and model sit side by side, and a pairwise A minus B interval shows only when both ran on the same tasks and model; no
order and no winner (item 53's work). (2) $50 for item 51's calibration. (3) Item 51 calibrated on
`claude-sonnet-5-5` only; `claude-opus-5-5`, `claude-haiku-5-5` and codex `gpt-6-sol` come in item 52. (4) `tdd` and
`bug-fix` on their own tasks, and `lazy-senior` on the shared pool.

## 51. A task set with spread

Harder tasks, calibrated, so a round can tell a skill that helps from one that does not.

- Start from FINDINGS.md section 12, items 1 to 4 (ceiling, skill start rate, a red-then-green process check for
  `tdd`, the refused tools) and section 4's task design rules: a required check some runs fail, hidden tests on edge
  cases a careless run misses, and for `bug-fix` a bug whose cause is not where the symptom points.
- Fix or replace the six tasks that gave every run the same score.
- Add a shared task pool: general tasks in several languages (Python, Go, Rust, JavaScript, shell), each with its own
  grader, that any skill in the registry can be tried on. The registry format gets a way to point a skill at the pool.
- Calibrate: one small paid round (3 runs per arm, as FINDINGS section 11 says) on the new tasks, without skills
  first. Keep a task when its "without" arm has spread (a pass rate well inside 0 and 1, or a score SD clearly above
  0); fix or drop the rest. Record the measured SD.
- Done when: at least 8 tasks per skill and 8 shared tasks have measured spread, the calibration round's numbers are
  committed, and the plan for item 52 is sized from that SD, not from the pilot's.
- Result (2026-12-15, skills-bench pull request 19): 11 of the 24 tasks have spread (5 tdd, 5 bug-fix, 1 pool), so the
  first condition is not met. The SDs and the item 52 sizing are committed in skills-bench `calibration/2026-12-15/`.
  The owner chose to ship and carry the 13 flat tasks to item 54.

## 52. The first real round on the engine

- Run `engine.mjs` on the item 51 tasks, at the size its SD gives, within the owner's cap, on the models from
  decision 3.
- Commit it under `results/` with its REPORT.md, and update README "Results so far" and FINDINGS.md (or a new
  findings file).
- Done when: a committed engine round exists whose report says, per skill and per model, whether the difference can
  be told from zero, with the error bars.

## 53. Easy to use for fun

- In the app: add a skill (a folder or a git URL) and try it on the shared pool in a few clicks, pick a model, and
  see the estimate before paying.
- A view across models and tasks for one skill, and, as decision 1 settles, across skills.
- A short "try a skill" guide in the README.
- Done when: the owner can go from "I found a skill" to a result in one sitting, with no editing of JSON.

## 54. Spread for the flat tasks

Item 51 left 13 of its 24 tasks with no spread on `claude-sonnet-5-5` without a skill (skills-bench
`calibration/2026-12-15/README.md`): tdd `booking-refunds`, `page-window`, `promo-codes`; bug-fix `cabin-cleaning-fee`,
`prune-keeps-too-few`, `stock-count-short` (never passes); the pool's `export-dates` and six tasks every run scores 1.

- Harden or replace them. A second place named in the project's README did not work on the pool: the model reads it.
  A rule the prompt states that a hasty run misses did work for tdd.
- Recheck without the skill, with the measured prices, and update the calibration SDs.
- Done when: at least 8 tasks per skill and 8 shared tasks have measured spread.
