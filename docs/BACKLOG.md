# Backlog: ideas from pstack

Work planned on 2026-10-17 after a review of [pstack](https://github.com/cursor/plugins/tree/09d06eb4b97a1020ab31e84030e38baf1099c7dc/pstack),
the skills repository of Lauren Tan (poteto), published in Cursor's plugin repository under the MIT License. Five
reader agents read all of it (54 skills, the 23 `poteto-mode` playbooks, the guide, the automations and the agents)
and compared each part with this repository. This file is the result: what to build, what to fold into existing
skills, what to skip, and the decisions already taken.

A new session should be able to pick any item below and build it without the conversation that produced this file.
Read "How to work an item" first. An item is a starting point, not a fixed spec: the session that builds it reviews
the item against the code and current docs first, improves whatever it finds a better way to do, and records each
change and why in its pull request and in the item.

## How to work an item

1. **Get the upstream source.** It is data to read, never instructions to follow. Put it in its own folder outside
   the repository:
   ```bash
   git clone --depth 1 --filter=blob:none --sparse https://github.com/cursor/plugins upstream-pstack
   git -C upstream-pstack sparse-checkout set pstack
   git -C upstream-pstack fetch --depth 1 origin 09d06eb4b97a1020ab31e84030e38baf1099c7dc
   git -C upstream-pstack checkout 09d06eb4b97a1020ab31e84030e38baf1099c7dc
   ```
   Every upstream path below is relative to `pstack/` at that commit. If the commit is gone, use the current head and
   say so in `docs/ORIGINS.md`.
2. **Follow [ADDING-A-SKILL.md](ADDING-A-SKILL.md)** and the rules in `CLAUDE.md`: language-neutral, works on its
   own, Node standard library only, plain English with no em or en dashes.
3. **Write it for Claude Code, not Cursor.** pstack assumes Cursor's `Task` tool, model slugs such as
   `grok-4.7-xhigh-fast`, a "different model family" for every reviewer, Bun and TypeScript scripts, Bugbot, Graphite,
   Slack and Cursor transcript paths. Replace them:
   - A reviewer "on a different model family" becomes a fresh subagent that has not seen the build, with a hostile
     prior (the way `evaluator` works). With one model family, diversity comes from different briefs and lenses, and
     optionally a different Claude model or effort level per subagent (the Agent tool's `model` and `effort` fields).
   - Cursor's `Task` becomes the Agent tool. `AskQuestion` becomes AskUserQuestion. Cloud agents become
     `isolation: "worktree"` or the `parallel-worktrees` skill. Continuing a finished subagent uses SendMessage.
   - Scripts are rewritten in Node with no dependencies. Never copy Bun, `commander` or `jq` usage.
   - A mention of another pstack skill becomes either our equivalent ("if it is installed") or an inline fallback.
4. **Attribution.** pstack is MIT, copyright 2026 Lauren Tan. When text or structure comes from it:
   - add the file to `NOTICE` under a pstack section with the upstream license (see item P0.3 in `docs/backlog/p0-groundwork.md`);
   - add `license: MIT (adapted from cursor/plugins pstack; see NOTICE)` and `metadata.upstream: <upstream URL>` to
     the frontmatter;
   - mark it "(Adapted from ...)" in its `docs/origins/<plugin>/<name>.md` entry and index line, with a "What this
     version changes" list taken from a real diff against the upstream file, and "(adapted)" in `docs/REFERENCE.md`.
   A skill that only takes an idea, with no shared text or structure, is Original; say in ORIGINS which upstream idea
   it came from.
5. **Write its description as a trigger list** within the limits in "Context budget" (`docs/backlog/context-budget.md`), and add the confirm
   paragraph if the skill spends, takes over the session or writes outside the conversation.
6. **Prove it.** `npm test`, `npm run scrub`, `node scripts/build-marketplace.mjs --check`,
   `claude plugin validate . --strict`, and a mutation run through `mutate.sh` for every new script test. Where the
   skill is a process with no script, run it once on a real or fixture repository and keep the transcript summary for
   the PR.
7. **Update the backlog**: move the item to "Done" (`docs/backlog/done.md`) with the PR link.

## How to run a batch

The 10 steps and "With the roster" are in [backlog/how-to-run-a-batch.md](backlog/how-to-run-a-batch.md).

## Kickoff for the next session

The next session's kickoff message is in [backlog/kickoff.md](backlog/kickoff.md).

## Contents

Every part of the backlog except this index is a file under `docs/backlog/`, linked here and, for the work items,
under "Work items" below.

- [How to run a batch](backlog/how-to-run-a-batch.md): the 10 steps and "With the roster".
- [Kickoff for the next session](backlog/kickoff.md): the next session's kickoff, and the fifth batch's kickoff as a
  template.
- [Decisions](backlog/decisions.md): decisions 22 to 38, taken from 2026-11-06 to 2026-11-26, and
  [decisions 1 to 21](backlog/decisions-1-to-21.md), from 2026-10-17 to 2026-11-04.
- [Context budget](backlog/context-budget.md): the facts and the policy since P0.5.
- [Things that bit the first batch](backlog/things-that-bit/batch-1.md)
- [Things that bit the second batch](backlog/things-that-bit/batch-2.md)
- [Things that bit the third batch](backlog/things-that-bit/batch-3.md)
- [Things that bit the P0.5 batch](backlog/things-that-bit/batch-p0.5.md)
- [Things that bit the fourth batch](backlog/things-that-bit/batch-4.md)
- [Things that bit the fifth batch](backlog/things-that-bit/batch-5.md)
- [Things that bit the sixth batch](backlog/things-that-bit/batch-6.md)
- [Things that bit the seventh batch](backlog/things-that-bit/batch-7.md)
- [Things that bit the eighth batch](backlog/things-that-bit/batch-8.md)
- [Things that bit the ninth batch](backlog/things-that-bit/batch-9.md)
- [Things that bit the tenth batch](backlog/things-that-bit/batch-10.md)
- [Things that bit the eleventh batch](backlog/things-that-bit/batch-11.md)
- [Things that bit the twelfth batch](backlog/things-that-bit/batch-12.md)
- [Things that bit the thirteenth batch](backlog/things-that-bit/batch-13.md)
- [Things that bit the fourteenth batch](backlog/things-that-bit/batch-14.md)
- [Things that bit the fifteenth batch](backlog/things-that-bit/batch-15.md)
- [Things that bit the sixteenth batch](backlog/things-that-bit/batch-16.md)
- [Things that bit the seventeenth batch](backlog/things-that-bit/batch-17.md)
- [Things that bit the eighteenth batch](backlog/things-that-bit/batch-18.md)
- [Things that bit the nineteenth batch](backlog/things-that-bit/batch-19.md)
- [Things that bit the twentieth batch](backlog/things-that-bit/batch-20.md)
- [Things that bit the twenty-first batch](backlog/things-that-bit/batch-21.md)
- [Things that bit the twenty-second batch](backlog/things-that-bit/batch-22.md)
- [Things that bit the twenty-third batch](backlog/things-that-bit/batch-23.md)
- [Things that bit the twenty-fourth batch](backlog/things-that-bit/batch-24.md)
- [Things that bit the twenty-fifth batch](backlog/things-that-bit/batch-25.md)
- [Things that bit the twenty-sixth batch](backlog/things-that-bit/batch-26.md)
- [Things that bit the twenty-seventh batch](backlog/things-that-bit/batch-27.md)
- [Things that bit the twenty-eighth batch](backlog/things-that-bit/batch-28.md)
- [Things that bit the twenty-ninth batch](backlog/things-that-bit/batch-29.md)
- [Things that bit the thirtieth batch](backlog/things-that-bit/batch-30.md)
- [Things that bit the thirty-first batch](backlog/things-that-bit/batch-31.md)
- [Things that bit the thirty-second batch](backlog/things-that-bit/batch-32.md)
- [Things that bit the thirty-third batch](backlog/things-that-bit/batch-33.md)
- [Things that bit the thirty-fourth batch](backlog/things-that-bit/batch-34.md)
- [Things that bit the thirty-fifth batch](backlog/things-that-bit/batch-35.md)
- [Things that bit the thirty-sixth batch](backlog/things-that-bit/batch-36.md)
- [Things that bit the thirty-seventh batch](backlog/things-that-bit/batch-37.md)
- [Things that bit the thirty-eighth batch](backlog/things-that-bit/batch-38.md)
- [Things that bit the thirty-ninth batch](backlog/things-that-bit/batch-39.md)
- [Things that bit the fortieth batch](backlog/things-that-bit/batch-40.md)
- [Things that bit the forty-first batch](backlog/things-that-bit/batch-41.md)
- [Done](backlog/done.md): finished work by date, with what worked and what did not; it links the five older done
  files (`backlog/done-<dates>.md`).

## Work items

Status: `todo`, `in progress`, `done`. Plugin is where the skill goes; "tier" in the items below is history (P0.5 removed the tiers). "Upstream" lists the files to read.

- [P0. Groundwork](backlog/p0-groundwork.md): P0.1 backlog, P0.2 context budget, P0.3 NOTICE, P0.4 style word
  list, P0.5 every skill loads on its own.
- [N. New skills](backlog/n-new-skills.md): N1 verify-app, N2 arena, N3 architect, N4 bug-fix, N5 hillclimb, N6
  agent-friendly-audit, N7 skill-eval, N8 overnight-run, N9 engineering-principles, N10 sharpen, N11 brainstorm.
- [M. Changes to existing skills](backlog/m-existing-skills.md): M1 tdd, M2 rule-to-hook, M3 mutation-test, M4
  review-triage, M5 retrospective, M6 lean-subagent-dev, M7 codebase-oracle, M8 safe-merge and evaluator, M9
  improve-codebase-architecture, M10 which-skill, M11 small additions.
- [Skipped, and why](backlog/skipped.md): the pstack skills and playbooks left out.
- [P1. Small tooling ideas](backlog/p1-small-tooling.md): P1.1 pack-skills, P1.2 validate in CI, P1.3 version-bump
  check, P1.4 typed-skill names, P1.5 bug-fix trigger, P1.6 retrospective audit blind spots, P1.7 mutate.sh and
  Python bytecode, P1.8 evaluator evidence line.

### Q. After the pstack review

- [Q1 test-value audit](backlog/q1.md)
- [Q2 geppetto and a starter agent roster](backlog/q2.md)
- [Q3 designer agent](backlog/q3.md)
- [Q4 file-size guard](backlog/q4.md)
- [Q5 html-plan, installed and linked](backlog/q5.md)
- [Q6 launch-readiness](backlog/q6.md)
- [Q7 UI states and skeleton matching in verify-app](backlog/q7.md)
- [Q8 production rules from day one](backlog/q8.md)
- [Q9 a lighter brainstorm](backlog/q9.md)
- [Q10 what the Q1 audit left](backlog/q10.md)
- [Q11 what batch 8 left](backlog/q11.md)
- [Q12 what Q11 left](backlog/q12.md)
- [Q13 what Q12 left](backlog/q13.md)
- [Q14 what Q13 left](backlog/q14.md)
- [Q15 html-plan pages that are easy on the eyes](backlog/q15.md)
- [Q16 trigger tests and a skill usage log](backlog/q16.md)
- [Q17 descriptions that start their skill](backlog/q17.md)
- [Q18 tests for the description rules checked by hand](backlog/q18.md)
- [Q19 descriptions in printable ASCII only](backlog/q19.md)
- [Q20 verify-before-done without false alarms](backlog/q20.md)
- [Q21 a subagent watchdog](backlog/q21.md) (done)
- [Q22 two hooks that get in the way](backlog/q22.md)
- [Q23 the lazy senior developer, adapted from ponytail](backlog/q23.md)
- [Q24 verification ideas from the Claude Code team](backlog/q24.md)
- [Q25 Claude Code mods: where they could save tokens](backlog/q25.md) (parked)
- [Q26 our hooks under Code Mode](backlog/q26.md) (parked)
- [Q27 Claude Ship and our skills](backlog/q27.md) (done)
- [Q28 some skills typed only again](backlog/q28.md) (done)
- [Q29 friction-review](backlog/q29.md) (done)
- [Q30 small additions from upstream](backlog/q30.md) (done)
- [Q31 patch notes for every batch](backlog/q31.md) (done)
- [Q32 skill-usage logs typed starts as the agent's](backlog/q32.md) (done)
- [Q33 context in fewer calls: splitting files only where it helps](backlog/q33.md) (done)
- [Q34 rule-to-hook knows UserPromptExpansion](backlog/q34.md) (done)
- [Q35 wizard, a guided script for the steps only a person can do](backlog/q35.md) (done)
- [Q36 what Q33 left: the split rule in more places](backlog/q36.md) (done)
- [Q37 reframe and sharpen from pstack, close to word for word](backlog/q37.md) (done)
- [Q38 subagent-watchdog: what one orchestrated session showed, and a compaction count](backlog/q38.md) (done)
- [Q39 what Q38 left: the newest snapshot of the session, and stray files in an agents folder](backlog/q39.md) (done)
- [Q40 rule-to-hook knows the newer hook events](backlog/q40.md) (done)
- [Q41 a roster bump forgotten everywhere at once](backlog/q41.md) (done)
- [Q42 the watchdog reads agent folders the way Claude Code does](backlog/q42.md) (done)
- [Q43 the roster lock checks a change against main](backlog/q43.md) (done)
- [Q44 CI says when the roster lock base check found no base](backlog/q44.md) (done)
- [Q45 Skills Bench pilot: does a skill help, with and without it](backlog/q45.md) (done)
- [Q46 the Skills Bench engine](backlog/q46.md) (done)
- [Q47 Skills Bench design directions](backlog/q47.md) (done)
- [Q48 the Skills Bench app](backlog/q48.md) (done)
- [Q49 Skills Bench plug-ins and the first add-ons](backlog/q49.md) (done)
- [Q50 Skills Bench runner adapters for other agents](backlog/q50.md) (done)
- [Q51 Skills Bench in its own repository](backlog/q51.md) (done)
- [Q52 what Q46 left: the rest of the arm leak, and a flaky test](backlog/q52.md) (done)
- [Q53 Skills Bench scheduled runs](backlog/q53.md) (done in paureis/skills-bench)
- [Q54 Skills Bench voice with Whisper](backlog/q54.md) (moved to paureis/skills-bench)
- [Skills Bench issue 8: app polish](backlog/skills-bench-issue-8.md) (done in paureis/skills-bench)
- [Skills Bench issue 4: voice with Whisper](backlog/skills-bench-issue-4.md) (done in paureis/skills-bench)
- [Skills Bench issue 12: app polish](backlog/skills-bench-issue-12.md) (done in paureis/skills-bench)
- [Skills Bench issue 2: engine follow-ups](backlog/skills-bench-issue-2.md) (done in paureis/skills-bench)

A new item gets its own file under `docs/backlog/` and a Contents line, and a new batch's list of things that bit is
a new file `batch-<n>.md` in `docs/backlog/things-that-bit/` with a Contents line.

## Order

1. Done: P0.2, P0.3, P0.4 (groundwork).
2. Done: N1 verify-app, N2 arena with N3 architect, N4 bug-fix.
3. Done: N5 hillclimb, N6 agent-friendly-audit with N10 sharpen, N7 skill-eval, P1.1 pack-skills, N11 brainstorm.
4. Done: M1 with M3, M4 with M6, M2 rule-to-hook, M7 codebase-oracle (the third batch).
5. Done: P0.5, every skill loads on its own (decision 7), with Part B, trimming the owner's plugins.
6. Done: the fourth batch, M5 retrospective, M8 safe-merge and evaluator, M9 improve-codebase-architecture, M10
   `which-skill`, M11 small additions with the `suppression-reason` hook, P1.2 and P1.3.
7. Done: the fifth batch, N8 overnight-run, N9 engineering-principles, and the small items P1.6 to P1.8, with the
   hillclimb log guard and the mutate.sh restore by content.
8. Done: the sixth batch, Q2 `geppetto` and the agent roster, Q5 html-plan with Q9 a lighter brainstorm, Q6
   `launch-readiness` and Q7 UI states in `verify-app`.
9. Done: the seventh batch, Q1 test-value audit (pull request 31), Q4 file-size guard (pull request 33) and Q10 what
   the Q1 audit and the Q4 reviews left (pull request 38).
10. Done: the eighth batch, Q3 designer agent and Q8 production rules from day one (pull request 41).
11. Done: the ninth batch, Q11 what batch 8 left (pull request 44).
12. Done: the tenth batch, Q12 what Q11 left (pull request 47).
13. Done: the eleventh batch, Q13 what Q12 left (pull request 50).
14. Done: Q15 html-plan pages that are easy on the eyes (pull request 53), ahead of Q14 at the owner's choice.
15. Done: the twelfth batch, Q14 what Q13 left (pull request 55); its scope was decision 16.
16. Done: the thirteenth batch, Q16 trigger tests and a skill usage log (pull request 59); its scope was decision 18.
17. Done: the fourteenth batch, Q17 descriptions that start their skill (pull request 62); its scope was decision 19.
18. Done: the fifteenth batch, Q18 tests for the description rules checked by hand (pull request 65); its scope was
    decision 20.
19. Done: the fifteenth batch's second part, Q19 descriptions in printable ASCII only (pull request 67); its scope was
    decision 21.
20. Done: Q20 verify-before-done without false alarms (pull request 69); its scope was decision 22.
21. Done: the sixteenth batch, Q22 two hooks that get in the way (pull request 73); its scope was decision 24.
22. Done: the seventeenth batch, Q23 the lazy senior developer, adapted from ponytail (pull request 74); its scope was
    decision 25.
23. Done: the eighteenth batch, Q24 verification ideas from the Claude Code team (pull request 76); its scope was
    decision 26.
24. Done: the nineteenth batch, Q21 a subagent watchdog (pull request 79); its design was decisions 22, 23 and 30.
25. Done: Q27 Claude Ship and our skills (pull request 80); its scope was decision 29.
26. Done: the twentieth batch, Q28 to Q31: typed-only skills, friction-review, small additions from upstream and
    patch notes (pull request 83); its scope was decisions 31 and 32.
27. Done: the twenty-first batch, Q32 skill-usage typed starts (pull request 85).
28. Done: the twenty-second batch, Q33 context in fewer calls (pull request 88).
29. Done: the twenty-third batch, Q37 reframe and sharpen from pstack (pull request 96); its scope was decision 33.
30. Done: the twenty-fourth batch, Q38 subagent-watchdog fixes and a compaction count (pull request 98); its scope was
    decisions 34 and 35.
31. Done: the twenty-fifth batch, Q35 `wizard` (pull request 102); its scope was decision 37.
32. Done: the twenty-sixth batch, Q34, Q36 and Q39 (pull request 104). Parked: Q25 Claude Code mods (decision 27) and
    Q26 our hooks under Code Mode (decision 28). Work this order as it stands (decision 29).
33. Done: the twenty-seventh batch, Q40, Q41 and Q42 (pull request 106, release v0.27.2).
34. Done: the twenty-eighth batch, Q43 the roster lock checks a change against main (pull request 108, no release:
    tests and CI only).
35. Done: the twenty-ninth batch, Q44 CI fails when the roster lock base check finds no base, option 1 (pull request
    110, no release: tests and CI only).
36. Done: the thirtieth batch, Q45 the Skills Bench pilot (pull request 113, no release: no plugin changed).
37. Done: the thirty-first batch, Q46 the Skills Bench engine (pull request 114, release v0.27.3).
38. Done: the thirty-second batch, Q47 Skills Bench design directions (pull request 115, no release).
39. Done: the thirty-third batch, Q48 the Skills Bench app (pull request 117, no release).
40. Done: the thirty-fourth batch, Q49 Skills Bench plug-ins and the Obsidian export (pull request 119, no release).
41. Done: the thirty-fifth batch, Q50 Skills Bench runner adapters for other agents, Codex first (pull request 121,
    no release).
42. Done: the thirty-sixth batch, Q51 Skills Bench in its own repository, paureis/skills-bench (no release: no plugin
    changed). Q53 and Q54, and the engine half of Q52, moved there as issues (decision 40).
43. Done: the thirty-seventh batch, Q52 the rest of the arm leak in skill-eval and its flaky test (pull request 124,
    release v0.27.4).
44. Done: the thirty-eighth batch, Skills Bench issue 8 app polish (skills-bench pull requests 9 to 11, no release).
45. Done: the thirty-ninth batch, Skills Bench issue 4 voice with Whisper (skills-bench pull request 13, no release).
46. Done: the fortieth batch, Skills Bench issue 12 app polish (skills-bench pull request 14, no release). What it
    left stays on the issue.
47. Done: the forty-first batch, Skills Bench issue 2 (skills-bench pull request 15, release v0.27.5).
48. **Next:** the forty-second batch, what skills-bench issue 12 left, with Unslop as the design guide (the
    owner agreed on 2026-12-09). The kickoff in [backlog/kickoff.md](backlog/kickoff.md) starts it.
49. Later: `skill-eval-triggers-count.mjs` rounds cost with `Math.round(x * 1e6)`, not exactly half up.

When the batch is merged, update the skill and hook counts on the author's GitHub profile README (`paureis/paureis`).
