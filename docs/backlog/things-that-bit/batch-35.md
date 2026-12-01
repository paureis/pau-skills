# Things that bit the thirty-fifth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Q50:
- `/lean-subagent-dev` was again not in the session's skill list; the orchestrator followed the repository's SKILL.md.
- developers.openai.com, openai.com and platform.openai.com cannot be reached from the container. The codex facts came
  from the binary (`codex debug prompt-input`, `codex debug models`, a local mock server) and the codex SDK's type file.
  No token price could be read, so the check records charge hard stops.
- `codex login status` ignores a key in the environment, so it cannot be a login check; the key itself sits in the
  environment's network secrets, and runs get a placeholder `CODEX_API_KEY` that the proxy replaces.
- Reading a skill is not following it: gpt-5-mini never opened the skill, and two larger models read `SKILL.md` and
  skipped its one instruction. A canary must check both.
- The container restarted twice. The first three plan checks lost their reports; the reruns appended each finding to a
  scratchpad file as they went, and nothing was lost after that.
- Slice A's own registry tests used `codex` as an unknown id and pinned a claude-only registry, so slice B stopped on
  its first registration. Write registry tests with an id no later adapter will take.
- The orchestrator sent slice A to edit FORMAT.md, the pilot's contract, which the pilot's checker does not follow; it
  was reverted at merge. The engine's rule lives in REGISTRY.md.
- Committing the live check records broke two tests that asserted the tracked records file was empty; they now check
  that it is valid.
- A grandchild of a killed process can stay a zombie in this container (PID 1 is not an init), so a "process is gone"
  test reads its state in /proc.
- The worktree guard refused heredocs, chained git commands and a command that set HOME, as in batches 31 to 34.
