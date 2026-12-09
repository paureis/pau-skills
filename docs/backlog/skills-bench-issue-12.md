# Skills Bench issue 12: app polish from developer tools and AI platforms

[Back to the backlog index](../BACKLOG.md)

**Skills Bench app polish** (`done` in paureis/skills-bench, with a few items left on the issue;
[paureis/skills-bench issue 12](https://github.com/paureis/skills-bench/issues/12) and its comments). The fortieth
batch, merged as [skills-bench pull request 14](https://github.com/paureis/skills-bench/pull/14). No pau-skills
plugin changed, so there is no release here.

The owner's choices: whisper's Language is a choice setting (English or Any language; unset means detect, as
before); plug-in process isolation is in this batch, and the child gets only `PATH` and `TMPDIR`; a plug-in turned
off keeps its process until a restart and a dead one is not restarted; 13 px for all monospace; commands in plug-in
texts are marked with backticks and shown as code; one pull request.

## What shipped

- A, look: a stronger focus border with the ring for the keyboard only, borders as tints of the text colour, a type
  scale (11, 12, 13, 15 px), tabular numerals on money and timers, a three-level shadow ladder, and colour roles for
  "with" and "without" so "without" no longer reads as an error.
- B, layout and touch: 44 px main controls and 24 px small ones on touch, a one-row top bar that scrolls sideways on
  narrow touch screens, and no sideways overflow at 360 or 480 px (the Skills screen had 567 px).
- C1, a `choice` setting for plug-ins, used by whisper's Language, and code spans for commands. C2, a progress line
  for whisper's `setup.mjs`, with no crash on a closed pipe and no `.part` file left behind.
- D, plug-in isolation: each plug-in runs in its own child process, so a throw from its timer no longer stops the
  app.
- E1 and E2, accessibility: all 11 findings of a WCAG 2.1 AA audit and 8 of the 16 findings of a new-user tester.
  Focus and scroll come back to the opener (or the screen's heading) when Share, the chat, the command bar or a
  dialog closes, and never land on the page's body. Share closes through the history entry it opened.
- 1,475 tests (1,474 pass, 1 root-only skip); every new test proven by mutation.

## How it went

Seven slices in three waves (A, D and C2; then B and C1; then E1 and E2 after the tester and the audit), each with
a plan check, one builder and a fresh reviewer per round. The spawn depth read 3, but the main session still started
every agent.

- Worked: the tester and the audit on the merged look and layout found 27 items the slice reviews had not; a
  MUST-only bar after the seventh E2 round ended the review loop; the reviewers' probes found older focus bugs that
  are now fixed (Share's last draw reopening it behind the command bar, a late close event closing Share after Back
  then Forward).
- Did not: E2 took ten review rounds on focus and scroll return, and two fixes made new focus bugs that the next
  round caught; B took five; a stale `history.length` read cost three rounds before it was found.
  Details in [things that bit the fortieth batch](things-that-bit/batch-40.md).

## Left on issue 12

- T7: "--to" can split between its hyphens at some widths (Chromium).
- T8: the mic vanishes when its plug-in shows a problem. T10: the PASS RATE label. T11: History does not show a
  failed experiment. T12: density on a 4K screen. T13: the voice error command is incomplete. T15 and T16: nits.
- The page title never changes per screen; the toast's close button sits in a live region.
- Known limits in the pull request: a few millisecond timing cases on focus return, and focus tests that run at one
  size.
