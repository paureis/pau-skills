# Changelog

Versions are per plugin and live in `.claude-plugin/marketplace.json`. A change reaches users only when the version of
the plugin they installed is bumped.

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
