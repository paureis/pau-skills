# The engine registry and tasks

`apps/skills-bench/registry.json` lists the skills the engine tests, where each skill comes from, and its tasks folder.
`registry.mjs` checks it and resolves each skill to a folder; `tasks.mjs` loads each skill's tasks. The pilot's
`pilot.json` and `lib/run/config.mjs` are unchanged.

## registry.json

```json
{
  "format": "skills-bench-registry/1",
  "skills": [
    { "name": "tdd", "from": { "repo": "skills/verification/tdd" }, "tasks": "apps/skills-bench/tasks/tdd" }
  ]
}
```

- `format` is `"skills-bench-registry/1"`; `skills` lists at least one skill.
- `name` has lowercase letters and digits, words joined by single `-`, is unique in the registry, and equals the `name`
  in the skill's `SKILL.md`.
- `from` is exactly one of:
  - `{ "repo": "<path>" }`: a skill folder of this repository, relative to its root, without `..`.
  - `{ "folder": "<path>" }`: a local folder, absolute or relative to the registry file's folder.
  - `{ "git": "<url or path>", "commit": "<40 hex>", "path": "<folder>" }`: a git repository at a commit. `git` is a
    clone URL (`scheme://...` or `user@host:path`) or a local path, absolute or relative to the registry file's folder,
    and does not start with `-`. `commit` is 40 lowercase hex characters. `path` is the skill folder inside that
    repository, without `..` (`.` for its root).
- `tasks` is the tasks folder, relative to the repository root, or absolute.

## API

`registry.mjs`:

- `loadRegistry(file, { root })` returns `{ file, skills: [{ name, from, tasksDir }] }`, with a relative folder source
  and a local clone path made absolute, or throws one Error that lists every problem. `root` is the repository root
  (the default) and is only changed by tests.
- `resolveSkill(entry, { cacheDir, root })` returns `{ name, dir, source }`. `dir` holds a `SKILL.md` whose name is the
  entry's name; it throws otherwise, and when the skill folder or its `SKILL.md` is a link. `source` is one line:
  - repo: `<path> at <12 hex of HEAD>`, plus ` with uncommitted changes` when
    `git status --porcelain --ignored -- <path>` lists anything, an untracked or ignored file included;
  - folder: `folder <absolute path> sha256 <12 hex>`, the hash over the sorted relative paths and contents of every
    file and link in the folder, `.git` left out;
  - git: `<url> at <commit> path <path>`. The clone is `<cacheDir>/<12 hex of sha256(url)>/`, fetched again when it
    lacks the commit, checked out detached with local edits and untracked files removed, and HEAD checked to equal
    the commit. Every git command passes `-c maintenance.auto=false -c gc.auto=0`, and turns git LFS off with
    `-c filter.lfs.smudge= -c filter.lfs.process= -c filter.lfs.required=false` and `GIT_LFS_SKIP_SMUDGE=1`, so a
    checkout never fetches LFS files. A remote URL needs the network; a local path does not.

`tasks.mjs`:

- `loadTasks(entry, { root })` returns `{ tasks, problems, warnings }`. Each task is `{ id, skill, difficulty, slug,
  summary, allowTools, allowWords, timeoutMin, dir, startDir, promptFile, prompt, grader, rubric }`: `grader` is the
  absolute `<tasksDir>/grade.mjs`, `rubric` the absolute `<tasksDir>/rubric.md` or null. A task with a problem is
  left out of `tasks`; nothing runs while `problems` is not empty. A skill with no task folders is a warning.
- `loadAllTasks(registry, { root })` does the same for every skill and adds a problem for a task id used by two
  skills: ids name the lab folders.

## Task format

The Q45 task format, contract 1 of [../FORMAT.md](../FORMAT.md): a tasks folder with `grade.mjs`, an optional
`rubric.md`, and one folder per task with `task.json`, `prompt.txt` and `start/`. Fields the engine does not read are
allowed, so a grader may read its own (such as `interface` or `maxFixLines`).

Kept from contract 1:

- The task id equals its folder name, with lowercase letters, digits and `-`.
- `skill` equals the registry name; `difficulty` is `simple`, `medium` or `complex`; `summary` is one line.
- `slug` has letters, digits and `-` only, and no META_WORDS word in any form, whatever `allowWords` says.
- `prompt.txt` is not empty, does not start with `/`, and holds no META_WORDS word outside `allowWords`.
- `start/` exists, with no `.git`, `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` or `AGENTS.override.md`, none of
  every registered adapter's project folders (`.claude` for claude, `.agents` and `.codex` for codex), and no file or folder name with a META_WORDS
  word outside `allowWords`.
- `grade.mjs` exists in the tasks folder.
- `rubric.md`, when present, passes skill-eval's rubric check (3 to 6 numbered criteria) and holds only numbered
  criteria lines and HTML comments.
- Size: when the tasks folder is inside this repository, every file under each task folder, and the tasks folder's
  `grade.mjs` and `rubric.md`, is under 20,000 bytes: a file of 20,000 bytes or more is refused.

Changed from contract 1:

- `timeoutMin` is any whole number from 1 to 120 (was 15 for simple and medium tasks, 30 for complex ones).
- `allowWords` is any subset of META_WORDS, used for the prompt and the `start/` names (was "test" only).
- `allowTools` is a list of non-empty strings; the Node base tools (`Bash(npm test)`, `Bash(node *)`, `Bash(git *)`)
  are not required, since tasks are language neutral.
- Removed: a tdd task needing `"test"` in `allowWords` and `interface`; the bug-fix `maxFixLines` and
  `Bash(npm test *)` rules. They are skill specific.
- Removed: the 2 simple, 2 medium and 1 complex count warning, the controls (`control` is not read), and the Node-only
  `start/package.json` rules.
- Links: no entry of the tasks folder (a task folder, `grade.mjs`, `rubric.md`) is a link, and no file or folder
  in a task folder is one, `start/` itself included (contract 1 refused links in `start/` only). A link could lead
  out of the task, so none is read through.
- `rubric.md` is optional (the engine has no judge yet); contract 1 required it.
- The size rule applies only to a tasks folder inside this repository; a folder elsewhere is not tracked here.
