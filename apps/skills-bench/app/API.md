# Skills Bench app: the server and its API

`node apps/skills-bench/app.mjs` starts a server on `127.0.0.1` for the Skills Bench engine. It serves the UI folder
`apps/skills-bench/app/ui/` and the JSON API below. Node 20+, standard library only.

```bash
node apps/skills-bench/app.mjs [--port <n>] [--runs <dir>] [--settings <file>] [--results <dir>] [--plugins <dir>] [--plugins-state <file>] [--pass-env <NAME>...]
```

- `--port`: default 4848; 0 picks a free port.
- `--runs`: the engine's runs folder, default `~/.skills-bench/runs`, made if missing. One inside the repository is
  refused (exit 1), with the engine's own check.
- `--settings`: default `apps/skills-bench/engine.json`. It is passed to the engine and gives the registry.
- `--results`: default `apps/skills-bench/results`. Each folder in it with a `round.json` is a pilot round.
- `--pass-env`: names passed on to every engine run and to the side chat. `HOME` and `ANTHROPIC_` or `CLAUDE_` names
  are refused: the app sets the login of every run itself.
- `--plugins`: the plug-ins folder, default `apps/skills-bench/plugins`, read once at start. `PLUGINS.md` is the
  contract.
- `--plugins-state`: the plug-ins' on/off state and settings, default `<runs>/.skills-bench-plugins.json`. One inside
  the repository, or in a folder that does not exist, is refused (exit 1).

It prints `Skills Bench on http://127.0.0.1:<port>/` and the runs folder, never the token. Exit codes: 0 done (after
SIGINT or SIGTERM), 1 refused, 2 usage. On SIGINT or SIGTERM it stops taking connections, sends SIGINT to every
running engine (so it records aborted runs and removes its run folders), waits up to 60 s for each (then SIGTERM),
and exits 0. Closing the page never stops a run: runs belong to the server.

The code is in `apps/skills-bench/app/server/`: `http.mjs` (server, headers, static files), `security.mjs` (the
checks), `api.mjs` (the routes), `data.mjs` (registry, experiments, last results), `pilot.mjs`, `files.mjs` (safe
reads), `jobs.mjs`, `chat.mjs`, `share.mjs` and `format.mjs` (the share report), and for the plug-ins `plugins.mjs` (discovery,
manifest, state, import), `plugin-api.mjs` (their routes), `plugin-data.mjs` (the exporter input) and `plugin-write.mjs`
(the export writer). Tests: `tests/skills-bench-app-*.test.mjs`.

## Security

- Every response: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and one CSP:
  `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'`.
  The share report sends its own instead (below). No response has a CORS header. API responses send
  `Cache-Control: no-store`.
- Every request: `Host` must be exactly `127.0.0.1:<port>` or `localhost:<port>`; an `Origin`, when present, must be
  `http://127.0.0.1:<port>` or `http://localhost:<port>`; `Sec-Fetch-Site: cross-site` is refused. Each is a 403.
- Every POST and DELETE: the header `X-Bench-Token` must be the token from `GET /api/session` (403 otherwise),
  `Content-Type: application/json` (415 otherwise), and the body at most 64 KB (413). An empty body counts as `{}`.
- GET changes nothing. Static files: only names under the UI folder with `.html .css .js .svg .ico`, no path part
  that is empty, `.` or `..`, and no link. A missing file is a 404.
- Nothing runs through a shell. An experiment id is looked up in a fresh listing; a file path under a run's `files/`
  is checked part by part with `lstat` (a link is refused, 400) and its real path must stay inside `files/`.
- Every refused field is a 400 with `{ "error": "<field>: <why>" }`. Other errors: `{ "error" }` with 403, 404, 405,
  409, 413, 415, 500, 502 or 504.

