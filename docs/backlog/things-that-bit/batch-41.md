# Things that bit the forty-first batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Skills Bench issue 2 (engine follow-ups, in paureis/skills-bench, with one slice in pau-skills):

**Environment**
- The spawn depth read 3 and autocompact 40. The main session started every plan check, builder and reviewer.
- A worktree builder cannot run git on another repository: the guard refused `git -C <the pau-skills clone>`. V
  stopped before any change; the main session staged the nine files, their sha256 sums and the diff stat in V's
  scratch folder, and ran the byte comparison against git itself. A brief must not ask a worktree builder to read
  another clone with git.
- The guard also refused heredocs that write files and chained shell commands; builders reran each part on its own or
  used the Write tool, and reported it.
- WebFetch could not reach OpenAI's pricing pages; the prices came from search results, with the sources named.
- The session's worker restarted once; agents and the notes file carried the state across.

**Reviews**
- C's no-network preload took six rounds. Every hostile round found a new deliberate escape (worker flags, getters
  read twice, nested calls, `shell:` and fork arguments). Say up front what a test guard is for (mistakes, not
  hostile code) and set the review bar to match, or the rounds never end.
- B's `skillStarted` took five rounds, mostly on time: each fix for one slow input (`[`, `..`, long folders, output
  rescans) left another. A rule that walks shell text needs a timing test per input shape from the first round.
- A builder copied `escapeRe` into a test when the vendored core already exported it; reviewers catch these, but a
  brief can name the helpers to reuse.

**CI and merges**
- The Windows job failed on its first run for real reasons: Node's `os.devNull` is `\\.\nul` on Windows, which Git
  for Windows cannot read as `GIT_CONFIG_GLOBAL` (the literal `/dev/null` works on both), and Node 20's `cpSync` filter
  paths did not match `relative(project, path)` on Windows. A platform the suite never ran on is worth one CI job.
- The main session's own fix (a folder walk instead of the `cpSync` filter) threw on folder symlinks and dropped folder
  modes; a reviewer's harness comparing old and new on 24 trees caught it. Review the orchestrator's code too.
- Merge commits need the two trailers as well; the first two merges were redone before the push.
- Run the full suite on every real merge and once with a long `TMPDIR`; both passed every time.
