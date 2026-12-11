# Skills Bench issue 12, the rest: app polish with Unslop

[Back to the backlog index](../BACKLOG.md)

**What issue 12 left, with every comment on it** (`done` in paureis/skills-bench;
[paureis/skills-bench issue 12](https://github.com/paureis/skills-bench/issues/12)). The forty-second batch, merged as
[skills-bench pull request 16](https://github.com/paureis/skills-bench/pull/16). No pau-skills plugin changed, so there
is no release here. The first part of the issue is [skills-bench-issue-12.md](skills-bench-issue-12.md).

The design guide was [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky, CC BY 4.0, read only and
credited in the skills-bench NOTICE. The quality bar was T3 Code and the Codex and Claude desktop apps: calm,
professional, customizable and modular, not decoration.

The owner's choices: every issue 12 leftover is in the batch; Unslop in polish mode; "customizable and modular" means
density, text size, colour ramps and panel layout presets; system fonts only; one checkbox per panel; the terminal
bar as planned; T11 and T13 in.

## What shipped

Ten slices in three waves. Each had a plan check, one builder in a worktree and a fresh reviewer.
- Wave 1 and 2:
  - E: dock chrome.
  - B: page titles, the spoken toast line, failed experiments in History.
  - C: voice focus and the damaged-model command.
  - P: Unslop polish (the 4 px grid, nested radius, sentence case, weights 400 to 600).
  - D: an Appearance section in Settings (density, text size, warm and ink ramps, panel presets).
- After wave 2, a new-user tester and a WCAG 2.1 AA audit found 46 items. They became wave 3:
  - W3A panels: the terminal bar code moved to `termbar.js`. Focus after Undo, room for the side chat, toasts above
    the dock, and Theme radios.
  - W3B live regions: toasts are said under a dialog, Undo is kept after its toast, and Ctrl+Enter in the chat.
  - W3C layout: focus clear of the sticky bar, a one-row short bar, scroll cues, whole focus rings, 44 px touch
    fields.
  - W3D Run form: values are kept per skill. Reasons known before Start appear on the estimate line, and "cost cap"
    became "spending limit".
  - W3E wording: not-found pages name what is missing, plain result sentences, and diff spacing. The fix of the
    `engine-run-adapter` flake.

Full suite at the merge: 1,795 tests, 1,794 pass, 0 fail, 1 skipped (the root-permission test).

## Decisions made in the batch

- The top bar's "Compact" is now "Icon rail". The density setting keeps "Compact".
- A collapsed terminal bar counts as shown.
- Ctrl+Z is valid until the next undoable change.
- The Run form keeps its values in memory, per skill.
- The middle region is called "Middle".
- Out of the batch: the voice setup commands (W4, which needs `voice.js` split first) and a money format.

## Known limits

These are listed on the pull request:
- The side chat between about 900 and 1,070 px wide.
- Two Undo toasts within 100 ms are both said.
- The monospace estimate line.
- A table shade hidden under the sticky Run column.
- "Compact" in code comments.

`browser-voice-run.test.mjs:29` is flaky and became Order item 50.

What worked and what did not: [things-that-bit/batch-42.md](things-that-bit/batch-42.md).
