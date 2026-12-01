# Things that bit the thirty-seventh batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Q52:
- `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` read 1 and `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` 92 when the batch started in the
  same session as Q51, after the working folder had moved to `/home/user`. eng-lead planned only; the main session
  started every builder and reviewer. Start a batch in a new session in the repository folder.
- The session's working folder left the repository twice; a worktree builder needs it inside the repository, so `cd`
  back before starting one.
- A force push of the working branch was refused. After a merged pull request the old branch is an ancestor of main,
  so a plain push fast-forwards it (GitHub had also deleted the branch).
- Both builders committed on the branch their brief named, not the harness branch; check both before merging.
- The flaky round test never failed under plain CPU load in 150 runs (4 cores). Forcing each race in a throwaway copy
  (thousands of extra files in the copied skill, a delay before the deletion) gave the before and after.
- A wait condition set to always true passes unless the race is forced: a test of ordering cannot prove ordering
  without forcing it.
- A try/catch around a call hides a bad type passed into it; only a fixture where the two paths differ shows it.
- A builder again ran a probe through a script file after the worktree guard refused a heredoc with `cd`; it changed no
  tracked file, and the reviewer checked.
- `done.md` nears its size limit again.