Field rules: skill and task names match the registry's `NAME` (lowercase words joined by single `-`) and must be in
the registry or the experiment; `arm` is `with` or `without`; a run `n` in a path matches `^[1-9]\d{0,3}$`; runs per
task `n` is a JSON whole number from 1 to 20; `capUsd` is a string of US dollars above 0 with at most 6 decimals (a
JSON number is refused); `model` matches `^[A-Za-z0-9][A-Za-z0-9._:@/\[\]-]{0,199}$`; `auth` is `login` or
`api-key`; `question` is 1 to 2,000 characters.

## Money and decision 39

Money is whole micro-dollars (1 US dollar is 1,000,000). Skills come in name order by code unit. Each skill's numbers
come only from `summary.skills[<that skill>]`; no field ranks, compares or pools two skills. Experiments are ordered
by start time, never by a result.

## Routes

### GET /api/session

```
{ token, runsDir, resultsDir, settingsFile, registryFile, recordedModel, apiKeySet, env: { apiKey, oauthToken },
  limits: { nMin: 1, nMax: 20, chatHardStopMicros: 200000, chatTimeoutSec: 120, questionMax: 2000 } }
```

`recordedModel` is the model of the newest claude experiment by start time (pilot rounds included; one with no
`adapter` recorded counts as claude), or null: the app's jobs run claude. `apiKeySet` says whether a key was set with
`POST /api/key`. `env.apiKey` and `env.oauthToken` say whether `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` is set
in the app's environment. No key value is ever returned.

### GET /api/skills

`{ skills: [...], problems: [text] }`, skills in name order. Each:

```
{ name, source, tasksDir, tasks: [{ id, difficulty, summary, priceMicros, last }], last }
```

- `source`: the registry line as the engine's `list` prints it: `repo <path>`, `folder <path>` or
  `git <url> at <commit> path <path>`. `tasksDir` is relative to the repository when inside it.
- Skill `last`: null, or `{ experiment, startedAt, adapter, paired, startRate }` from the newest experiment by
  `startedAt` (pilot rounds included) that holds the skill, whatever its adapter: `adapter` is the experiment's
  (null when not recorded), `paired` is `summary.skills[name].paired.score`, `startRate` is
  `summary.skills[name].startRate` (`{ runs, started, rate, flag }`).
- Task `last`: null, or `{ experiment, score, pass, withMeanScore, withoutMeanScore }` from that same experiment
  (`score` the Welch interval, `pass` the Newcombe interval of that task); null when that experiment lacks the task.

### GET /api/tasks/&lt;skill&gt;/&lt;task&gt;

`{ skill, task, difficulty, summary, prompt, startFiles }` from the registry; `startFiles` are relative paths in
code-unit order. 404 when the registry has no such task.

### POST /api/plan

Body `{ skill, tasks: [ids], n, capUsd }`. Returns, spawning nothing:

```
{ runs, pairs, estimateMicros, capMicros, tasks: [{ id, difficulty, priceMicros, hardStopMicros }], refused }
```

The engine's own selection, prices (the settings' defaults), hard stops and estimate. `pairs` is a count. `refused`
is null or the engine's sentence, such as `the estimate $3 passes the cap $2.5`.

### POST /api/jobs

Body `{ skill, tasks, n, capUsd, model, auth }`. Returns 201 `{ id }`. It spawns

```
node apps/skills-bench/engine.mjs run --settings <file> --model <m> --runs <runs> --max-usd <cap> --auth <auth> --adapter claude --skill <s> --task <t>... --n <n> [--pass-env <names>]
```

- `--adapter claude`: the app's jobs run claude, whatever adapter the settings name.
- A plan the cap refuses is a 400 (`capUsd: the estimate ...`), before anything is spawned.
- Environment: the app's, without `ANTHROPIC_API_KEY` in login mode. In api-key mode `ANTHROPIC_API_KEY` is the key
  set with `POST /api/key`, or else the app's own; with neither, 400.
- At most 4 jobs run at once; another gets 409.

### GET /api/jobs

