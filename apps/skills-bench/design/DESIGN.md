# Skills Bench design directions (Q47)

Three clickable prototypes of the Skills Bench app (Q48), one per visual direction. The owner picks one; Q48 builds
the app in it. Open `index.html` in a browser straight from the file system: no server, nothing loaded from the
network.

## The directions

| Direction | Borrows from | Type | Density and color | Layout |
|---|---|---|---|---|
| `workbench` | T3 Code and Codex, the desktop agent IDE | `system-ui` for the chrome, monospace for data | Dense, drawn for the dark theme first. Graphite with one teal signal; the arms are a quiet blue and a quiet sand | A rail of experiments and runs, center tabs (Output, Changes, Files, Preview), a terminal pane, an inspector with the error bars. Compact collapses the rail to icons |
| `paper` | The Claude desktop app's calm and a lab notebook | Serif headings and body, tabular figures | Low, wide margins, drawn for the light theme first. Ink on paper with one vermilion accent | Results as Figure 1, a forest plot per skill with the paired mean as a diamond and flags as footnotes; with and without as facing pages; the log in a drawer; the side chat as margin notes. Compact drops the margin into the flow |
| `os` | An "Agentic OS" | `system-ui` with strong weight contrast, tabular figures | Medium, keyboard first. High-contrast monochrome with one orange | Each screen is a window; full mode tiles the focused window and the two last used, compact shows one. A dock, a status bar with background runs as processes, a command palette (Ctrl or Cmd+K, or the Commands button) |

All three have the same seven screens (an element with `data-screen` set to `skills`, `run`, `results`, `history`,
`settings`, `chat` or `share`), a light and a dark theme, a compact and a full window mode, and work at 1440x900 and
390x844.

## The click paths

The routes are the same in every direction (`#/results/tdd/page-slice`, and so on), so a link works in all three.

1. Skills: pick `tdd`, then Run: pick tasks, runs per task and a cost cap, then Start. The terminal (workbench), log
   drawer (paper) or log pane (os) prints the engine's own lines. Send to background: an indicator appears; open it,
   then Results.
2. Results for one task of one skill: Output (with and without side by side, each run's check details), Changes (the
   sample diff), Files, Preview (the share report in an `iframe srcdoc`), and the uplift with error bars: the Welch
   interval per task, the Newcombe interval for pass rate, the paired interval over the skill's tasks, and
   `byDifficulty`. Flags show as text where they occur: "no spread", the one-task flag and the low start rate of
   `bug-fix`.
3. History: the pilot round and its runs; open a run, then its Results.
4. Settings: one toggle for Claude login or API key (an empty password field, never stored), the model (the recorded
   id shown as data, and a free text field), the cost cap in US dollars.
5. The side chat, opened from Results: a fixed reply, labelled sample.
6. Share: a dialog that previews the static report and downloads it as one HTML file through a Blob.

## Measured and sample

Measured, from the pilot round `apps/skills-bench/results/2026-11-28-5fd5/` through `summarizeExperiment`: every
score, pass, interval, flag, start rate, cost, time, check detail and the round's model, auth, cap and spend. The
control arms (`broken`, `empty`) are left out. The pilot did not record isolation or a seed, and its id is a pilot
round id, not an engine experiment id; the data says so.

Sample, and labelled "sample" on screen: the terminal replay (the pilot's runs, timed by their measured seconds, under
the engine's start rule, in the line formats of `engine/experiment.mjs`), the runs started on the page, the diffs (the
task's reference fix; the pilot kept no diffs), the Files lists (the task's own `start/` and `reference/`), and the
chat reply.

`node apps/skills-bench/design/build-data.mjs` writes `data/`; `--check` says whether it is current.
`tests/skills-bench-design.test.mjs` checks the data, the links, that nothing loads from the network, the screens and
the formatting.

## The owner's answers (Q48)

Q48 built the app in `apps/skills-bench/app/` (see `../APP.md`) on these answers:
1. Workbench. Paper and os stay here as reference only.
2. No bars on the Skills list: each skill shows its own with minus without as text, in name order. Error-bar charts
   appear only inside one skill's Results.
3. Yes, the controls stay out of the app's data.
4. Full screen is a layout mode that hides the rail and the window chrome, and also asks the browser for full screen,
   guarded so it never throws.
5. and 6. Not answered; the app takes the proposals below (1 to 20 runs, the model as free text).

## Open questions for the owner

1. Which direction does Q48 build?
2. The Skills list shows each skill's own with minus without, in name order, each bar on its own axis with its range
   written next to it. Is that right, or should the list carry no bar at all, since two bars one above the other
   still invite a comparison?
3. The controls (`broken`, `empty`) stay out of the app's data. Is that right?
4. Full screen is the layout mode (full against compact); the browser's own full screen is a separate button. Is
   that right?
5. The prototype allows 1 to 3 runs per task, because the pilot has 3; the app allows 1 to 20. Fine?
6. The model is a free text field with the recorded id shown beside it, and no list of model names. Fine?

## What Q48 must keep, whichever direction is picked

- **The data contract.** The screens read the engine summary as `summarizeExperiment` returns it: `experiment` (id,
  times, adapter and version, auth, isolation, model, `modelsReported`, n, seed, parallel, cap, estimate, spent, hard
  stop factor), `level`, `problems`, and per skill `source`, `tasksDir`, `tasks` (each with `arms.with` and
  `arms.without`, `score`, `outcome`, `pass`), `paired`, `byDifficulty` (with `welch` when one task), `startRate`
  and `plan`. Runs are `result.json` records. Money is whole micro-dollars, shown with all six decimals on Results
  and History and in the engine's short form in the terminal, never through float maths.
- **Decision 39.** Skills in name order by code unit. Each figure and each table row holds one skill, on that
  skill's own axis. No shared axis, no ranking, no sort by result, no overall figure. Every piece of content that is
  not measured carries a visible "sample" label.
- **Theme and window mode.** The theme follows `prefers-color-scheme` until a person picks light or dark; the pick is
  kept in `localStorage`, and the page still works when storage is refused. Compact and full are kept the same way.
  The Fullscreen API call is guarded and never throws.
- **Accessibility.** Real links and buttons, visible focus, `aria-pressed` on toggles, tabs with `aria-selected` and
  arrow keys, focus moved to the screen heading on a route change, Escape closes overlays, contrast at WCAG AA in
  both themes, and no motion under `prefers-reduced-motion`. Arms are told apart by their labels, never by color alone.
- **Static share.** The share report is one HTML file with its CSS inline that loads nothing.
