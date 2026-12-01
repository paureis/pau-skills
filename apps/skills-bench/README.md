# Skills Bench

Does a skill change the outcome of real tasks? The Skills Bench pilot (backlog item Q45) runs each task with and
without its skill, on one pinned model, within a cap, and measures the difference. It is built on the `skill-eval`
harness (`skills/verification/skill-eval/`), which keeps every run blind to the setup.

This folder is repository tooling, not a skill or a plugin: nothing here is installed.

## Files

- `bench.mjs`: the runner. `plan`, `run`, `judge`, `owner-sheet`, `owner-grades` and `export`; its header lists the
  options.
- `lib/run/`: the runner's modules (command line, tasks and contract 1 checks, plan and start rule, run, collecting
  results and grading, judge, owner sheet, export).
- `pilot.json`: the pilot's settings: tasks folder, skill folders, controls, runs per variant, cap, prices per run by
  difficulty, judge price, hard stop factor, parallel runs and run order. It names no model: `--model` is required.
  Its paths are relative to the repository root; money is a string of US dollars, such as `"0.15"`.
- `FORMAT.md`: the task, grader and results formats, and the owner sheet.
- `RUNBOOK.md`: the steps of a pilot round, B0 to B7, with every command.
- `FINDINGS.md`: what the pilot round `results/2026-11-28-5fd5/` showed, and what Q46 should change.
- `tasks/`, `variants/`, `analyse.mjs` and `results/` come from the other parts of Q45.
- `registry.json` and `engine/`: the skills the engine tests and where each comes from (`engine/registry.mjs`), and
  their tasks in the Q45 format with the engine's rule changes (`engine/tasks.mjs`); `engine/REGISTRY.md` has the
  formats.
- `engine/adapters/claude.mjs` and `engine/isolation.mjs`: the engine's runner adapter for the local claude command
  (auth login or api-key, one isolated headless run, reading its transcript) and its throwaway run folders;
  `engine/ADAPTERS.md` sets out the adapter interface and the isolation each auth mode gives.
- `engine/adapters/codex.mjs`: the runner adapter for the OpenAI Codex CLI (`codex exec --json`, an API key only,
  the cost from tokens), gated by a check record; `engine/adapters/process.mjs` holds the process code both share.
- `engine/canary.mjs` and `engine/CODEX.md`: the `adapter-check` command, a canary skill run with and without it
  that writes the check record a gated adapter needs, and the runbook for codex runs.
- `engine/results.mjs`, `summary.mjs`, `report.mjs` and `STATS.md`: read and check one experiment, work out per skill
  the with minus without differences with error bars, write the report, and the methods. Nothing compares one skill
  with another.
- `engine.mjs`, `engine.json` and `engine/ENGINE.md`: the engine's command line (`list`, `plan`, `run`, `run --resume`
  and `report`, with its modules `engine/args.mjs`, `plan.mjs`, `experiment.mjs`, `resume.mjs` and `records.mjs`),
  its settings, and the runbook: the settings, every command, the layout, the cap and start rule, the auth switch,
  resume, killing and cleanup.
- `design/`: the Q47 design prototypes (workbench, paper, os) on the pilot's numbers; `design/DESIGN.md` explains them.
- `app.mjs`, `app/` and `APP.md`: the Skills Bench app, a local web page for the engine (`app/server/` and its API in
  `app/API.md`, the page in `app/ui/`); `APP.md` says how to start it and what each screen shows.

## What a round does

1. `plan` lists the runs, the estimate, the hard stop per run and what the start rule needs per task, and refuses
   when the estimate passes the cap. It calls no model.
2. `run` gives each task its own skill-eval lab and run root, runs 3 runs per variant (`with`, `without`, and on the
   control tasks `broken` and `empty`), and starts a task only when what is spent, its runs at their hard stop and the
   judge reserve stay within `--max-usd`. Every run is graded by the task's `grade.mjs` on a copy of its folder.
3. `judge` asks one blind judge per task, scores mapped back to runs through skill-eval's key.
4. `owner-sheet` picks 10 runs for the owner to grade by hand; `owner-grades` reads the grades back.
5. `export` writes the round in contract 3, with machine paths, environment values and emails replaced.

The engine (`engine.mjs`, Q46) runs an experiment with no UI: each task of the selected registry skills with and
without its skill, n times, in seeded pairs, through the claude adapter in throwaway run folders. A pair starts only
when what is spent, the hard stops of the runs in flight and its own two hard stops stay within `--max-usd`. Every
run is graded by its task's `grade.mjs` (no judge), and the experiment folder is read back and reported per skill.

The app (`node apps/skills-bench/app.mjs`, Q48) runs the engine from a page on `127.0.0.1` and shows each skill's
results on their own; `APP.md` explains it.

The tests are `tests/skills-bench-runner*.test.mjs` and `tests/skills-bench-engine-*.test.mjs`, with a fake claude in
`tests/fixtures/skills-bench/runner/` and `tests/fixtures/skills-bench/engine/`; they never call a model.
