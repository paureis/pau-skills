# Skills Bench app: plug-ins

A plug-in adds something to the Skills Bench app that is not about testing skills (decision 39: "extras that are not
about testing skills are plug-ins, not core"). In contract 1 a plug-in can add settings (folders), a panel on Results
and an exporter that turns one experiment, or one task of one skill, into files in a folder you pick. It adds no route,
serves no file and runs no code in the page: the core draws its settings, panel and buttons from its manifest.

**Trust.** A plug-in's server module runs inside the app's process with your rights. Every plug-in is off until you
turn it on in Settings, and one that is off is never imported. Turn on only what you trust.

The code: `app/server/plugins.mjs` (discovery, manifest, state file, import), `app/server/plugin-api.mjs` (the
routes), `app/server/plugin-data.mjs` (`exportInput`), `app/server/plugin-write.mjs` (the target folder rules and the
writer), `app/ui/views-plugins.js` and `app/ui/plugins.js` (the page), all under `apps/skills-bench/`. The tests, in
`tests/`: `skills-bench-app-plugins.test.mjs`, `skills-bench-app-plugins-manifest.test.mjs`,
`skills-bench-app-plugins-settings.test.mjs`, `skills-bench-app-plugins-export.test.mjs`,
`skills-bench-app-plugins-input.test.mjs`, `skills-bench-app-plugin-write.test.mjs` and
`skills-bench-app-ui-plugins.test.mjs`. Fixture plug-ins are in `tests/fixtures/skills-bench/app/plugins/`, helpers in
`tests/fixtures/skills-bench/app/plugin-helpers.mjs` and `ui-page.mjs`.

## 1. Discovery

The plug-ins folder is `--plugins <dir>`, default `apps/skills-bench/plugins`. It is read once, at start; a plug-in
added later needs a restart.

- Each entry that `lstat` shows as a real folder is a candidate. Entries starting with `.` and plain files are skipped.
- A link, or a folder name that fails the registry's `NAME` (`^[a-z0-9]+(?:-[a-z0-9]+)*$`), is listed in `problems`
  with the name JSON-quoted, for example `"Bad_Name": a plug-in folder name must be ...`.
- A missing folder means no plug-ins.

## 2. The manifest

`<plugin>/manifest.json`:

```json
{ "format": "skills-bench-plugin/1", "name": "obsidian", "title": "Obsidian export", "version": "1.0.0",
  "description": "...", "server": "server.mjs",
  "settings": [{ "id": "vault", "type": "folder", "label": "Vault folder", "help": "..." }],
  "panel": { "title": "Obsidian", "text": "..." },
  "export": { "label": "Export to Obsidian", "scopes": ["experiment", "task"], "target": "vault", "folder": "skills-bench" } }
```

- The file is plain, not a link, at most 16 KB, and a JSON object with no other keys.
- `format` is exactly `"skills-bench-plugin/1"`; `name` equals the folder name.
- `title` 1 to 60 characters; `version` matches `^\d+\.\d+\.\d+$`; `description` 0 to 400 characters.
- `server` matches `^[a-z0-9][a-z0-9-]*\.mjs$` and is a plain file, not a link, in the plug-in folder.
- `settings`: 0 to 10 entries, each exactly `{ id, type, label, help }`: `id` matches `^[a-z][a-zA-Z0-9]{0,31}$` and is
  unique, `type` is `"folder"` (the only type), `label` 1 to 60, `help` 0 to 300 characters.
- `panel` (optional): `{ title 1-60, text 0-500 }`.
- `export` (optional): `{ label 1-60, scopes, target, folder }`. `scopes` is a non-empty list from `experiment` and
  `task` with no repeat; `target` is the id of a folder setting; `folder` matches `NAME`.
- Text fields hold no control character (no newline, no tab).

A failure is the plug-in's `problem`, `manifest.json: <field>: <why>`, and that plug-in cannot be turned on.

## 3. The server module

It exports `contract === 'skills-bench-plugin/1'` and, when the manifest has `export`, `exportFiles(input)`, sync or
async. It is imported with `pathToFileURL` only when the plug-in is on: at start for those on in the state file, in
name order, and on `POST .../enabled` with `true`. An import that throws, a wrong `contract` or a missing
`exportFiles` sets `problem`; the app keeps running.

## 4. The state file

`--plugins-state <file>`, default `<runs>/.skills-bench-plugins.json` (the runs folder is already outside the
repository, and a dot name is never an experiment id). A state file inside the repository, or one whose folder does
not exist, is refused at start, exit 1; the app makes the runs folder, never a folder for another state file.

```json
{ "format": "skills-bench-plugins-state/1", "plugins": { "<name>": { "enabled": true, "settings": { "vault": "/path/to/vault" } } } }
```

- Only `POST .../enabled` and `POST .../settings` write it: the whole file, to a temp file in the same folder (mode
  0600, flag `wx`), then a rename over it.
- Missing means every plug-in is off. Unreadable or not this shape also means every plug-in is off, with the problem
  in `GET /api/plugins` `problems`; the next POST rewrites the file.
- Entries for plug-ins that are not present are kept.
- Names and setting ids are kept in `Map`s, never as keys of a plain object, so a plug-in named `constructor` or a
  setting `toString` is data, never a property of `Object`. The browser keeps nothing about plug-ins.

## 5. The routes

All are in `api()` through one dispatch to `plugin-api.mjs`. `http.mjs` first checks Host, Origin, `Sec-Fetch-Site`,
the token, the content type, the body size (64 KB) and the JSON, as for every route. Every POST refuses a body key it
does not name with a 400. A name that fails `NAME` is a 400, an unknown plug-in a 404.

**`GET /api/plugins`** returns `{ dir, stateFile, problems, plugins }`, plug-ins in name order by code unit, each:

```
{ name, title, version, description, enabled, loaded, problem,
  settings: [{ id, type, label, help, value }], panel, export: { label, scopes } | null }
```

A broken manifest gives null `title`, `version`, `description`, `panel` and `export`, and empty `settings`.
`loaded` is true once the module was imported; it stays true after the plug-in is turned off, until a restart.

**`POST /api/plugins/<name>/enabled`**, body `{ enabled: boolean }`, returns 200 with the entry. `true` imports the
module; if that fails, 409 `plugin: <problem>` and the state is not written. `false` writes off; the module is never
called again.

**`POST /api/plugins/<name>/settings`**, body `{ settings: { <id>: string | null } }`, returns 200 with the entry.
409 when the plug-in is off; 400 `settings.<id>: is not a setting of this plug-in` for an undeclared id. `null`
clears a value; any other value must pass the target folder rules (section 6), else 400 `settings.<id>: <why>`.

**`POST /api/plugins/<name>/export`**, body `{ experiment, skill?, task? }`. The checks, in this order:

1. Name: 400 if it is not a name, 404 if unknown.
2. Unknown body keys: 400.
3. No `export` in the manifest: 404.
4. Off: 409 `plugin: is off; ...`.
5. Not loaded, or a problem: 409.
6. `experiment`, `skill` and `task` through `findExperiment` and `taskOf`: skill and task both or neither (400), then
   400 or 404 as those give. A scope the manifest does not list is a 400.
7. A job of this app still writes the experiment: 409.
8. Another export is running: 409.
9. The target setting is unset: 409 `settings.<target>: is not set`.
10. The folder rules again: 400 `settings.<target>: <why>`.
11. `exportFiles(input)` runs. A throw is a 500 `plugin <name>: <message cut at 300>`, also written to the app's log.
    The whole result is then checked (section 6): a 500 `plugin <name>: <why>`, and nothing is written.
12. The write, then 200 `{ folder, files, skipped }`: `folder` the real path of the owned folder, `files` the relative
    paths written in code-unit order, `skipped` the input's `omitted` lines, then the core's copy lines, then the
    plug-in's own.

## 6. The writer

`plugin-write.mjs` exports `checkTarget`, `writeExport`, `PART`, `EXTENSIONS`, `COPY_NAMES`, `MARKER` and `LIMITS`, so a
plug-in's tests can check their paths against the same rules.

**Target folder** (a folder setting): absolute, equal to `path.resolve` of itself, 1 to 4,096 characters, no NUL, and
`lstat` shows an existing folder, not a link. Its real path is not inside or equal to the real repository, the runs
folder or the results folder, and for the export's target none of those is inside `<target>/<export.folder>`. All
are compared by real path (on macOS a temp folder under `/var` is really under `/private/var`).

**Owned folder** `<target>/<export.folder>`: if missing, it is made, with the marker `.skills-bench-export` (one line
saying the bench owns the folder and overwrites the files it writes). If present it must be a real folder, not a link,
with the marker as a plain file, checked with `lstat` only; otherwise 409 `<folder>: exists and is not the bench's
export folder`.

**The result.** `exportFiles` returns `{ files: [entries], skipped: [text] }` and nothing else, both real arrays (a
hole in either is a 500 that names it). `skipped` holds at most 1,000 lines of 1 to 500 characters with no control
character. Each `path` array is copied once, when it is checked, and written from that copy. Each entry is `{ path: [parts], text }` or
`{ path: [parts], copy: { skill, task, arm, n, name } }`:

- `path`: 1 to 8 parts, each `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`; the last part ends in `.md`, `.json`, `.jsonl`,
  `.diff` or `.txt`.
- No two paths are equal once lower-cased, and no path or folder of one equals, lower-cased, a folder or the path of
  another (`a.md` with `a.md/b.md`, or `Wiki/x.md` with `wiki/y.md`, is refused). Case-insensitive file systems
  (macOS) would merge them.
- `text`: at most 16 MB of UTF-8 each, 256 MB in all; at most 20,000 entries.
- `copy`: `skill` and `task` inside the export's scope and a task of the experiment, `arm` `with` or `without`, `n` a
  run of it, `name` `result.json`, `transcript.jsonl` or `changes.diff`, and the skill and task names pass the
  registry `NAME` (a name the input left out cannot be copied). The source must be a plain file directly in
  the run folder; one that is missing, a link or over 64 MB is skipped and named in `skipped`. In a pilot round every
  copy is skipped.

**How it writes.** Every check runs before any write: the result, every entry, and an `lstat` of every existing part
under the owned folder (folders real folders, not links; a target absent or a plain file, not a link). Any failure
means nothing is written, not even the owned folder: 409 for something on disk, 500 for a bad entry. Then folders are
made part by part, and each file is written to `.<name>.<16 hex>.tmp` with flag `wx` and renamed over its target; a
failed temp file is removed. The writer deletes nothing else. In the target folder it reads no file content: only
`lstat`, mkdir, the temp write, rename, and one `realpath` of the target.

## 7. The input

`exportInput(ctx, scope)` in `plugin-data.mjs` builds it. `ctx` is exactly the app's `{ runs, results, settings,
running }`; `scope` is `{ experiment, skill, task }` with skill and task both null for the whole experiment.

```
{ contract: 'skills-bench-plugin/1', scope: { experiment, skill: string|null, task: string|null }, truncated, omitted: [text],
  experiment: { id, kind: 'engine'|'pilot', notes: [text], facts },
  skills: [ { name, summary, tasks: [ { task, prompt: string|null, runs: [
    { arm, n, record, finalText, finalTextTruncated, hasTranscript, diff: { text, truncated } | null,
      files: [ { path, text: string|null, binary, truncated } ], filesOmitted } ] } ] } ] }
