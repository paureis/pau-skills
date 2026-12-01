# Running a Skills Bench engine experiment

`node apps/skills-bench/engine.mjs` runs an experiment with no UI. It picks skills and tasks from the registry, runs
each task with and without its skill n times through an adapter (claude unless chosen otherwise), in throwaway run
folders, within a cap, grades every run with the task's code grader, writes the experiment folder and prints the with
minus without report.
Each skill is measured only against its own runs without it: nothing compares one skill with another (decision 39).
Nor is a run on one agent ranked against a run on another: nothing pools or compares experiments of different adapters.

The code: `engine.mjs` (the command line), `engine/args.mjs` (arguments and settings), `engine/plan.mjs` (selection,
prices, the seeded plan, `list` and `plan`), `engine/experiment.mjs` (run, the start rule, killing),
`engine/resume.mjs` (resume), `engine/records.mjs` (the records, the engine's own checks, atomic writes),
`engine/adapters/index.mjs` (the adapter registry) and `engine/adapter-checks.mjs` (the check record gate). It
uses the merged modules as they are: registry and tasks (REGISTRY.md), the adapter and run folders (ADAPTERS.md),
and reading and reporting (STATS.md).
The tests are `tests/skills-bench-engine-run.test.mjs`, `-run-adapter.test.mjs`, `-e2e.test.mjs`, `-resume.test.mjs`,
`-adapters.test.mjs` and `-gate.test.mjs`, with a fake claude and stub adapters (codex's tests: CODEX.md); they never call a model. Node 20+,
standard library only.

Rules that hold everywhere:

- No API key or other environment value is ever printed or stored. `experiment.json` records the `--pass-env`
  names, never their values.
- The runs folder must be outside the repository; a run refuses one inside it.
- Money is whole micro-dollars (1 US dollar is 1,000,000). Settings and options take US dollars as text, such as
  `0.15`, with at most 6 decimals.
- Graders are code only (each tasks folder's `grade.mjs`); there is no judge.

## Settings: apps/skills-bench/engine.json

```json
{ "format": "skills-bench-engine/1", "registry": "apps/skills-bench/registry.json", "adapter": "claude", "auth": "login",
  "n": 3, "usdPerRun": { "simple": "0.15", "medium": "0.35", "complex": "0.90" }, "hardStopFactor": 2, "parallel": 4,
  "allowTools": [], "adapterChecks": "apps/skills-bench/engine/adapter-checks.json", "usdPerMillionTokens": {} }
```

- `registry`: the registry file, relative to the repository root, or absolute.
- `adapter`: an id in the adapter registry (`engine/adapters/index.mjs`), the default for `run --adapter`:
  `"claude"` or `"codex"` (`run --adapter codex`, CODEX.md).
- `auth`: one of the auth modes of that adapter (claude: `"login"` or `"api-key"`), the default for `run --auth`. With
  an adapter that is not registered, it is checked against the modes of every registered adapter.
- `adapterChecks` (optional): the check record file, relative to the repository root, or absolute. Default
  `apps/skills-bench/engine/adapter-checks.json`. See The check record gate.
- `usdPerMillionTokens` (optional): the token prices of each model, for an adapter whose agent reports tokens, not
  dollars. An object from model id to `{ "input", "cachedInput", "output" }`, each a string of US dollars per million
  tokens above 0 with at most 6 decimals. A model id is 1 to 200 letters, digits and `. _ : @ / [ ] -`, starting with a letter or digit. A
  missing or unknown price is a problem. The price of the run's model goes to the adapter's `read`; claude reports
  dollars and does not use it. codex reports tokens: with no price for its model, a finished run is charged its hard stop.
- `n`: runs per arm per task, 1 to 20. `hardStopFactor`: 1 to 10. `parallel`: runs at once, 1 to 100.
- `usdPerRun`: the price of one run of each difficulty, a string of US dollars above 0.
- `allowTools`: tool rules added to every task's own `allowTools`, without duplicates.

Every command but `run --resume` takes `--settings <file>` to use another settings file; a resume uses what the
experiment recorded. A bad file is refused with every problem listed.
Unknown keys are refused, so a typo is never ignored.

## Commands

Exit codes: 0 done; 1 refused or failed; 2 usage. No arguments prints the usage and exits 2.

```bash
node apps/skills-bench/engine.mjs list
```

Each registry skill, its source (`repo <path>`, `folder <path>`, or `git <url> at <commit> path <path>`) and its task
ids. It starts no agent and resolves no source, so it never clones.

```bash
node apps/skills-bench/engine.mjs plan --model <id> [--skill <name>]... [--task <id>]... [--n <n>] [--max-usd <x>] [--price <difficulty>=<usd>]...
```

One line per task (runs, pairs, price, hard stop per run, estimate), the price and hard stop of each difficulty, the
totals and the start rule. It refuses when the estimate passes `--max-usd`, and starts no agent.

```bash
node apps/skills-bench/engine.mjs run --model <id> --runs <dir> --max-usd <x> [--adapter <id>] [--auth login|api-key] [--skill <name>]... [--task <id>]... [--n <n>] [--parallel <k>] [--seed <s>] [--price <difficulty>=<usd>]... [--pass-env <NAME>...]
```

Runs a new experiment in a new folder under `--runs`. `--skill` and `--task` pick from the registry (all of it when
neither is given); one that names nothing is refused. `--seed` fixes the run order; without it a random seed is
picked and recorded. `--adapter` picks the adapter (default: the settings' `adapter`); an id that is not registered
is refused (exit 1) with nothing written. `--auth` takes `login` or `api-key`; without it the auth is the settings'
`auth` when the adapter takes it, else the adapter's first mode. A mode the adapter does not take is refused by its
login plan. `--pass-env` passes more variables on to every run by name (it may not name `HOME` or an `ANTHROPIC_` or
`CLAUDE_` variable other than the auth mode's own; for codex, also an `OPENAI_` or `CODEX_` one).

```bash
node apps/skills-bench/engine.mjs run --resume <experiment folder> --max-usd <x> [--adapter <id>] [--pass-env <NAME>...]
```

Goes on with a stopped experiment; see Resume.

```bash
node apps/skills-bench/engine.mjs report <experiment folder> [--write]
```

Reads the folder (`readExperiment`), works out the numbers (`summarizeExperiment`) and prints the report, then
`----- summary.json -----`, then the summary as JSON. With `--write` it writes `REPORT.md` and `summary.json` into the
experiment folder instead. Exit 1 when the folder cannot be read. Problems with single runs are listed in the report.

## Prices, the cap and the start rule

- The price of a difficulty is the `usdPerRun` default, or its `--price` when that is higher: a `--price` below the
  default changes nothing. A difficulty without `--price` keeps its default.
- The hard stop of a run is `hardStopFactor` x the price of its difficulty, given to the adapter as
  `maxBudgetMicros`. An adapter with `stopsOnCost` true has its agent stop itself there: claude takes it as
  `--max-budget-usd` and checks it after a call, so one run can pass it. An adapter with `stopsOnCost` false (codex) is
  stopped only by the task's timeout. Either way the engine records the real cost, says so in a note
  (`note: it cost $X, above its hard stop $Y`), and counts it in what is spent. When the spend passes the cap, the end
  line says `(over the cap: <id> checks the hard stop after a call)`, or for an adapter that does not stop on cost
  `(over the cap: <id> runs are not stopped on cost; only the timeout stops them)`.
- The estimate is every planned run at the price of its difficulty. `run` refuses an estimate over `--max-usd`.
- Runs go in pairs: one with and one without the skill, same task, same n. The pair order is shuffled with the seed,
  and so is the order within each pair. A task's n counts its pairs in that order, so `<n>/` follows the plan.
- Start rule: a pair starts only when spent + the hard stops of the runs in flight + 2 x the pair's hard stop is at
  most the cap. While runs are going, a pair that does not fit waits for one to end; when nothing runs and it still
  does not fit, it is not run and the next pair is tried. So the with and without arms of a task stay equal. The
  first time a task's pair is not run, a line says so: `<skill>/<task>: not run: the cap does not fit the next pair`.
- A run with no cost is charged its hard stop: `chargedMicros` is `costMicros`, or `hardStopMicros` when there is no
  cost. A finished run with no cost line has its hard stop as its cost; a run that did not finish has
  `costMicros: null`. `spentMicros` is the sum of `chargedMicros`.
- A task's status ends as `done` (every pair ran), `partial` (some ran), `not run (cap)` (none fitted), or `failed`
  (a setup error stopped it, with a `reason`). An experiment stopped by a signal leaves the tasks it did not reach
  `planned` or `partial`.

## The auth switch

`--auth` (default: `auth` in the settings) is the adapter's (ADAPTERS.md, Auth modes):

- `api-key`: needs `ANTHROPIC_API_KEY` set; every run gets an empty HOME and only that key. Isolation `empty-home`.
- `login` with `CLAUDE_CODE_OAUTH_TOKEN` set: an empty HOME and only the token. Isolation `empty-home`.
- `login` without the token: the runs use your HOME and its login. Isolation `real-home`, a weaker isolation; name it
  in any report.

Before anything is written, the adapter's login check (for claude, `claude auth status`) is run with the HOME and
variables the runs will get. No login, a
missing key or a `--pass-env` that names another login refuses the run. The auth mode and isolation are in
`experiment.json` and every `result.json`.

## What run does, in order

1. Checks, with nothing written and nothing spent until all pass: the runs folder is outside the repository and
   `--max-usd` is given; the adapter is registered; the registry and the selected tasks load with no problem; the
   login check; the agent's version and the check record gate; the estimate
   against the cap; each repository and folder skill resolves, its `SKILL.md` names it, and its folder holds no link
   (a copied link could lead out of the snapshot).
2. Makes the experiment folder `<runs>/<yyyy-mm-dd>` (the UTC date it starts), or the first free `-2` to `-9999`.
3. Resolves each skill (a git source is cloned into `<runs>/.cache/git/`) and copies it once to
   `<runs>/.cache/<experiment id>/skills/<name>/`. Every with run installs from that copy, so a source that changes
   during the experiment, or a shared clone checked out at another commit, cannot change what later runs get. A git
   source needs the cache, so it is resolved only now; when one fails (or holds a link), its tasks are recorded as
   failed with the reason and the engine stops before any run starts.
4. Writes `experiment.json` before the first run, and again after every change, through a temp file and a rename.
5. Runs the pairs under the start rule, at most `parallel` at once. Each run: a new run folder in the temp folder
   (the with arm installs the skill before the first commit and adds it with `add -f`, so a `.gitignore` in `start/`
   cannot keep it out of git); the run, its transcript written to `<n>/transcript.jsonl`; the grade, when it
   finished, on a copy of its folder; `changes.diff` and `files/` saved without the adapter's `projectDirs`
   (`.claude` for claude) in both arms; the engine's own checks; `result.json`; then the run folder is removed. The
   root of each run folder is listed in `experiment.json` `runFolders` while the run goes.
6. Prints what was spent against the cap, each task's status, and the report command to run next.

## The layout

```
<runs>/
  .cache/git/<12 hex>/                     clones of git sources
  .cache/<experiment id>/skills/<name>/    the skill snapshots
  <experiment id>/
    experiment.json
    <skill>/<task>/<with|without>/<n>/
      result.json  transcript.jsonl  changes.diff  files/
```

`experiment.json` holds the E4 fields STATS.md reads (id, times, adapter and its version, auth, isolation, model,
`modelsReported`, n, seed, parallel, cap, estimate, spent, hard stop factor, prices, skills and tasks) plus `settings`,
`registry`, `allowTools` (the settings' tool rules), `passEnv` (names), `runFolders`, `adapterCheck` (the check record
that allowed the run, or null for an adapter that needs none), `tokenPriceMicros` (the settings' price of the
requested model as `{ input, cachedInput, output }` micro-dollars per million tokens, or null), and per task
`hardStopMicros`,
`contentSha256` (a sha256 of its prompt, tool rules, allowed words, time limit, slug, difficulty, start folder and
grader) and a `reason` when it failed.
`result.json` holds the run's facts: the folder's skill, task, arm and n, difficulty, adapter, auth, isolation,
model, `modelReported`, `startedAt`, `seconds`, `finished`, `exit`, `signal`, `timedOut`, `aborted`,
`resultSubtype`, the money, turns, tool calls, denials, `skillStarted`, and `grade` or `gradeError`. Before it writes
one, the engine checks that `skillStarted` is true or false, `denials` is a whole number, and `gradeError` is text
when there is no grade; before it writes `experiment.json`, that every task status is one of the six above.

## Killing

- SIGINT (Ctrl-C) or SIGTERM: the engine aborts every running run, and the adapter kills each run's process group
  (SIGTERM, then SIGKILL 2 s later). Each such run is recorded as not finished (`aborted: true`), its run folder is
  removed, no new run starts, and the engine exits 1 with the resume command. A run whose own process left its group
  can still be running; see ADAPTERS.md.
- A SIGKILL of the engine (or a crash, or a closed machine) cannot be caught. Its runs keep going, and a real agent
  keeps spending, up to its hard stop or its timeout. Their run folders stay in the temp folder. Find the agent's
  processes (`ps`) and stop them, then resume.
- Killing one run's agent does not stop the engine: that run resolves with its signal, is recorded as not finished,
  and the engine carries on.

## Resume

Run the same experiment again with `run --resume <experiment folder> --max-usd <x>`. `--max-usd` is the cap for the
whole experiment, what was spent included. An `--adapter`, `--model`, `--auth`, `--n`, `--seed`, `--skill` or
`--task` that differs from the experiment is refused, and so is a login that now gives another isolation. So every run
of an experiment gets the same setup:

- The settings are the experiment's own: its registry, tool rules, prices and hard stop factor, as recorded in
  `experiment.json`. `run --resume` takes no `--settings`, `--price` or `--runs` (a usage error).
- A task whose prompt, tool rules, allowed words, time limit, slug, difficulty, start folder or grader changed since
  the experiment began (its `contentSha256` differs) is refused.
- The runs get the `--pass-env` names the experiment recorded. Give `--pass-env` with the same names, or none; a
  different list is refused.
- The adapter is the one the experiment recorded; one that is not registered any more is refused. The price of
  tokens is its `tokenPriceMicros` (none in an experiment from before it, which still resumes).
- For an adapter that needs a check, the experiment's `adapterCheck` must still be a valid passing record for its
  adapter and model, else resume is refused. The records file is not read again. When the installed agent's version
  differs from the record's, a `warning:` line says so.
- The cap check adds each run left at its hard stop to what was spent, as the start rule does, and refuses with
  nothing written when that passes `--max-usd`.

- A run whose `<n>/result.json` exists is skipped.
- A `<n>/` with no `result.json` (the engine was stopped during its run) is not run again: it gets a `result.json`
  from what `<n>/` holds. A missing or empty transcript gives `finished: false`, `costMicros: null`,
  `seconds: null`, and `chargedMicros` equal to the hard stop. Otherwise `finished`, the cost and the rest come from
  the transcript, and `seconds` is the result line's `duration_ms` rounded (0 without it) when it finished, null when
  not. Its grade is null, with `gradeError` "the experiment stopped before this run was graded". A transcript the
  adapter cannot read (a line such as `null`) counts as a run that did not finish, charged its hard stop.
- Such a run whose transcript shows the Skill step but which did not finish keeps `skillStarted: true`. It counts in
  the skill's start rate.
- What is spent is worked out again from every `result.json`. The other runs go on under the start rule.
- A task that failed on a setup error is tried again; one whose skill could not be resolved stays failed.
- After a resume, every `<n>/` holds a `result.json`, so `readExperiment` lists no missing one.
- The skill snapshots in `<runs>/.cache/<experiment id>/` must still be there; resume refuses without them.

## The check record gate

An adapter whose `needsCheck` is true may run only when a passing check record exists for it and the model. claude
needs none, and a claude run never reads the records file. The code is `engine/adapter-checks.mjs`.

- The records are in the file the settings' `adapterChecks` names, tracked in the repository:
  `{ "format": "skills-bench-adapter-checks/1", "checks": [] }`. A missing file is an empty list; bad JSON, another
  format or any bad record refuses the run with every problem listed.
- A record is exactly `{ adapter, agentVersion, model, date, pass, chargedMicros, with, without }`: the adapter's id,
  what its `version()` printed, the model id, the time as `toISOString` writes it (`2026-12-01T09:30:00.000Z`),
  true or false, the whole micro-dollars the check cost, and for each arm `{ finished, skillStarted, followed }` of
  true or false. Any other key is refused, so no account data can ride in.
- Of the records for the adapter and the model, the newest by `date` decides (on a tie, the later in the list). None
  refuses the run, naming the command that makes one:
  `node apps/skills-bench/engine.mjs adapter-check --adapter <id> --model <m> --max-usd <x> --runs <dir>`. A newest
  record that failed refuses it, naming its date. A passing one is copied into `experiment.json` as `adapterCheck`.
- An agent version other than the record's `agentVersion` is a `warning:` line, not a refusal.
- The gate runs after the login check and before anything is written.
- The `adapter-check` command, which runs the canary check and appends a record, pass or fail: CODEX.md.

## Cleanup

- The engine removes each run folder when its run ends, also after SIGINT or SIGTERM. It can remove only folders it
  made itself in the same process.
- After a SIGKILL or a crash, the run folders that were in use stay in the temp folder (`r-*` folders). Resume prints
  each one still listed in `runFolders` with "remove it by hand"; it never deletes one itself. Remove each with
  `rm -rf <folder>` once no agent runs in it.
- `<runs>/.cache/<experiment id>/` is needed by resume. Remove it when the experiment is done and reported.
  `<runs>/.cache/git/` holds clones that a later experiment can use again; remove it at any time.
- An experiment folder holds only what the run wrote. Keep it as long as you need its report.
