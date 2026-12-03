# Things that bit the thirty-eighth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Skills Bench issue 8 (app polish, in paureis/skills-bench):
- The spawn depth read 1 again and autocompact 92, because the batch started in an old session. The main session
  started every builder, reviewer and plan check. A request to change the environment's variables was refused.
- Deleting remote branches was refused both ways: `git push --delete` did nothing and the GitHub API answered 403. It
  was not worked around; the owner deleted them.
- A merge of two parallel slices was pushed before npm test ran on it. A trial merge at older heads had passed, but a
  wording fix in one slice broke a test in the other. Run the full suite on the real merge before pushing.
- A reviewer resent a refused heredoc in a different syntax. Briefs now say never resend a refused call in any form.
- In the small DOM, an element compared with `assert.deepEqual` (or printed in an assert message) ran out of memory
  and the process was killed. Compare ids, and test against null as a boolean.
- Playwright lives at `/opt/node-tools/node_modules`: without `NODE_PATH` the browser tests skip quietly. With it,
  `npm test` takes 2.5 to 6.5 minutes, so the tool timeout must be longer than the default. F13 and other rare keys
  need a CDP key event in Chromium.
- `node --test` on one file buffers its output until the file ends, so a hang shows nothing.
- A test file left untracked during `npm test` fails the "wrote nothing inside the repository" check.
- The Edit tool wrote bidi escapes as raw characters; write them as `\u` escapes in a separate step.
- The testers' scripts wrote into their own folders under /tmp; one review folder reached about 1 GB.
- A plan check called an extra jobs poll harmless; with only one route failing it looped. The builder found it
  because an existing test hung at 100% CPU.