```

- `facts` is `summarizeExperiment(...).experiment` without `spentMicros`, `estimateMicros` and `capMicros`: that money
  is over every skill at once, and a note about one skill must not carry it.
- Skills come in name order by code unit, sorted by the core. `summary` is `summary.skills[name]` and nothing else.
- A task scope holds only that skill and that task, but `summary` is still the skill's whole summary (all its tasks,
  paired, by difficulty, start rate); only `tasks` is narrowed.
- Tasks come in the order of `summary.skills[name].tasks`; runs as the runs route gives them (with, then without, by
  n). `record` is the run record without `finalText`, `truncated`, `hasDiff` and `hasFiles`. `prompt` comes from the
  registry the experiment recorded, or null.
- Files come from the run's `files/`: at most 200 per run (`filesOmitted` counts the rest), each cut at 1 MB; a NUL in
  the first 8 KB gives `text: null, binary: true`. Past 256 MB of diff and file text in the whole input, files are
  left out, counted in `filesOmitted`, and `truncated` is true. A diff is cut at 1 MB and always kept; its text counts
  toward that total. A file whose path the core's path rules refuse (a `\` in a name, say) is left out and counted in
  `filesOmitted`.
- A pilot round has `finalText` null, `hasTranscript` false, `diff` null and no files.
- Names. Skill and task names in an engine experiment are checked only by `engine/results.mjs`, which allows
  capitals, `.`, `_` and `--`, and pilot ids by a looser rule. In an experiment scope, a skill or task whose name fails
  the registry `NAME` is left out of the input and named in `omitted` (for example `skill "T.dd": left out: not a
  registry name ...`); the core puts those lines first in the answer's `skipped`. A task scope that names such a skill
  or task is a 400, as the routes refuse it anyway. The names that reach the input pass `NAME`, but a plug-in must still
  check every name it puts in a path (the experiment id included) against the writer's `PART`, and skip what fails.

## 8. Decision 39 for exporters

Results show a task's outcome with a skill against without it, with error bars, never one skill against another. An
exporter writes one skill per note and per figure, skills in name order by code unit, and no ranking: no file, note,
figure, table row or numbered list holds two skills. Its numbers come from `summary.skills[<that skill>]` only.

## 9. The page

- Settings: a Plug-ins section, shown only when `GET /api/plugins` lists at least one plug-in. Each has its title,
  version, description and problem, and an on and off switch (`button.switch` with `aria-pressed`, disabled when the
  manifest is broken). When it is on, one field per setting and Save.
- Results: `#plugin-panels`, between the screen head and the tabs, shows for each plug-in that is on and loaded its
  panel title and text and one button per scope, "<label>: this task" and "<label>: the whole experiment". It is
  hidden when none is on and loaded, or no result is open.
