# Things that bit the thirty-third batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Q48:
- `/lean-subagent-dev` was not in the session's skill list at the start, so the orchestrator followed the repository's
  SKILL.md by hand until the owner typed it.
- eng-lead's report reached the main session only as a message, not as a file. Its briefs were cut out of the agent's
  transcript with a short script, so the plan checks and builders got them word for word.
- `claudeCommand` reads `SKILL_EVAL_CLAUDE` from `process.env` only, and `os.tmpdir()` ignores an env object. With the
  real claude installed in the container, a chat test that set the fake only in an env object would have called a
  model. The plan check found it; the app's test helpers set both in `process.env` on import.
- The engine installs its signal handlers only after it prints its `Experiment` line. A SIGINT before that line ends it
  with no records, so stop tests wait for the line.
- fetch normalizes `..` and drops a custom Host header, so security tests use raw `node:http` requests.
- The app's content security policy blocks `style=` in HTML strings and `setAttribute('style', ...)`; `element.style`
  works.
- The server replays every kept line on each event-stream connection and sends no `id:`, so the page must close the
  stream on `end` or it reconnects and repeats the lines.
- Rules that live only in the page's wiring (the inspector on Results only, the key kept out of localStorage, the stream
  closed on end) passed every node test when broken. The fix ran the shell scripts in `node:vm` with a stub DOM.
- The container restarted during slice 2's fix round. Nothing had been committed; SendMessage resumed the builder and it
  started the round again.
- macOS CI failed on a test that wrote `b.txt` and `B.txt`: one file on a case-insensitive file system. Linux passed.
- The worktree guard refused chained git commands and heredocs in the builders, as in batches 31 and 32.
