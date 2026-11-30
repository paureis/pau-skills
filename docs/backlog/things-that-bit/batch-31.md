# Things that bit the thirty-first batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Q46:
- The container restarted while four plan checks ran. Each had already finished; resuming them with SendMessage got
  their reports back for a few cents each.
- The global git config in the cloud container signs commits through a local service. Every test helper and every
  engine git command needs `-c commit.gpgsign=false`, and the run folders now drop the global and system config.
- The plan check that built each slice in a clone found something in every brief: a parser line `--all` needed, a
  timeout that hung on a grandchild holding stdout, eight contract rules changing without being named, and an
  interval format the pilot does not use.
- The reviewers found three must-fixes the plan checks did not: `skill-eval run` printing refused Skill calls, a
  task's `start/` folder that is a link, and the user's own git hooks and excludes reaching a run folder.
- A builder's harness worktree starts from the remote's default branch. The wave 2 builder started at the old main
  and had to fetch the working branch and switch to the base itself.
- eng-lead read the adapter before dispatch and saw the engine had no handle to stop a run; allowing one small
  adapter change in the brief saved a stop and a second dispatch.
- Killing the fake claude does not interrupt the engine (the run just ends with a signal), so a resume test has to kill
  the engine itself. A SIGKILL of the engine leaves detached runs going; only SIGINT and SIGTERM clean up.
- Two tests outside the slices flaked under load (`skill-eval-triggers-round`, and a random 4-hex run id matching a
  git hash in the pilot's judge test). Both passed on rerun; they are in Q52.
- The worktree guard refused heredocs and chained commands in every builder; each wrote the script with the Write tool
  or split the command, and said so.
