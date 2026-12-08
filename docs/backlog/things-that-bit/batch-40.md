# Things that bit the fortieth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Skills Bench issue 12 (app polish, in paureis/skills-bench):

**Environment**
- The spawn depth read 3 and autocompact 40, as the setup script sets them. The main session still started every
  builder, reviewer, plan check and tester, so eng-lead never started one.
- The container restarted twice. Agents resumed with SendMessage from their worktrees; one `npm test` run ended with
  exit 137 and was run again.
- Builders started from the main session run in a worktree under `.claude/worktrees/`; launch them with the
  skills-bench clone as the working folder, or the worktree is made from the wrong repository.

**Running tests and mutants**
- The worktree guard refused a shell loop of eight test runs, a heredoc append and a heredoc probe script. Each was
  reported and not resent; the heredoc append was made with the Edit tool instead, and the repeats went to the
  reviewer.
- Chromium's `history.length` can lag a navigation by more than a second. Three review rounds chased a "sometimes a
  replace, sometimes a push" that was only a stale read. Count history entries with CDP
  `Page.getNavigationHistory`, once its current entry is the page's address, and require two reads that agree.
- Chromium fires a dialog's `close` event a frame later. A close the route made can arrive after the user has
  reopened the dialog; count the closes the route makes and use one up before treating a close as the user's.
- A test helper that waited for idle swallowed its own timeout, so a slow page passed. Helpers fail on timeout.

**Merges and reviews**
- E2 needed ten review rounds on focus and scroll return. Each fix moved focus somewhere a later screen state did
  not expect; twice a fix made a new focus bug the next round caught. After round seven the bar was set to MUST only,
  and what was left went in the pull request as known limits.
- B needed five rounds: each fix for the scrolling top bar touched a menu, a popover or a poll redraw.
- The new-user tester and the WCAG audit, run on the merge of the first two waves, found 27 items that seven slice
  reviews had missed. Run both before the last wave, so their fixes are slices of their own.
- `app/ui/shell.js` was 67 bytes under its 19,500 byte limit mid-batch; new logic went into `runtime.js` instead.
- Run the full suite on every real merge and once with a long `TMPDIR`; both passed on every merge this time.
