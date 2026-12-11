# Things that bit the forty-second batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit what Skills Bench issue 12 left (app polish with Unslop, in paureis/skills-bench):

**Time**
- The batch took three long sessions, and most of that time went to review loops. In waves 1 and 2, three slices
  ran to five review rounds each. Every round found something real, but each one was smaller than the last.
- The owner asked for a faster way of working. From wave 3 on, the batch followed the method that is now
  "Keeping a batch fast" in [how-to-run-a-batch.md](../how-to-run-a-batch.md):
  - one review and one fix round per slice;
  - one combined review of the merged wave;
  - MUST and SHOULD findings only after round 1;
  - builders run the full suite once, at the end.

  Quality held: the combined review found one MUST, and it was a cross-slice problem that no per-slice round could
  have seen.

**Plan checks**
- Plan checks paid off every time: 8 or 9 false assumptions per wave 3 brief. Examples:
  - tests that pin the old look and that a slice may not edit;
  - a `calc()` that the polish test bans;
  - a 4 px offset that breaks two forced-colours tests;
  - a band that only shows with the terminal bar on.

**Cross-slice**
- Shared docs (APP.md, WINDOW.md, KEYS.md), shared test files and files near 20,000 bytes caused most of the
  friction. Briefs that named the lines each slice owns merged with no conflicts.
- A label rename in one slice ("Compact" to the narrower "Icon rail") broke another slice's pixel test after the
  merge. A test should never depend on a label's width.
- One browser test only passed because of how long the checkout path was: the Skills table prints folder paths, and
  a long path made the page scroll. Run the browser tests once from a short path.

**Tools and commands**
- A suite piped through `grep` returned exit 0 while one test failed, and one push went out on that before the
  counts were read. Read `# fail` from the log.
- A long `TMPDIR` named with "test" and "check" failed 57 tests. The engine refuses meta words in a run's path on
  purpose. Use neutral words for that run.
- CI installs no Playwright, so the browser tests skip on all three systems. The local runs are the browser evidence.
- The session was paused overnight. The worktrees, the pushed branches and a notes file carried the state. Stopped
  builders resumed with SendMessage and finished their fix rounds.