- Every POST goes through `U.api.send` with the token; after each answer the page lists the plug-ins afresh and shows
  the answer or the refusal in a live line.

## 10. How to test a plug-in

- Start the app on a temporary runs folder with your plug-ins folder and a temporary state file:
  `node apps/skills-bench/app.mjs --port 0 --runs <tmp>/runs --results <tmp>/results --plugins <dir> --plugins-state <tmp>/state.json`.
- In a test, pass `plugins` and `pluginsState` to `startApp` explicitly, never relying on what
  `apps/skills-bench/plugins/` holds. `tests/fixtures/skills-bench/app/plugin-helpers.mjs` has helpers.
- For the exporter alone: copy `tests/fixtures/skills-bench/engine/runs/2026-11-29` into a temporary runs folder,
  build the input with `exportInput({ runs, results, settings: null, running: () => false }, scope)`, call
  `exportFiles(input)`, and check each path with `PART` and `EXTENSIONS` from `plugin-write.mjs`, or hand the result
  to `writeExport` with a temporary target.
- Requests go through raw `node:http` (fetch normalizes `..` and drops a custom Host header).

## Known limits

- Plug-ins are found at start only; a new one needs a restart.
- A module turned off stays loaded until a restart; it is never called.
- A re-export overwrites the files it writes and never deletes: a file an earlier export wrote and this one does not
  stays in the folder.
- A write that fails half way (a full disk, a permission) can leave the files written before it; each file is whole,
  through its temp file and rename.
- A copy's source is checked with one `lstat` and read later, at write time; a file swapped in between is not checked
  again.
- A plug-in module whose top-level `await` never settles holds the start (when it is on in the state file) or the
  `enabled` request forever; one that ends the process ends the app. Turn on only what you trust.
