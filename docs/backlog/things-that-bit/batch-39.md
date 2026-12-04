# Things that bit the thirty-ninth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Skills Bench issue 4 (voice with Whisper, in paureis/skills-bench):

**Environment**
- The spawn depth read 1 and autocompact 92 again, so the main session started every builder, reviewer, plan check and
  tester. The owner added a setup script that sets both in `~/.claude/settings.json`. The next batch's first step is
  to echo both values.
- The container restarted three times. The first restart lost a plan check. The second lost a builder's report,
  which was recovered from the subagent transcript under `~/.claude/projects/`. The third stopped two builders in the
  middle of a round; their worktrees kept the work, and a resumed builder went on from `git status`. Builders now
  commit in small steps.
- huggingface.co and its CDN (us.aws.cdn.hf.co) had to be allowed before a model could be downloaded. Node's `https`
  ignores the proxy, so the whisper README gives a curl fallback.

**Running tests and mutants**
- Two node processes were killed for running out of memory at about 13.8 GB. The likely cause was a reviewer's
  mutant that removed the 30 s cap on recordings. Run every test and mutant under
  `NODE_OPTIONS=--max-old-space-size=2048`.
- The worktree guard refuses heredocs, inline python, `sed -i` chained with a test run, and other compound commands.
  Builders made the same edits with the Edit and Write tools. Briefs should say that up front, so a refusal is not
  read as a reason to stop.
- The Edit and Write tools turn ` `, ` ` and the bidi escapes written in source into the raw characters,
  which breaks a regex or a string. After such an edit, check with `grep -P '[^\x00-\x7f]'` and put the escapes back.
- Chromium allows only two prevented cancel events, so while voice is busy, Escape is taken by a capture listener on
  the window.
- One test that checks folder permissions skips when run as root. It passes as uid 65534 (`setpriv --reuid=65534`),
  and CI runs it.

**Merges and reviews**
- Each branch passed on its own, but their merge failed 3 tests: the whisper follow-up's model size check rejected
  slice C's tiny fake models. As in batch 38, run the full suite on the real merge before pushing.
- Two branches written in parallel against the same server texts doubled the page's advice ("Try a shorter
  recording" twice) and kept passing, because each branch's tests fed texts the other branch had changed. Tests now
  import the real server texts from one fixture.
- The page first guessed whether a server text already gave advice from a list of verbs. That guess was wrong on
  most raw plug-in errors. The server now sends `advice: true` with its own complete texts.
- The voice page slice needed five review rounds, and each round's fix opened a smaller layout case (toasts over the
  narrow chat, then the chat squeezed, then the page scrolling). The whisper polish needed four, each finding a rarer
  way for a plug-in to crash or forge the app's log.
- A new-user tester with the real whisper.cpp, and a WCAG audit, found what five reviews had missed: whisper ends
  every sentence with a period, so the command bar matched nothing; Ask could send a question before the transcript
  landed; forced colours hid the listening state. Run both before the pull request, not after.
- An automated safety check refused one builder's inline python edit to voice.js as undermining oversight. The
  builder made the same edit with the Edit tool. A reviewer then read the whole diff and found nothing that weakens a
  check, a test, logging or the user's control.
- macOS CI failed 10 tests that passed on Linux: macOS adds `__CF_USER_TEXT_ENCODING` to every child process's
  environment, and its temp folder is long enough that the whisper messages shorten a path. `tempDir` in
  `tests/helpers.mjs` now uses `/tmp`, and the env checks drop `__CF_` keys only. To catch this before CI, run the
  suite once with a long `TMPDIR`.
- The proxy refused deleting the batch's remote branches (`git push --delete` gave 403), so the six `voice/*`
  branches are still on paureis/skills-bench. They are all merged; the owner can delete them on GitHub.
