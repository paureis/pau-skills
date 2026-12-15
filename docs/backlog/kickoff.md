# Kickoff for the next session

[Back to the backlog index](../BACKLOG.md)

The forty-fifth batch (Order item 51, Skills Bench for regular use, part 1: a task set with spread, in
paureis/skills-bench) is done (skills-bench pull request 19, no release). The next item is Order item 52, the second part: the first real round on the engine,
sized from item 51's spread. Start it in a new session that has both repositories, because the batch is recorded here
and the round lands in paureis/skills-bench.

Where item 51 left things:
- The 24 tasks (8 for `tdd`, 8 for `bug-fix`, 8 shared) are in skills-bench `tasks/set-2/` and `tasks/shared/`.
- Item 51 calibrated on `claude-sonnet-5-5` only: the owner chose Sonnet only, at a $50 cap. `claude-opus-5-5`,
  `claude-haiku-5-5` and codex `gpt-6-sol` come in item 52.
- The skills are pinned: `tdd` and `bug-fix` at pau-skills `de5b8afc`, `lazy-senior` at `ce5894fa`. The owner decides
  before item 52 whether to move the pins.
- Runs use `--auth login-empty-home`, so skills installed on the machine never reach the without arm
  ([batch-45.md](things-that-bit/batch-45.md), "Calibration").
- Size from the calibration SD (skills-bench `calibration/2026-12-15/README.md`): pooled score SD 0.103 for tdd,
  0.066 for bug-fix and 0.024 for the pool, so 8, 4 and 2 runs per arm (n 4 for the pool is safer) to tell a 0.15
  difference from zero. On `claude-sonnet-5-5` that is about $28 to $31 per model at the measured cost per run ($0.15
  tdd, $0.07 bug-fix, $0.10 pool), before the with arm's cost of loading the skill. The other three models have no
  measured cost or SD: run `adapter-check`, or a small without-only round, for each first.
- The `engine.json` prices are two to three times the measured cost per run. Lower them, or the plan is refused under
  a cap that would cover the real cost.
- 11 of the 24 tasks have spread; the 13 flat ones are Order item 54. A task flat without the skill can still move
  with it, unless every run already scores 1 (six pool tasks).

The owner starts the batch with this message:

```text
You are the orchestrator for the forty-sixth batch: Order item 52 in docs/BACKLOG.md, Skills Bench for regular use,
part 2: the first real round on the engine, sized from item 51's spread. The round lands in paureis/skills-bench; the
batch is recorded in paureis/pau-skills. Do not build it yourself; use the roster in .claude/agents/ (eng-lead,
builder, reviewer).

First, run this and tell me both values before anything else:
  echo "depth=$CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH autocompact=$CLAUDE_AUTOCOMPACT_PCT_OVERRIDE"

Then read: CLAUDE.md in both repositories; docs/backlog/skills-bench-regular-use.md (all of it);
docs/backlog/kickoff.md (the part above this message); docs/backlog/how-to-run-a-batch.md, its end section "Keeping
a batch fast" above all; docs/backlog/things-that-bit/batch-45.md; in skills-bench, README.md, FINDINGS.md section 14,
calibration/2026-12-15/README.md, engine/ENGINE.md, engine/REGISTRY.md and tasks/shared/README.md. Run git
fetch origin main in both clones first. Start every agent from a session whose working folder is inside the
skills-bench clone: the builder's worktree fails outside it.

Before any plan, settle these with me in one message, each with your recommendation:
- the pins: keep tdd and bug-fix at pau-skills de5b8afc and lazy-senior at ce5894fa, or move them;
- the money cap for this round;
- the models: claude-sonnet-5-5, claude-opus-5-5, claude-haiku-5-5 and codex gpt-6-sol, and which to drop if the cap
  cannot cover all four at the size the calibration SD gives.

Then:
- Run engine.mjs plan first, for each model, with --auth login-empty-home for claude, and show me the runs per arm,
  the cost and the cap before any paid run. Item 51 calibrated on Sonnet only: say what that SD means for the other
  models, and whether a model needs its own small check first.
- The round costs real money and needs a logged-in claude and codex (or API keys). Before it, tell me where it will
  run, and if it must run on my computer, give me the exact plan and run commands and the cap.
- Keep load low: start few agents at once while graders run, so Go and other slow grades do not time out.
- Done when: a committed engine round exists under results/ with its REPORT.md, whose report says, per skill and per
  model, whether the difference can be told from zero, with the error bars; README "Results so far" and FINDINGS.md
  (or a new findings file) are updated.

Then push and open the pull request in paureis/skills-bench, and merge it yourself when CI is green. In
paureis/pau-skills, mark item 52 done, add docs/backlog/things-that-bit/batch-46.md only if something bit, and write
the kickoff for item 53 in docs/backlog/kickoff.md. Bump versions only if a pau-skills plugin changed.

Rules: Node 20+ standard library only; no em or en dashes; plain English; no tracked file over 20,000 bytes; tasks in
any language, never assume JavaScript. Commits, merge commits included, carry the harness's two attribution trailers.
```

