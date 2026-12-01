# Changelog

Versions are per plugin and live in `.claude-plugin/marketplace.json`. A change reaches users only when the version of
the plugin they installed is bumped.

## 2026-12-01: Q52, skill-eval hides skill names outside the Skill calls

- `skill-eval` (`verification` 0.16.2): a letter, `bundle.md`, the default `actions` view and the refusals `run` prints
  no longer name the skill under test, or any skill a run started, outside the Skill calls: in the final message, a
  subagent's description, a command on `.claude/skills/<name>`, a commit subject, the diff and the ignored-file names.
  Each name becomes `[removed]`. The skill under test and any name with a character outside a-z are replaced
  everywhere; a plain-word name is replaced only next to "skill", after a `/` or as `Skill(...)`. Only the name goes,
  never the whole message. Reads, searches and listings of `.claude/skills/` are dropped and the steps renumbered. A
  run that stopped with no step left once those are out is a dropout, not a letter saying "No tool calls.". New
  module `skill-eval-redact.mjs`; `ISOLATION.md` lists what the replacement cannot hide. `actions` falls back to a
  transcript's own names when the runs folder's `plan.json` is not a skill-eval plan. Q52.
- Tests: the triggers round test "is a failed run that costs nothing" no longer depends on timing. The fake's sabotage
  run and the run named by `FAKE_TRIGGERS_BREAK_AFTER` wait for each other, so the round's copies and the removal of
  `pack-boxes` always happen in the same order. Q52.

## 2026-12-01: Q51, Skills Bench in its own repository

- The Skills Bench moved to [paureis/skills-bench](https://github.com/paureis/skills-bench), with its history (a
  subtree split of `apps/skills-bench/`). This repository no longer holds `apps/skills-bench/`, its 57 test files or
  their fixtures, so `npm test` drops from 2,929 to 2,269 tests. The new repository vendors skill-eval's core and pulls
  `tdd` and `bug-fix` from this repository at a pinned commit as its example set. Q51.
- No plugin changed, so no version bump and no release.

## 2026-12-01: Q50, Skills Bench runs on Codex

- In `apps/skills-bench/`, repository tooling that is not installed: the engine's runner is now picked from a registry
  of adapters (settings `adapter`, `run --adapter`), and the second adapter runs the OpenAI Codex CLI
  (`engine/adapters/codex.mjs`). Codex logs in with an API key only, under an empty `CODEX_HOME` per run, and its shell
  does not inherit the key. It reports tokens, never dollars, and has no budget flag: the cost comes from a per-model
  token price in the settings (`usdPerMillionTokens`), and a codex run is stopped by its timeout, never on cost. Q50.
- An adapter other than claude runs only after it passes a canary check with that model: `engine.mjs adapter-check`
  runs a skill whose body asks for a file holding a random token, once with the skill and once without. It passes
  only when the run with the skill read `SKILL.md`, wrote the token and finished, and the run without it did neither.
  Records go to `engine/adapter-checks.json`; `engine/CODEX.md` is the runbook. Live checks with codex-cli 0.172.0:
  `gpt-6-sol` passed, `gpt-6.2-sol` read the skill and did not follow it, so the gate refuses it. Q50.
- The app shows which adapter ran each experiment in History, Results and Skills, its own runs stay on claude, and the
  Settings model hint names the newest claude experiment. Nothing compares runs of different adapters (decision 39).
- No plugin changed, so no version bump and no release.

## 2026-12-01: Q49, Skills Bench plug-ins and the Obsidian export

- New in `apps/skills-bench/`, repository tooling that is not installed: a plug-in system for the Skills Bench app.
  A plug-in is a folder in `apps/skills-bench/plugins/` with a manifest and a server module; it may add a panel, a
  command and an exporter, never a server route. Plug-ins are off until turned on in Settings, a plug-in that is off is
  never imported, and the app works as before with none present. The core owns fixed routes (`GET /api/plugins`,
  `POST /api/plugins/<name>/enabled`, `/settings`, `/export`) behind its Host, Origin, token and field checks, and
  writes every exported file itself, under one folder it owns, refusing links. `app/PLUGINS.md` is the contract. Q49.
