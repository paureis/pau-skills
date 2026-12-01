# Skills Bench engine: runner adapters

An adapter runs one agent that can load skills. There is one module per agent in `adapters/`; the first is
`adapters/claude.mjs`, for the local `claude` command. `adapters/index.mjs` is the registry: `ADAPTERS`, a Map from id
to adapter (only claude now), `adapterOf(id)`, which refuses an id that is not registered (`constructor` and
`__proto__` included), and `defaultAuth(adapter, settings)`. The engine takes its adapter from there and imports no
adapter module itself. `isolation.mjs` makes the throwaway run folders every adapter runs in. All are Node.js standard
library only.

## The interface every adapter implements

An adapter module exports one object with these members. Nothing in it prints, stores or passes on the value of an
environment variable: it reads names, and passes values only to the child it starts.

| Member | What it does |
| --- | --- |
| `id` | The adapter's name, recorded in every result (`"claude"`). |
| `auths` | The auth modes it takes, the default first (claude: `["login", "api-key"]`). |
| `projectDirs` | The top-level folders of a project where the agent reads its skills and settings (claude: `[".claude"]`). A run's saved `files/` and `changes.diff` leave them out, and a task's `start/` may not hold them. |
| `needsCheck` | True when `run` needs a passing check record for the adapter and the model (claude: false). |
| `stopsOnCost` | True when the agent stops itself at `maxBudgetMicros` (claude: true). False means only the timeout stops a run. |
| `authPlan({ auth, env })` | How a run is logged in: `{ auth, isolation, passEnv, realHome, problem }`. Pure: it only reads `env` (default `process.env`). `problem` is null or a sentence; a plan with a problem never runs. |
| `checkAuth(plan, { env, passEnv })` | Null, or the reason the runs would not be logged in. |
| `version({ env })` | The agent's version line, or `"unknown"`. |
| `skillPath(name)` | Where the skill goes in a project, relative, with `/`. |
| `installSkill(project, skillDir, name)` | Copies the skill folder there. Refuses a name that is not a plain folder name and a folder with no `SKILL.md`. |
| `run({ project, home, prompt, model, skill, allowTools, timeoutMin, maxBudgetMicros, plan, env, passEnv, transcriptFile, signal })` | One headless run in `project`. `skill` is the skill's name for the with arm and null for the without arm. Standard output goes to `transcriptFile` as it arrives. Resolves `{ exit, signal, seconds, timedOut, aborted, stderrTail }`; rejects before the agent starts on a missing model, a plan with a problem, a bad passEnv, or a budget that is not whole micro-dollars. |
| `read(text, { skill, price })` | The facts a result needs from a transcript: `{ finished, modelReported, costMicros, turns, toolCalls, failedToolCalls, denials, skillStarted, resultSubtype, steps }`. `price` is the model's `{ input, cachedInput, output }` in whole micro-dollars per million tokens, or null, for an agent that reports tokens, not dollars; claude ignores it. |
| `durationMs(text)` | The last result line's `duration_ms` when it is a number, else null. |
| `finalText(text)` | The last result line's `result` when it is a string, else null. |

Arms are with and without only. A result records the adapter's `id`, the plan's `auth` and `isolation`, the model
requested, and what `read` gives. A run on one adapter is never ranked against a run on another (decision 39).

An adapter with `needsCheck` true runs only when the newest check record for it and the model passed; the record
lives in a tracked file and holds no account data. ENGINE.md, The check record gate, has the rules.

## The claude adapter

### Auth modes

One setting, `auth`, picks how a run is logged in.

| `auth` | When | HOME of the run | Variable passed on | `isolation` |
| --- | --- | --- | --- | --- |
| `"api-key"` | `ANTHROPIC_API_KEY` is set and not empty (else `problem`) | a new empty folder | `ANTHROPIC_API_KEY` | `empty-home` |
| `"login"` | `CLAUDE_CODE_OAUTH_TOKEN` is set and not empty | a new empty folder | `CLAUDE_CODE_OAUTH_TOKEN` | `empty-home` |
| `"login"` | no `CLAUDE_CODE_OAUTH_TOKEN` | the HOME from `env` (`realHome: true`) | none | `real-home` |

- `ANTHROPIC_API_KEY` never reaches a run in login mode, and `CLAUDE_CODE_OAUTH_TOKEN` never in api-key mode. A
  caller's `passEnv` that names `HOME` or any `ANTHROPIC_` or `CLAUDE_` variable other than the plan's own is refused
  by `run` and `checkAuth`: the other mode's variable or `ANTHROPIC_AUTH_TOKEN` would add a second login, and
  `CLAUDE_CONFIG_DIR` would undo the empty HOME.
- Every run's environment is `childEnv(env, home, [...plan.passEnv, ...passEnv])` from skill-eval: an allowlist (the
  search path, the shell, the locale, the temporary folder, proxy and certificate variables), the names passed on,
  and HOME. Everything else stays out, `ANTHROPIC_*` and `CLAUDE_*` included.
- `--bare` is never used: it accepts only an `ANTHROPIC_API_KEY`, not a normal login.