`[{ id, skill, tasks, n, capMicros, auth, model, status, exit, experimentId, startedAt, lines }]`, oldest first.
`status` is `running`, `done` (exit 0), `failed` or `stopped` (after a stop or shutdown). `experimentId` comes from
the engine's line `Experiment <id> in <dir>:`. `lines` is the number of lines kept (at most 5,000; the oldest go
first). A job stopped before the engine printed that line ends `stopped` with `exit` null and no experiment.
Known limit: finished jobs and their lines stay in memory until the app stops; nothing prunes them.

### GET /api/jobs/&lt;id&gt;/events

`text/event-stream`. The kept lines, then new ones, each `event: line` with `{ stream: "out"|"err", text }`, then
`event: end` with `{ exit, status, experimentId }`. A closed client never stops the job; a new client gets the
replay.

### POST /api/jobs/&lt;id&gt;/stop

Sends SIGINT to the engine, which records each running run as aborted and exits 1. Returns 202; 409 when the job is
not running; 404 for an unknown id.

### GET /api/experiments

`{ experiments: [...] }`, newest first by `startedAt`. Each:

```
{ id, kind: "engine"|"pilot", startedAt, endedAt, model, adapter, auth, isolation, spentMicros, capMicros, runs, skills, problems, running, stopped, readError }
```

Engine ids are the runs folder's `<yyyy-mm-dd>[-<n>]` folders; a pilot round is `pilot-<round id>`. `skills` are names
in code-unit order, `runs` a count, `problems` the reader's list. `adapter` is the experiment's (`claude` for a pilot
round), or null when not recorded. `running` is true while a job of this app writes the experiment. `stopped` is true
when any run record of the experiment has `aborted: true` (the engine was stopped and the experiment can be resumed),
false for a folder that cannot be read. A folder that cannot be read (or leads out of its folder) is listed with
`readError` and null values, never left out.

### GET /api/experiments/&lt;id&gt;

`{ id, kind, notes, running, stopped, summary, problems }`. `stopped` is as in the list. `summary` is exactly what
`summarizeExperiment` returns. `notes` are empty for an engine experiment; for a pilot round they say that the id is a
pilot round id, isolation and seed are not recorded, the controls are left out, spent includes the controls and the
judge, and no output, diffs or files were kept. 400 for a folder that cannot be read, 404 for an unknown id.

### GET /api/experiments/&lt;id&gt;/tasks/&lt;skill&gt;/&lt;task&gt;/runs