- The first add-on, `plugins/obsidian/`, writes results into an Obsidian vault: `wiki/<skill>/` (a note per skill and
  per task), `outputs/<skill>/` (a note per run: without is before, with is after) and `raw/<skill>/` (result,
  transcript and diff copies). One skill per note, name order, no index note and nothing that holds two skills
  (decision 39). It needs only Node and never reads the vault. Q49.
- No plugin changed, so no version bump and no release.

## 2026-12-01: Q48, the Skills Bench app

- New in `apps/skills-bench/`, repository tooling that is not installed: the Skills Bench app, in the workbench
  direction the owner picked from Q47. `node apps/skills-bench/app.mjs` serves it on 127.0.0.1 only, with a per-start
  token, Host and Origin checks and a strict content security policy. Skills lists each skill's own with minus without
  as text, in name order, with no bars; Run plans and starts engine experiments within a cap and streams their output
  to a terminal pane, in the background if wanted; Results shows the output with and without the skill side by side,
  each run's diff and files, and one skill's error bars; History reads every experiment and the pilot round; Settings
  holds the login or API key switch (the key stays in memory, never on disk), the model and the cap. A side chat asks
  the local claude about a result with no tools, and Share exports one static HTML report. `APP.md` and `app/API.md`
  describe it. Q48.
- No plugin changed, so no version bump and no release.

## 2026-11-30: Q47, Skills Bench design directions

- New in `apps/skills-bench/design/`, repository tooling that is not installed: three clickable static prototypes of
  the Skills Bench app, `workbench` (a desktop agent IDE), `paper` (a lab notebook) and `os` (tiled windows, a dock
  and a command palette). Each has the same seven screens (Skills, Run, Results, History, Settings, side chat, Share),
  a light and a dark theme, compact and full window modes, and opens from file:// with no network request. Every
  number comes from the pilot round `2026-11-28-5fd5` through the engine's own summary; content the pilot did not keep
  is labelled sample. `build-data.mjs` writes the data and `--check` finds stale files. `DESIGN.md` lists the open
  questions for the owner, who picks one direction before Q48. Q47.
- No plugin changed, so no version bump and no release.

## 2026-11-30: Q46, the Skills Bench engine

- `skill-eval` (verification 0.16.1): no blind reader sees which skill a run started. The letters, the judge's
  bundle.md, `actions` and the refusals `run` prints leave out a run's Skill calls, its refused Skill calls and the
  offered skills, and the remaining steps are numbered from 1. `actions --all` shows the full view, for use after
  my-read.md is written. Q46.
- New engine in `apps/skills-bench/engine/`, repository tooling that is not installed: a registry of skills from this
  repository, other git repositories (pinned to a commit) or local folders (`registry.json`, `engine/registry.mjs`),
  tasks in the Q45 format without the pilot's tdd and bug-fix rules (`engine/tasks.mjs`), a runner adapter for the
  local `claude` command with a login or API key switch (`engine/adapters/claude.mjs`), throwaway run folders kept
  apart from the user's git config (`engine/isolation.mjs`), paired differences with error bars per skill and the
  skill's start rate (`engine/summary.mjs`, `engine/report.mjs`), and the experiment runner and command line
  (`engine.mjs`). Nothing compares one skill with another. Q46.
- Skills Bench pilot: `analyse.mjs` leaves out a result.json whose difficulty differs from round.json and lists it
  under Problems, a test rebuilds the committed pilot REPORT.md byte for byte, and the bug-fix rubric's criterion 3
  no longer counts the run's own branches and commits as unrelated changes. Q46.
- The entries of 2026-11-23 to 2026-11-28 moved to `docs/changelog/2026-W48.md`, since week 48 had ended. The bundle
  goes to 0.27.3.

## Older entries

Each earlier ISO week is in its own file in docs/changelog/, named `<year>-W<week>.md`; a week too large for one file
goes on in `<year>-W<week>-2.md`.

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