### What isolation each mode gives

Every run gets `--setting-sources project` (only the project's settings and skills), `--strict-mcp-config` (no MCP
server), `--no-session-persistence`, `--permission-mode acceptEdits` and AskUserQuestion disallowed, through
`candidateArgv` in `skills/verification/skill-eval/skill-eval-core.mjs`. The with arm adds `Skill(<name>)` to the
allowed tools; `--max-budget-usd` is sent only when `maxBudgetMicros` is 1 or more.

- `empty-home`: the run sees no user skill, plugin, MCP server, `~/.claude/CLAUDE.md` or auto memory, and cannot
  read your home folder through HOME. It sees the one skill in its project plus Claude Code's built-in skills.
- `real-home`: the runs use your HOME with the flags above, which on the machine skill-eval checked also hid user
  and synced skills. They can read your home folder, and your `~/.claude/CLAUDE.md`, auto memory and plugins were not
  checked with it. Name it in a report as a weaker isolation, and look at the skills list in one transcript.

What a run sees and why is set out in `skills/verification/skill-eval/ISOLATION.md`; this engine keeps its rules.

### checkAuth

`checkAuth` runs `claude auth status` with the HOME and variables the runs will get: a new empty HOME, or the HOME
from `env` for `real-home`, in a new temp folder that it removes. It proves a login is present, not that it works: a
revoked key or an expired token still passes. The first run shows whether it works. Its reason names the mode and
the exit code, never the command's output, which can hold an account name.

### run and the timeout

`timeoutMin` is a number above 0 and at most 120, the task rule's maximum. The run starts detached, so it leads its
own process group. At `timeoutMin` the whole group gets SIGTERM, then SIGKILL 2 s later, which reaches a grandchild
that holds standard output open; the result says `timedOut: true`. A process that left the group (a new session) is
out of reach of that kill: 2 s after the SIGKILL the adapter closes its end of the pipes and resolves anyway, and
such a process may keep running. `stderrTail` is the last lines of standard error.
When the optional `signal` (an AbortSignal) aborts, the group is killed the same way and the result says `aborted: true`.

### read

`read` is built on skill-eval's `extractActions`.

- `skillStarted` is true when the main agent ran a Skill step named `<skill>` or `<plugin>:<skill>`. A subagent's
  Skill step does not count. That differs on purpose from the pilot's `processSignals` (lib/run/collect.mjs), which
  counts every Skill step: a skill a subagent starts was not started by the run being measured.
- `costMicros` is the reported cost turned into whole micro-dollars once, here, rounded half up (`usdMicros`); null
  when the transcript has no cost.
- `resultSubtype` is the `subtype` of the last result line (`lastResult`); `finished` is false with no result line.
- `failedToolCalls` counts every tool call whose result was an error; `denials` counts the permission denials.

## Run folders (isolation.mjs)

- `makeRunFolder({ startDir, slug, install, forceAdd, mkdtemp })` returns `{ root, project, home, base }`. `root` is
  a new folder under the temp folder; `project` is `<root>/<slug>` with `startDir` copied in; `home` is an empty
  `<root>/home` (`home-folder` when the slug is `home`). `install(project)` runs before the initial commit, so the
  skill is in `base`; it must be synchronous, and one that returns a promise is refused. `forceAdd` lists paths
  committed with `add -f` even when a `.gitignore` of the start folder lists them: pass the skill's `skillPath`. The
  git identity and steps are those of skill-eval's `buildRun`, with
  `-c maintenance.auto=false -c gc.auto=0 -c commit.gpgsign=false -c core.hooksPath=<null device>`.
- Every git command here runs without your global and system git config (`GIT_CONFIG_GLOBAL` set to the null device,
  `GIT_CONFIG_NOSYSTEM=1`) and without the `GIT_CONFIG_*` variables that add config from the environment, so your
  excludes, hooks and signing never reach a run folder.
- It refuses a root where Claude Code would read `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` or `.claude` in it or
  above it (`inheritedConfig`). Known gap: that list is skill-eval's and names claude's files only, so another
  agent's config above a root (such as `AGENTS.override.md`, or a `projectDirs` folder of another adapter) is not
  refused there. A task's `start/` refuses them all.
- A run sees its working folder's path in its system prompt, so a meta word anywhere in `<root>/<slug>` is refused.
  A random name with one is made again (up to 20 tries); `mkdtemp` is the name source, there for tests.
- A path part that starts with `-` is refused, not warned about: in a skill-eval dry run such a path was mistyped and
  the run was refused its own folder. A slug is a plain name that starts with a letter or digit.
- `saveProduced({ project, base, dest, exclude })` writes `dest/changes.diff` (everything since `base`, commits and
  new files included, the excluded paths left out) and `dest/files/` (the working tree without `.git` and the
  excluded paths). The diff is made in a temporary index, so the run folder's own index is never changed. The engine
  passes the adapter's `projectDirs` in `exclude`, so the installed skill is in neither arm's files.
- `removeRunFolder(root)` deletes a root that `makeRunFolder` made in this process and refuses any other folder, a
  folder inside a root included.
