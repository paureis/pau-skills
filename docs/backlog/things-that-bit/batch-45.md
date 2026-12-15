# Things that bit the forty-fifth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Order item 51 (Skills Bench for regular use, part 1: a task set with spread, in paureis/skills-bench):

**Environment**
- The builder agent forces worktree isolation, and that fails with "not in a git repository" unless the session's
  working folder is inside the target repository. The work landed in skills-bench, not pau-skills, so the session had
  to `cd` into the skills-bench clone before it could start a builder.
- The container restarted in the middle of the build. The builders' worktrees survived, and the builders resumed by
  message. The reviewers in flight were lost and had to be started again. One reviewer the session counted as lost
  finished anyway, so its relaunched copy was a duplicate and was stopped. Before relaunching an agent after a
  restart, check whether it is still running.

**Load**
- Too many agents ran at once, and the load average reached about 73. Go grades then hit their 90 second limit. The
  five failures looked like test failures but were not. Start fewer agents at once when a wave runs slow
  toolchains, and check the load before reading a timeout as a bug.

**Merges**
- One slice's self-check switched to the engine's new `gradeRun` once the engine slice merged, and passed it a bare
  steps array where the engine passes `{ format, steps }`. Both slices were green on their own; five tests went red
  only after the merge. A slice that consumes another wave's contract should be checked against the merged head, not
  only against its own base.

**Calibration**
- The calibration machine had the skills under test installed (synced into the container's HOME). Under login auth
  the runs used the real HOME, so the skills would have reached the without arm. The fix is a new auth mode,
  `login-empty-home`, that runs claude with an empty HOME; `checkAuth` proves the login still works there. Before a
  paid round, check which skills the without arm can see.

**Plan checks**
- Plan checks of every brief found about 60 wrong assumptions before the build. Each was cheaper to fix in the brief
  than in a fix round.

**Task design**
- Reviews kept finding the same two flaws in new tasks:
  - a careless fix scoring full marks, such as a changed default or a duplicated option;
  - formatters (such as `cargo fmt` and `black`) inflating the change-size check.

  For task authors: ship a careless fixture for the likeliest shortcut, and keep the start files and the fixtures
  formatter-clean.

**The calibration itself**
- Every first-pass task was solved by every run in seconds, at $0.05 to $0.27 a run, two to three times under the
  `engine.json` prices. The prices also blocked the recheck plan under the cap; it ran with a settings file outside the
  repository that set the measured prices.
- Hardening with a second place the project's README names did not work on the pool: the model read the README and
  found it. A rule the prompt states that a hasty run misses did make tdd tasks vary.
- Two bug-fix hardenings tested a second, unreported bug; a fairness review caught them and they were reworked so one
  root-cause fix reaches both places.
- The worker restarted once during the final test run; the run was started again from the start.
- Item 51's done-when was not met (11 of 24 tasks with spread); the owner chose to ship and carry the rest (item 54).
