# Kickoff for the next session

[Back to the backlog index](../BACKLOG.md)

The forty-first batch (Skills Bench issue 2, engine follow-ups, in paureis/skills-bench; release v0.27.5 here) is
done. The next item, agreed by the owner on 2026-12-09, is what paureis/skills-bench issue 12 left, with Unslop as
the design guide. Start it in a new session that has both repositories (paureis/pau-skills and paureis/skills-bench). Read
"Things that bit the forty-first batch" (`docs/backlog/things-that-bit/batch-41.md`) and the fortieth's first, and
run every slice's plan check before the first builder starts.

The owner starts the batch with this message:

```text
You are the orchestrator for the forty-second batch: what paureis/skills-bench issue 12 left (app polish), with every
comment on the issue. The work happens in paureis/skills-bench; the batch is recorded in paureis/pau-skills. Do not
build it yourself; run the roster in .claude/agents/ (eng-lead, builder, reviewer) and integrate the work. Type
/lean-subagent-dev first.

First, run this and tell me both values before anything else:
  echo "depth=$CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH autocompact=$CLAUDE_AUTOCOMPACT_PCT_OVERRIDE"
They should read 3 and 40. If they do not, say so and carry on: you then start every builder, reviewer and plan
check yourself.

Then read these in full:
1. In skills-bench: CLAUDE.md, README.md, app/ and its docs, and issue 12 with all its comments
   (gh api repos/paureis/skills-bench/issues/12 and .../issues/12/comments).
2. In pau-skills: CLAUDE.md, docs/backlog/skills-bench-issue-12.md, docs/backlog/skills-bench-issue-2.md,
   docs/backlog/how-to-run-a-batch.md ("With the roster"), and docs/backlog/things-that-bit/batch-40.md and
   batch-41.md.
3. Unslop (https://github.com/heydamir/unslop): add it read-only with add_repo and clone it. It is CC BY 4.0: anything
   taken from it is credited in NOTICE. Use it as the design guide toward the quality bar of T3 Code, the Codex
   desktop app and the Claude desktop app: a calm, professional, customizable and modular app, not decoration.

Before any brief:
- Settle with me which issue 12 items go in this batch, and what "customizable and modular" means for the app (for
  example density, themes, which panels show), and ask me anything only I can decide.
- Run git fetch origin main in both clones first; a clone can be shallow and its origin/main stale.
- Read the base commit before you write it into a brief, and push the working branch at it before dispatch.
- A worktree builder cannot run git on another clone: stage any file it needs from pau-skills or Unslop in its
  scratch folder yourself.

How to work (the lean-subagent-dev way):
- A read-only plan check of each brief that builds the slice in a clone and tries mutations of its own.
- One builder per slice in its own worktree; the builder commits in small steps and never pushes. You push each
  builder's branch as soon as it reports, and check git log on both the harness branch and the brief's branch.
- A fresh reviewer per slice and per fix round, with mutations of its own aimed at weak spots, until a round finds
  nothing that must or should be fixed. If a slice passes five rounds, set the bar to MUST only and list what is
  left as known limits.
- Run the new-user tester and the WCAG audit on the merge of the earlier waves, before the last wave, so their
  findings are slices of their own.
- Commits, merge commits included, carry the harness's two attribution trailers.

Rules that matter most:
- Node 20+ standard library only, no dependencies. No test reaches a real agent (claude, codex) or the network.
- Run every test and mutant under NODE_OPTIONS=--max-old-space-size=2048, and browser tests with
  NODE_PATH=/opt/node-tools/node_modules. Run the full suite on every real merge before pushing it, and once with a
  long TMPDIR before the pull request.
- Prove every new test with bash <pau-skills>/skills/verification/mutation-test/mutate.sh (it prints RESULT: CAUGHT).
- No em or en dashes, plain English. No tracked file over 20,000 bytes (app/ui/shell.js and engine/ENGINE.md are
  close to the limit).
- vendor/ and results/ are never edited.
- Every brief names the builder's own scratch folder under /tmp. A refused tool call is reported, never resent in
  another form; making the same edit with the Edit or Write tool after a refused shell edit is allowed and reported.

When the pull request is open in skills-bench, tell me in plain words what changed, what the reviews found, and
anything I need to decide, with screenshots before and after. When CI is green on Ubuntu, macOS and Windows and every
review is clean, merge it yourself. After the merge: close the items it finished (issue 12, or comment what is left),
add docs/backlog/skills-bench-issue-12-<n>.md and docs/backlog/things-that-bit/batch-42.md in pau-skills, update
docs/BACKLOG.md (it is near its size limit: move the oldest Order lines to a file of their own first) and
docs/backlog/done.md, and write the next kickoff here.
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
