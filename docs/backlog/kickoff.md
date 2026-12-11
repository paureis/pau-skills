# Kickoff for the next session

[Back to the backlog index](../BACKLOG.md)

The forty-second batch (what Skills Bench issue 12 left, with Unslop, in paureis/skills-bench pull request 16; no
release here) is done. The next item is Order item 49: `skill-eval-triggers-count.mjs` rounds cost with
`Math.round(x * 1e6)`, not exactly half up. It is small, so run it the fast way ("Keeping a batch fast" in
`docs/backlog/how-to-run-a-batch.md`). Start it in a new session that has both repositories, because the script is
vendored in paureis/skills-bench. Read "Things that bit the forty-second batch"
(`docs/backlog/things-that-bit/batch-42.md`) first.

The owner starts the batch with this message:

```text
You are the orchestrator for the forty-third batch: Order item 49 in docs/BACKLOG.md. skill-eval-triggers-count.mjs
rounds a run's cost with Math.round(total_cost_usd * 1e6), which is not exactly half up for some decimals (for
example 0.0001245 * 1e6 is 124.49999999999999, so it rounds to 124, not 125).
The batch is recorded in paureis/pau-skills. Do not build it yourself; use the roster in .claude/agents/ (builder,
reviewer). Type /lean-subagent-dev first, with a tight budget.

First, run this and tell me both values before anything else:
  echo "depth=$CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH autocompact=$CLAUDE_AUTOCOMPACT_PCT_OVERRIDE"

Then read: CLAUDE.md; docs/ADDING-A-SKILL.md step 8; docs/backlog/how-to-run-a-batch.md, its end section "Keeping a
batch fast" above all; and docs/backlog/things-that-bit/batch-42.md. Run git fetch origin main in both clones first.

The fast way:
- Do the plan check yourself, against the code, in a few minutes. Check whether skill-eval-core.mjs or other
  skill-eval scripts round money the same way.
- Start one builder in a worktree, test first. It proves the new test with
  skills/verification/mutation-test/mutate.sh (RESULT: CAUGHT), runs targeted tests while working and the four
  checks in CLAUDE.md once at the end. It commits and never pushes.
- Run one fresh reviewer, then one fix round for MUST and SHOULD findings only. COULD findings go in the pull request
  as known limits. Do not start a second review unless the fix round touched new code paths.
- Read "# fail" from test logs, never the exit code of a pipe.

Then:
- Integrate: bump skill-eval and the pau-skills bundle in marketplace.json, add a CHANGELOG line and
  docs/releases/v<bundle>.md, run the four checks, push and open the pull request. Merge it yourself when CI is green.
- In paureis/skills-bench, update vendor/skill-eval as vendor/skill-eval/SOURCE.md says, in its own small pull
  request, once the pau-skills one is merged.
- After the merge, send me the skill-eval zip (step 10 of how-to-run-a-batch). Mark item 49 done in docs/BACKLOG.md
  and docs/backlog/done.md, add docs/backlog/things-that-bit/batch-43.md only if something bit, and write the next
  kickoff here: Order item 50, or tell me the backlog is empty.

Rules: Node 20+ standard library only; no em or en dashes; plain English; no tracked file over 20,000 bytes. Commits,
merge commits included, carry the harness's two attribution trailers.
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
