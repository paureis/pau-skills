# Things that bit the thirty-fourth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Q49:
- `/lean-subagent-dev` was again not in the session's skill list; the orchestrator followed the repository's SKILL.md.
- eng-lead's plan came back as a 52 KB message saved to a file. Its briefs pointed at a "design, settled" section that
  stayed in the plan, not the brief; the orchestrator pasted it into the brief as an appendix.
- Two plan checks ran in parallel, one per slice. The second slice's check found gaps in the core contract (the
  exporter's return shape, the input's names, the exported part rule) after the core builder had started, so they
  went to it as a message mid-build. Run the later slice's plan check before the first builder starts.
- The builders started from main (the remote's default branch), not the working branch; each brief's reset to the
  base commit was needed for the second slice, whose base existed only on the working branch.
- Plain objects keyed by a plug-in name let a plug-in called `constructor` set a flag on Object; the plan check found
  it with a spike. Maps or Object.hasOwn are now in the contract.
- The engine reads names the registry NAME refuses (capitals, `.`, `_`, `--`), so any code that puts an experiment's
  names in a path checks them again.
- A test that counts imports through globalThis cannot see a second import in the same file: ESM caches modules.
- The Write tool turned `\uXXXX` escapes in source into raw characters and broke a regex literal; the builder rewrote
  them, and wrote a euro sign as `String.fromCharCode(0x20ac)`.
- The scrub refuses a non-English letter in a test file; write it as an escape.
- `done.md` neared its size limit; the eighteenth to twentieth batches moved to `done-2026-11-18-to-24.md`.
- The worktree guard refused heredocs that name git or chain commands in the builders, as in batches 31 to 33.
