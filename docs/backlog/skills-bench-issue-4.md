# Skills Bench issue 4: voice with Whisper

[Back to the backlog index](../BACKLOG.md)

**Skills Bench voice input with whisper.cpp** (`in progress` in paureis/skills-bench;
[paureis/skills-bench issue 4](https://github.com/paureis/skills-bench/issues/4), moved from [Q54](q54.md)). The
thirty-ninth batch. No pau-skills plugin changed, so there is no release here.

The owner's choices: whisper.cpp run locally; voice fills the chat question and the command bar search ("run
<skill>" opens Run with that skill picked, and Start still needs a press); a toggle with a 30 s limit; a setup
command that downloads pinned models and checks their SHA-256.

## Where it stopped (2026-12-04)

The owner ended the session here. Everything below is pushed to paureis/skills-bench.

- `claude/brave-clarke-p4gm4x` at e844a3b: the three slices merged and the full suite passing (1,241 tests).
  - voice/core: plug-in contract 2, `transcribe(input)` and the transcribe route.
  - voice/whisper: the whisper plug-in, `setup.mjs` and the pinned models.
  - voice/ui: the mic in the chat and the command bar.
  - A real whisper.cpp run through the app worked: about 1 s for an 11 s clip.
  - Slice C took five review rounds before it was clean.
- `voice/whisper-polish` at 3882857, from e844a3b, with 1,253 tests passing. **Not reviewed yet.**
  - An optional `check(settings)` export, so Settings shows a broken whisper setup by its label and the mic stays
    hidden until it works.
  - A not-executable message.
  - Plain, actionable messages.
  - Turning the plug-in off stops a running transcription.
  - A "Use it" section in the README.
  - Fixes to `~` and to cleaning up folders after a failed setup.
- `voice/ui-polish` at 1641a59, from e844a3b, with 1,260 tests passing. **Not reviewed yet.**
  - The fixes from the new-user test and the WCAG 2.1 AA audit.
  - Whisper's trailing punctuation no longer blocks command bar matches.
  - Ask is held while voice is on.
  - Tabs agree on the plug-in.
  - Cancel while listening, and a visible line for a cancel the user did not ask for.
  - Error lines that say what to do.
  - Contrast, forced colours, text spacing, a stable mic name, and the touch focus ring.

## To finish

1. A fresh reviewer for each polish branch, with its own mutations, then fix rounds until clean.
   - voice/ui-polish lets a test accept one storage key, `skills-bench-plugins`, for tab sync. Confirm that is
     acceptable.
   - The page still shows `settings.models:` before a settings error from Save. That is the page's job and
     belongs in a ui round.
2. Merge both into `claude/brave-clarke-p4gm4x`. They both edit app/VOICE.md (different sections). Run the full
   suite on the real merge (`NODE_OPTIONS=--max-old-space-size=2048`), then push.
3. Take after screenshots and open the pull request.
   - Before shots come from a98ce05: the results chat and the command bar, light and dark.
4. Merge when CI is green on Ubuntu and macOS, Node 20 and 22. Then close issue 4.
5. Write the batch's things that bit in `things-that-bit/batch-39.md`, and the next kickoff (issue 12).

## Moved to issue 12 (the next batch)

- Nine design polish items, and a progress line for `setup.mjs`.
- A language setting for whisper.
- The Skills screen scrolls sideways at phone widths.
- Very small windows scroll slightly with the chat open.
- Testing voice during a run: the engine refuses a working folder whose path contains "test".

## Things that bit so far (for batch-39.md)

- Session settings:
  - The subagent spawn depth read 1, not 3, so the main session started every builder and reviewer itself.
  - Autocompact read 92, not 40. The owner added a setup script to set both.
- Three container restarts:
  - One lost a plan check.
  - One lost a builder's delivery, recovered from the subagent transcript.
  - One stopped two builders mid round; their worktrees kept the work.
- Network:
  - huggingface.co and its CDN had to be allowed.
  - Node's https ignores the proxy, so the README gives a curl fallback.
- Two node processes were killed for running out of memory at about 13.8 GB. The likely cause was a reviewer's
  mutant that removed the 30 s cap. Run mutants under a heap cap.
- The worktree guard refuses heredocs and compound commands; builders use the file tools instead.
- Chromium allows only two prevented cancel events, so Escape is taken by a capture listener while voice is busy.
- Each branch passed on its own, but their merge failed 3 tests: the size check in the whisper follow-up rejected
  slice C's tiny fake models. Always run the suite on the real merge.
