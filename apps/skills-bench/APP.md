# Skills Bench app

A local web app for the Skills Bench engine (Q48), in the workbench direction of `design/`. It lists the registry's
skills with their last results, starts and follows engine experiments, reads every experiment and pilot round, shows
one task of one skill with and without the skill, answers questions about a result, and makes the static share
report. It runs on your machine only: the server listens on `127.0.0.1`.

## Start it

```bash
node apps/skills-bench/app.mjs [--port <n>] [--runs <dir>] [--settings <file>] [--results <dir>] [--plugins <dir>] [--plugins-state <file>] [--pass-env <NAME>...]
```

Then open the address it prints, `http://127.0.0.1:4848/` by default. Node 20+, nothing to install.

- `--port`: default 4848; 0 picks a free port.
- `--runs`: the engine's runs folder, default `~/.skills-bench/runs`. It must be outside the repository: the app
  refuses a folder inside it, as the engine does, so run output never lands in a commit.
- `--settings`: the engine settings, default `apps/skills-bench/engine.json`; they name the registry.
- `--results`: the pilot rounds, default `apps/skills-bench/results`.
- `--pass-env`: variables passed on to every engine run and to the side chat. `HOME`, `ANTHROPIC_` and `CLAUDE_`
  names are refused: the app sets the login of every run itself.
- `--plugins`: the plug-ins folder, default `apps/skills-bench/plugins`.
- `--plugins-state`: where the plug-ins' on/off state and settings are kept, default
  `<runs>/.skills-bench-plugins.json`. A file inside the repository is refused.

Stop it with Ctrl+C: it stops every running engine with SIGINT, so each records its aborted runs, and exits. Closing
the page never stops a run.

## The screens

The page is `app/ui/`: `index.html`, two style sheets and classic scripts with no build step. Routes are hash links
(`#/results/<experiment>/<skill>/<task>`), so every screen can be bookmarked.

- **Skills**: one row per skill of the registry, in name order. Each row is that skill alone: its source, task count,
  with minus without over its own tasks as text (the paired interval and its flag, and the experiment it comes from,
  or "no result yet"), the adapter that experiment ran and start rate. No chart: two figures one above the other would
  invite a comparison. Below the table, the selected skill's tasks with their last results and that adapter.
- **Run**: pick a skill, its tasks, runs per task (1 to 20) and a cost cap (the Settings cap by default, $15 when
  Settings holds none). The estimate comes from the engine's own plan; a plan over the cap cannot start, and neither
  can a run with no model set. Start spawns the engine; its own lines show in the terminal pane. Stop sends SIGINT;
  Send to background lets it run while you look elsewhere. The jobs button at the top lists every job of this app,
  finished ones too; Open shows one in the terminal again, Results opens its experiment.
- **Results**: one task of one skill in one experiment, its adapter named under the heading. Output (with and without
  side by side: summary numbers, then each run's facts with its adapter, grade checks and final text), Changes (a
  run's diff), Files (a run's files) and Preview (the share report). A plug-in that is on can add a panel above the
  tabs with export buttons for this task or the whole experiment. The inspector on the right holds that one skill's
  error bars on its own axis: the Welch interval per task, the paired interval over its tasks, the current task's pass
  rate (Newcombe), by difficulty, start rate and flags.
- **History**: every experiment and pilot round, newest first, with model, adapter, auth, isolation and spent of cap.
  Open one for its runs, one table per skill; open a run for its detail. A stopped experiment shows the engine's
  resume command.
- **Settings**: the auth switch, the model and the cost cap, kept in this browser. Below them, when any plug-in is
  present, the Plug-ins section: each plug-in's switch and, when it is on, its settings.
- **Ask about this result**: a side panel on Results. It asks the local `claude` command one question about the task,
  with its prompt, numbers, checks, final texts and diffs as data and no tools, at most $0.20 and 120 s an answer.
- **Share**: a dialog that previews the static report of an experiment, a task or a run, and downloads it as one HTML
  file that loads nothing.

Top bar: a light or dark theme (the system's until you pick one), Compact (the rail as icons) and Full screen (no
rail, top bar or status bar, with an Exit full screen button; it also asks the browser for full screen). The theme
and layout are kept in this browser; the page works when the browser refuses storage.

## Plug-ins

Extras that are not about testing skills are plug-ins, not core (decision 39). A plug-in is a folder in
`apps/skills-bench/plugins/` (or `--plugins`) with a manifest and a server module. It may add folder settings, a
panel on Results and an exporter that writes one experiment, or one task of one skill, as files under one folder the
app owns inside a folder you pick. It adds no route and no script to the page: the app draws what its manifest
declares.

Every plug-in is off until you turn it on in Settings; one that is off is never loaded. The on/off state and settings
are kept in the plug-ins state file (`--plugins-state`, by default in the runs folder), never in the browser.

Trust: a plug-in's code runs inside the app with your rights. Turn on only what you trust. Each add-on's README is in
its own folder. [app/PLUGINS.md](app/PLUGINS.md) is the contract.

## Auth and isolation

The Settings switch picks how runs log in. Off is your Claude login: each run uses your real HOME (`real-home`
isolation), a weaker isolation, since a run can read your home folder; when the app was started with
`CLAUDE_CODE_OAUTH_TOKEN` set, runs get an empty HOME with that token instead. On is an API key: each run gets an
empty HOME (`empty-home`) and the key. Type the key in Settings to send it to the app, which holds it in memory until it stops or you press
Forget; it is never written, logged, returned or kept in the browser. Without one, the app's own `ANTHROPIC_API_KEY`
is used. `engine/ADAPTERS.md` sets out what each mode hides.

## Where the data comes from

Every number is the engine's: the server reads each experiment with `engine/results.mjs` and gives the page exactly
what `summarizeExperiment` returns, and the page only formats it. Money is whole micro-dollars, shown with six
decimals. Engine experiments come from the runs folder; their runs keep their final text, diff and files.

The pilot round (`results/2026-11-28-5fd5/`) is read as engine records and listed as a pilot round. It shows its
measured numbers, checks, costs and flags, without the control arms. It kept no output, diffs or files, so Output,
Changes and Files say so; nothing stands in for them. Its id is a pilot round id, and it recorded no isolation or seed.

## Security in short

The server binds to `127.0.0.1`, checks the `Host` and `Origin` of every request, needs a per-start token on every
request that changes something, checks every field, runs nothing through a shell and sends a strict Content Security
Policy: the page loads only its own files, with no inline script or style. `app/API.md` has every route and rule.

The tests are `tests/skills-bench-app-*.test.mjs`; the UI's are `tests/skills-bench-app-ui-*.test.mjs`.