`{ runs: [record + { finalText, truncated, hasDiff, hasFiles }] }`, arm `with` then `without`, each in n order. The
record is the run's `result.json` (for a pilot round, the engine record the pilot reader makes, with the round's
`adapter`, `claude`). `finalText` is the transcript's final text as the run's own adapter's `finalText` reads it
(claude's: the last result line's `result`; claude's too for an older record whose `adapter` is missing or null), cut
at 20,000 characters (`truncated` true), or null (always for a pilot round, and for an adapter id the registry does
not hold).

### GET .../runs/&lt;arm&gt;/&lt;n&gt;/diff

`text/plain` `changes.diff`, cut at 1 MB with `X-Bench-Truncated: 1`. 404 when there is none (always for a pilot).

### GET .../runs/&lt;arm&gt;/&lt;n&gt;/files

`{ files: [relative paths in code-unit order] }`: the plain files under `files/`; links are never listed or followed.

### GET .../runs/&lt;arm&gt;/&lt;n&gt;/files/&lt;path&gt;

The file as `text/plain` (UTF-8), cut at 1 MB with `X-Bench-Truncated: 1`. A NUL in its first 8 KB is refused as
binary (415). Each path part is percent-decoded on its own.

### GET /api/report?experiment=&lt;id&gt;[&skill=&lt;s&gt;&task=&lt;t&gt;[&arm=&lt;a&gt;&n=&lt;n&gt;]][&download=1]

The share report: the experiment, one task of one skill, or one run (its checks, final text and diff). One
`<!doctype html>` document with one inline `<style>` that loads nothing: no script, link, image, frame, `src=`,
`href=`, `url(` or `@import`; every value is escaped (`= ( ) : @` too, so text from the data, a git URL included, is
shown but never reads as a URL). One section per skill in code-unit order, each figure on that skill's own axis; no
table row holds two skills. Money has six decimals. A pilot report carries its notes.

It sends its own CSP, instead of the app's: `default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; sandbox`.
With `download=1` it adds `Content-Disposition: attachment; filename="skills-bench-<id>[-<skill>-<task>[-<arm>-<n>]].html"`.
Preview it in an iframe by `src`, not `srcdoc`: a srcdoc frame inherits the page's CSP, which blocks inline style.

### POST /api/key and DELETE /api/key

`POST` with `{ apiKey }` (1 to 512 printable characters, no space) returns 204 and holds the key in process memory
only. `DELETE` returns 204 and clears it. The key is never written, logged or returned.

### POST /api/chat

Body `{ experiment, skill, task, question, model, auth }`. Returns `{ reply, costMicros, modelReported, finished }`,
or `{ error }`: 400 for a bad field, 404 for an unknown task, 409 while another chat runs, 502 when claude gives no
result line, 504 after 120 s.

- The command: `claude -p --output-format stream-json --verbose --no-session-persistence --tools "" --setting-sources project --strict-mcp-config --model <m> --max-budget-usd 0.2`,
  from the app env's `SKILL_EVAL_CLAUDE` when set. No tools, so it can only read what it is sent.
- The prompt goes over stdin: the question, then as data the task prompt, that task's summary numbers for this skill
  only, each run's grade checks and final text, and diff excerpts, capped at 60,000 characters.
- It runs in a new scratch folder under the app env's `TMPDIR`, removed afterwards, with the adapter's auth plan: an
  empty HOME with the key or token, or the real HOME for login without a token. At 120 s its process group is
  killed. `reply` is the last result line's `result`; `costMicros` its `total_cost_usd` in micro-dollars.

### GET /api/plugins

`{ dir, stateFile, problems, plugins }`, plug-ins in name order by code unit, each
`{ name, title, version, description, enabled, loaded, problem, settings: [{ id, type, label, help, value }], panel, export: { label, scopes } | null }`.
A broken manifest gives null title, version, description, panel and export, and empty settings. `problems` lists a
link or a bad folder name in the plug-ins folder (the name JSON-quoted) and a state file that cannot be read.

### POST /api/plugins/&lt;name&gt;/enabled, /settings and /export

Each refuses a body key it does not name (400); a name that fails `NAME` is a 400, an unknown plug-in a 404.

- `enabled`, body `{ enabled: boolean }`: 200 with the entry. `true` imports the module; a failure is a 409
  `plugin: <problem>` and nothing is written. `false` writes off; the module is never called again.
- `settings`, body `{ settings: { <id>: string | null } }`: 200 with the entry. 409 when off; 400 `settings.<id>: ...`
  for an undeclared id or a folder that fails the rules: absolute and resolved, 1 to 4,096 characters, no NUL, an
  existing folder and no link, its real path outside the repository, the runs folder and the results folder, and none
  of those inside `<folder>/<export folder>`. null clears a value.
- `export`, body `{ experiment, skill?, task? }` (skill and task together or neither): 200
  `{ folder, files, skipped }`. In order: name (400, 404), unknown keys (400), no exporter (404), off (409), not loaded
  or a problem (409), the experiment and task (400, 404), a job still writing it (409), another export running (409),
  the target unset (409), the folder rules (400), then the plug-in: a throw or a bad result is a 500
  `plugin <name>: <why>` with nothing written. `PLUGINS.md` has the write rules and the exporter input.

The state file is written only by `enabled` and `settings`, whole, through a temp file and a rename, mode 0600.