## The fifth batch's kickoff, as a template

A batch kickoff names the items, the decisions to settle first, and the rules that matter most. For a later batch,
change the item list and the decision paragraph; the rest stays.

```text
You are the orchestrator for the fifth batch of work in this repository: N8 overnight-run, N9
engineering-principles, and the small items P1.6, P1.7 and P1.8. Do not build the skills yourself; run builder
subagents and integrate their work.

Before anything else, read these in full:
1. CLAUDE.md and docs/ADDING-A-SKILL.md (the repository rules, including step 2 and step 8's bump-listing command).
2. docs/BACKLOG.md, especially decision 7 (docs/backlog/decisions-1-to-21.md), "Policy since P0.5" under "Context budget" (docs/backlog/context-budget.md), items N8, N9, P1.6, P1.7 and
   P1.8 (all of each; N8 and N9 in docs/backlog/n-new-skills.md, the P1 items in docs/backlog/p1-small-tooling.md), "How to work an item", "How to run a batch" in docs/backlog/how-to-run-a-batch.md (all 10 steps and every list of things that bit
   earlier batches in docs/backlog/things-that-bit/, the fourth batch's included) and "Order".
3. skills/agent-orchestration/lean-subagent-dev/SKILL.md and its BRIEF-TEMPLATE.md and TRIAGE.md. Work that way for
   the whole session. The usage budget is generous: same model for every subagent, a read-only plan check of every
   brief before any builder starts, a fresh reviewer per item, and a cold run (headless, empty HOME) for any item that
   changes how a skill behaves when it runs.

First, before any brief: the two new skills do not fit the description budget. All descriptions total 11,594 of the
12,000 characters `tests/context-budget.test.mjs` allows, and two new ones at 250 to 350 characters each would pass
it. Ask me to choose: raise MAX_TOTAL (to 13,000, since SLASH_COMMAND_TOOL_CHAR_BUDGET is 80000 on every computer
and in the cloud environment), or trim existing descriptions to make room, and say which you recommend.

The batch, one builder each, each in its own git worktree, with disjoint files:
- N8 overnight-run (new skill, agent-orchestration, with log.mjs and its tests). It runs unattended and launches
  headless runs, so settle in the plan check that it joins CONFIRM_LIST, and keep tests/confirm-step.test.mjs, the
  README and which-skill in step;
- N9 engineering-principles (new skill, planning: an index in SKILL.md and PRINCIPLES.md; read only, so it stays off
  the confirm list unless the plan check finds otherwise);
- P1.6, P1.7 and P1.8 as a small third builder: audit.mjs sees short CLAUDE.md bullets and synced skills (both copies,
  tests first), mutate.sh and Python bytecode, and the evaluator's evidence line.
You own README (skill badge 34 to 36), CHANGELOG, marketplace.json versions, NOTICE, ORIGINS, which-skill,
tests/standalone.test.mjs, the confirm-list test and docs/BACKLOG.md and docs/backlog/.

Rules that matter most:
- Every skill works on its own; no em or en dashes; plain English; Node standard library only.
- Descriptions stay at most 400 characters each and within the total you and I settle, with no angle-bracket tag;
  quote only phrases that ask for the work.
- Builders commit and never push. You push the working branch and open the PR. Never merge it yourself unless I say
  so.
- Watch CI on macOS as well as Linux, and the validate job.

When the PR is open, tell me in plain words what changed, what the reviews and cold runs found, and anything I need
to decide. After I merge it, run `node scripts/pack-skills.mjs --since <main before the batch>` on main and send me
the changed skills' zips together in one bundle zip (a folder of per-skill zips plus HOW-TO-UPLOAD.txt), say which
replace a skill I have and which are new, mark the items done in docs/BACKLOG.md and docs/backlog/, and update the skill count on my
profile README in paureis/paureis. If any hook changed, bump pau-skills-hooks and give me the update commands.
```
