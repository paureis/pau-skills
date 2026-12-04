# Skills Bench issue 4: voice with Whisper

[Back to the backlog index](../BACKLOG.md)

**Skills Bench voice input with whisper.cpp** (`done` in paureis/skills-bench;
[paureis/skills-bench issue 4](https://github.com/paureis/skills-bench/issues/4), moved from [Q54](q54.md)). The
thirty-ninth batch, merged as [skills-bench pull request 13](https://github.com/paureis/skills-bench/pull/13). No
pau-skills plugin changed, so there is no release here.

The owner's choices: whisper.cpp run locally; voice fills the chat question and the command bar search ("run
<skill>" opens Run with that skill picked, and Start still needs a press); a toggle with a 30 s limit; a setup
command that downloads pinned models and checks their SHA-256.

## What shipped

- Plug-in contract 2: `transcribe(input)` behind `POST /api/plugins/<name>/transcribe`, with a size cap, the 30 s
  limit, one transcription at a time and a timeout. An optional synchronous `check()` shows a broken setup in
  Settings by its label and hides the mic until it works. Complete server texts carry `advice: true`.
- `app/server/texts.mjs`: a plug-in's thrown text is cleaned (controls, bidi, line separators, 300 characters) before
  it is shown or logged. The app logs an unhandled rejection from a plug-in and keeps serving.
- The whisper plug-in and `setup.mjs` (pinned models, SHA-256, a curl fallback, cleanup after a failed setup).
- The mic in the results chat and the command bar: toggle, Cancel while listening, Ask held until the transcript
  lands, whisper punctuation ignored in command matches, error lines that say what to do, tab sync that keeps typed
  Settings text, WCAG 2.1 AA fixes.
- 1,323 tests (1,322 pass, 1 root-only skip); every new test proven by mutation.

## How it went

Three slices (core, whisper, ui), then two polish branches (whisper and ui) after a new-user tester pass and a WCAG
audit, then a final branch from the gate review. The main session started every agent itself (spawn depth 1).

- Worked: plan checks that built each slice in a clone; a fresh reviewer per round with its own mutations; the
  real-whisper tester and the audit, which found what five reviews had missed; one fixture with the real server
  texts once two branches had drifted apart.
- Did not: the ui slice took five review rounds and the whisper polish four; parallel branches doubled the page's
  advice; the first real merge failed three tests; three container restarts; two out-of-memory kills from a mutant.
  Details in [things that bit the thirty-ninth batch](things-that-bit/batch-39.md).

## Left for issue 12 (the next batch)

- An `uncaughtException` from a plug-in's own timer still stops the app (needs process isolation).
- A monospace span for commands in voice lines; a whisper language setting; a progress line for `setup.mjs`.
- Nine design polish items from the earlier design review.
- The Skills screen scrolls sideways at phone widths; very small windows scroll slightly with the chat open.
- Testing voice during a run: the engine refuses a working folder whose path contains "test".
- `app/API.md` (19,991 bytes) and `app/PLUGINS.md` (19,984) are close to the 20,000 byte cap.
- A word starting with `~` but no slash (`~bob`) gets a period at the end of a voice line; harmless today.
