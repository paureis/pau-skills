# Skills Bench issue 2: engine follow-ups from Q46 and Q50

[Back to the backlog index](../BACKLOG.md)

**Skills Bench engine follow-ups** (`done` in paureis/skills-bench;
[paureis/skills-bench issue 2](https://github.com/paureis/skills-bench/issues/2), closed with a comment on where each
item went). The forty-first batch, merged as
[skills-bench pull request 15](https://github.com/paureis/skills-bench/pull/15), with one slice here merged as
[pull request 129](https://github.com/paureis/pau-skills/pull/129) and released as v0.27.5.

The owner's choices: codex token prices from the most reputable recent sources reachable (OpenAI's own pages could
not be reached from the container), a narrow Windows CI job for the run-folder tests, live codex checks within a $2
cap (about $0.21 spent), and the skill-eval change in both repositories.

## What shipped

- P (pau-skills): skill-eval's `INHERITED` lists Codex's config names (`AGENTS.override.md`, `.agents`, `.codex`) as
  well as Claude Code's, so a run root under any of them is refused. Release v0.27.5.
- B: codex runs keep `/tmp` and `$TMPDIR` read-only (`exclude_slash_tmp`, `exclude_tmpdir_env_var`) and write only to
  `<root>/.tmp`; `skillStarted` follows `cd` and shell globs, linear in a 1 MB command. The codex docs moved to
  `engine/CODEX-ADAPTER.md`.
- C: `usdMicros` rounds the decimal string exactly half up; a `windows-run-folders` CI job (Node 20 and 22); the
  no-network test preload covers dgram, worker threads, child processes and the common network programs.
- D: codex token prices in `engine.json`, a third live adapter check (2026-12-09, gpt-6-sol, pass, $0.08), and an
  app test on a real codex experiment built from live transcripts.
- V: skill-eval vendored again from v0.27.5; the engine's refusal hint lists every `INHERITED` name.
- The Windows job, on its first run, found what item 3 suspected: `GIT_CONFIG_GLOBAL` set to Node's `devNull`
  (`\\.\nul`) broke every git command on Windows, and a `cpSync` filter copied an excluded folder on Node 20. Both are
  fixed; the copy is now a walk that keeps symlinks and folder modes.
- 1,528 tests in skills-bench (1,527 pass, 1 root-only skip); every new test proven by mutation.

## How it went

Five slices in two waves (P, B and C; then D and V), each with a plan check that built it in a clone, one builder, and
a fresh reviewer per round. The spawn depth read 3; the main session started every agent.

- Worked: plan checks found 13 false assumptions in D's brief and 6 in V's before any build; the live adapter check
  proved the new sandbox flags; the Windows job paid for itself on its first run; a reviewer's old-versus-new harness
  caught a regression in the main session's own Windows fix before the merge.
- Did not: C took six review rounds on the no-network preload, each finding a new deliberate escape, until the bar
  was set to mistakes, not hostile code; B took five on speed and false counts. V's builder could not read pau-skills
  from its worktree, so the main session staged the files. Details in
  [things that bit the forty-first batch](things-that-bit/batch-41.md).

## Left

- pau-skills `skills/verification/skill-eval/skill-eval-triggers-count.mjs` rounds `total_cost_usd` with
  `Math.round(x * 1e6)`, the same half-up flaw as item 1 (listed as a known issue in v0.27.5).
- codex caches plugins with `AGENTS.md` under `<root>/home/.codex/.tmp`, which a run can reach.
- On a Windows machine whose profile holds `.codex` or `.claude`, run folders under `%TEMP%` are refused.
- Known limits in the pull request: `.` and `..` in `skillStarted` resolve by name, not on disk; the preload is a
  mistake catcher, not a sandbox; no test checks a read-only folder's mode order (tests run as root).
