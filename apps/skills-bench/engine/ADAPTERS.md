# Skills Bench engine: runner adapters

An adapter runs one agent that can load skills. There is one module per agent in `adapters/`:
`adapters/claude.mjs`, for the local `claude` command, and `adapters/codex.mjs`, for the OpenAI Codex CLI. Both start
their runs through `adapters/process.mjs` (the limit checks, the scratch folder, the spawn, timeout and abort kill).
`adapters/index.mjs` is the registry: `ADAPTERS`, a Map from id to adapter (claude, then codex), `adapterOf(id)`, which refuses an id that is not registered (`constructor` and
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

## The codex adapter

`adapters/codex.mjs` runs `codex exec --json` (OpenAI Codex CLI) headless. `SKILL_BENCH_CODEX`, read from
`process.env` only, names another command (a `.mjs` or `.js` path runs with node); unset, it is `codex` on PATH. Its
members: `auths: ["api-key"]`, `projectDirs: [".agents", ".codex"]`, `needsCheck: true` (the gate, ENGINE.md),
`stopsOnCost: false`, `skillPath(name)` = `.agents/skills/<name>`, and `durationMs` always null: codex prints none.
`finalText` is the text of the last completed `agent_message`. The `adapter-check` runbook is CODEX.md.

### Auth

| `auth` | When | HOME of the run | Variable passed on | `isolation` |
| --- | --- | --- | --- | --- |
| `"api-key"` | `CODEX_API_KEY` or `OPENAI_API_KEY` is set and not empty (else `problem`) | a new empty folder | `CODEX_API_KEY` | `empty-home` |

- The run's `CODEX_API_KEY` is the value of `CODEX_API_KEY` when set and not empty, else of `OPENAI_API_KEY`
  (`keySource` in the plan names which). `OPENAI_API_KEY` itself never reaches a run. Any other auth is refused:
  never `codex login`, never an `auth.json`, never a key in a file.
- A `passEnv` that names `HOME`, any `OPENAI_` or `CODEX_` variable other than `CODEX_API_KEY` (`CODEX_HOME`,
  `OPENAI_BASE_URL` included), or any `ANTHROPIC_` or `CLAUDE_` variable (another vendor's login) is refused by `run`
  and `checkAuth`.
- The run's environment is skill-eval's `childEnv` allowlist, the names passed on, HOME, `CODEX_API_KEY`, and
  `CODEX_HOME` = `<home>/.codex`, made before the run starts (codex refuses a missing one).

### Isolation and flags

Every run gets exactly: `exec --json --ephemeral --ignore-user-config --ignore-rules -s workspace-write
-c approval_policy="never" -c web_search="disabled" -c shell_environment_policy.inherit="core" -m <model>
-C <project> -- <prompt>`, as an argument array (never a shell), standard input closed (codex adds piped input to the
prompt). The run sees an empty HOME and an empty CODEX_HOME, into which codex writes its 4 built-in system skills
(imagegen, openai-docs, skill-creator, skill-installer) at start, as claude has its built-in skills; the one skill in
`.agents/skills`; and no user config, rules or session files. `shell_environment_policy.inherit="core"` keeps the key
out of the agent's own commands, so an `env` there does not print it.

- `allowTools` is ignored: codex has no tool rules. With `workspace-write` and approval `never`, the agent may run any
  command inside the sandbox without asking. `skill` is not sent either: codex finds the installed skill itself.
- `maxBudgetMicros` is checked and not sent: codex has no budget flag and reports usage only at the end of its one
  turn, so a run is never stopped on cost, only by its timeout. A run killed in the middle has no usage and is charged
  its hard stop.
- `stderrTail` is always empty: codex's error text (an OpenAI 401 message) can quote the end of the key. Nothing the
  engine or adapter-check prints, or writes into a check record, `experiment.json`, `result.json` or `check.json`,
  holds a key or codex's error text. The transcripts keep codex's own output as it wrote it, `turn.failed` and `error`
  messages included, which can hold such text: keep the runs folder private.
- Known limits, to settle in the live check: `workspace-write` leaves `/tmp` and `$TMPDIR` writable, where every run
  folder, HOME and CODEX_HOME lives, so one run could write into another's folder (codex has
  `sandbox_workspace_write.exclude_slash_tmp` and `exclude_tmpdir_env_var`, not set until the live check shows tasks
  still work). Network access inside the sandbox is not verified. codex also reads `AGENTS.md` from the git root down
  and `AGENTS.override.md`; a run folder is its own git root, and a task's `start/` refuses both, but
  `inheritedConfig` above a root names claude's files only.

### checkAuth

It runs `codex --version` in a scratch folder (removed afterwards) with an empty HOME, a CODEX_HOME made in it and the
variables the runs get. Exit 0 is null; else the reason has the exit code, never the output. It proves less than
claude's check: only that the key variable is set and the binary starts. `codex login status` ignores a key passed by
variable, so it cannot check one; the first run shows whether the key works.

### read

- Lines that are not JSON objects (`null`, a list, text) are skipped. `finished` is a `turn.completed` with no
  `turn.failed` after it; `error` events and error items (such as "Reconnecting...") are not fatal. `resultSubtype` is
  `completed` when finished, `failed` when the last turn event is `turn.failed`, else null. `turns` counts the
  `turn.completed` lines. `modelReported` is null and `denials` 0: codex reports neither.
- Tool calls are the completed `command_execution`, `file_change`, `mcp_tool_call` and `web_search` items. One failed
  when its status is `failed`, or when it is a command with a numeric exit code other than 0.
- `skillStarted`: there is no Skill tool, so the agent reads SKILL.md with a shell command. It is true when a
  completed command (status `completed` or `failed`: a chained `cat ...; ls missing` read it but failed) names
  `.agents/skills/<skill>/SKILL.md`, relative or absolute, in any quoting. Before `.agents` is the start or a character
  outside `A-Z a-z 0-9 . _ -`; after `SKILL.md` the end, a quote, a space, `;`, `&`, `|` or `)`. An `item.started`
  alone, a `.codex/skills/...` path and `SKILL.md.orig` do not count. Misses: `cd .agents/skills/x && cat SKILL.md`
  and a glob such as `.agents/skills/*/SKILL.md`; a plain `ls` of the path counts.
- `costMicros` comes from the last `turn.completed` usage at `price`: ((input - cached) x input price + cached x cached
  price + output x output price) / 1,000,000, in BigInt, rounded half up once. Cache writes and reasoning tokens are
  inside `input_tokens` and `output_tokens` already. Null with no price, no usage, a count that is not a whole number
  0 or more, or cached above input; then a finished run is charged its hard stop.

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
