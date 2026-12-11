# Changelog

Versions are per plugin and live in `.claude-plugin/marketplace.json`. A change reaches users only when the version of
the plugin they installed is bumped.

## 2026-12-11: batch 43, skill-eval rounds cost exactly half up

- `skill-eval` (`verification` 0.16.4): the triggers mode read a run's `total_cost_usd` with
  `Math.round(x * 1e6)`, and the float multiply is not exact: 0.0001245 dollars came out as 124 micro-dollars, not
  125. It now reads the number's shortest decimal form and rounds once, half up, with integer arithmetic. A negative,
  non-finite or non-number cost counts as unknown, so the cap charges that run its hard stop instead of lowering the
  amount spent. The cost lines of the run, setup and blind modes round the same way, straight to cents, so 1.005
  dollars prints $1.01, not $1.00. The bundle goes to 0.27.7.

## 2026-12-11: harness audit, four hooks that got in the way

An audit of the instructions and hooks a session loads (the "unhobbling agent harnesses" review) found four places
where the hooks cost tokens or blocked work for no gain. The bundle goes to 0.27.6.

- `no-verify-guard` (`guards` 0.12.3): `HUSKY=0`, `SKIP=`, `LEFTHOOK=0`, `-c core.hooksPath` and
  `-c commit.gpgsign=false` no longer deny a read-only git command (`status`, `log`, `diff`, `show` and the like), which
  runs no hook. Any other subcommand, an alias included, keeps every check.
- `file-size-guard` (`guards` 0.12.3): archives are skipped by default: a text, log or data file named `archive` or
  `archives`, or in a folder of that name. Its own log recipe sends old entries to an archive file, which it then
  refused as it grew. `"checkArchives": true` checks them again. Code and test files are never treated as archives.
- `lazy-senior` hook (`planning` 0.13.2): no longer adds its ruleset to every subagent. Most subagents only search or
  review, and the roster's builder carries the same rules in its definition. `{"lazy-senior": {"subagents": true}}`
  turns the subagent copy back on. The skill, the hook README, `which-skill`'s `HOOKS.md` (`session-discipline`
  0.18.2) and the READMEs say so.
- `no-idle` (`agent-orchestration` 0.15.3): stays silent in a project whose own `.claude/settings.json` or
  `.claude/settings.local.json` registers a hook named `no-idle` (or `no_idle`, `noidle`), so the rule no longer
  arrives twice. `pau-skills-hooks` 0.9.3.

## 2026-12-09: skills-bench issue 2, skill-eval refuses Codex config files above a root

- `skill-eval` (`verification` 0.16.3): `setup` and `triggers` also refuse a root with `AGENTS.override.md`, `.agents`
  or `.codex` in it or above it, next to `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` and `.claude`. Codex reads
  `AGENTS.override.md`, project config in `.codex/` and skills in `.agents/skills/`, and paureis/skills-bench runs Codex
  under such roots. The refusals say "Claude Code or Codex files"; `ISOLATION.md`, `TRIGGERS.md` and the script header
  list all seven names. paureis/skills-bench issue 2.
- The entries of 2026-11-30 to 2026-12-01 moved to `docs/changelog/2026-W49.md`, since week 49 had ended. The bundle
  goes to 0.27.5.

## Older entries

Each earlier ISO week is in its own file in docs/changelog/, named `<year>-W<week>.md`; a week too large for one file
goes on in `<year>-W<week>-2.md`.

- [2026-W49: 2026-11-30 to 2026-12-06](docs/changelog/2026-W49.md)
- [2026-W48: 2026-11-23 to 2026-11-29](docs/changelog/2026-W48.md)
- [2026-W47: 2026-11-16 to 2026-11-22](docs/changelog/2026-W47.md)
- [2026-W46: 2026-11-09 to 2026-11-15](docs/changelog/2026-W46.md)
- [2026-W45: 2026-11-02 to 2026-11-08](docs/changelog/2026-W45.md)
- [2026-W44: 2026-10-26 to 2026-11-01](docs/changelog/2026-W44.md)
- [2026-W43, second part: 2026-10-23 to 2026-10-25](docs/changelog/2026-W43-2.md)
- [2026-W43: 2026-10-19 to 2026-10-22](docs/changelog/2026-W43.md)
- [2026-W42: 2026-10-12 to 2026-10-18](docs/changelog/2026-W42.md)
- [2026-W41: 2026-10-05 to 2026-10-11](docs/changelog/2026-W41.md)
- [2026-W40: 2026-09-28 to 2026-10-04](docs/changelog/2026-W40.md)
