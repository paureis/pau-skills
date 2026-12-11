# agent-orchestration

Skills: `methodology` (the method document, two adoption prompts and templates), `codebase-oracle` (with
`TIERS.md` and the explorer and explainer briefs),
`parallel-worktrees` (with `worktrees.mjs`), `lean-subagent-dev` (with a brief template, `TRIAGE.md`,
`review-scope.mjs`, `review-scope-rules.mjs` and `review-scope-checklist.mjs`, identical copies of the ones in `review-triage`), `arena` (with `arena.mjs` and the candidate
and judge briefs), `overnight-run` (with `log.mjs`, `LOOP.md`, `AUDIT.md`,
`PROTECTION.md`, `CONTRACT.md` and `WAKE.md`), `geppetto` (with `COVENANT.md`, `PRODUCTION-RULES.md`, `check-agents.mjs` and its modules
`check-agents-yaml.mjs` and `check-agents-checks.mjs`, the five agents under `roster/`, and `templates/designer.md`). Hooks: no-idle (turn it off with `"hooks": { "no-idle": false }`, see
[hooks/README.md](../../hooks/README.md)) and subagent-watchdog: inside a subagent it adds a note, then asks, when
the same command reruns with no edit or many tool calls pass with no edit, and in the main session it lists the
running subagents when one looks stuck. It never stops an agent. Options and rules are in
[hooks/agent-orchestration/subagent-watchdog.md](../../hooks/agent-orchestration/subagent-watchdog.md); turn it off with
`"hooks": { "subagent-watchdog": false }`.

## lean-subagent-dev configuration

The usage budget comes from the `LEAN_SUBAGENT_BUDGET` environment variable (`tight`, `normal` or `generous`), else
`delegation.budget` in `.claude/review-rules.json`, else `normal`. The variable wins because the budget belongs to the
person more than to the project; set it once in the `env` block of your user `settings.json`:

```json
{ "env": { "LEAN_SUBAGENT_BUDGET": "tight" } }
```

| Budget | Delegate | Subagent model | Subagent effort | Review |
|---|---|---|---|---|
| tight | changes of 5+ files | the session's; a smaller one for mechanical work only on your yes, never for risky paths | builder `medium` | the orchestrator's own checks |
| normal | any change in behaviour or tests, and changes of 3+ files | the session's | builder and plan checker `high` | checks plus a read of every risky file |
| generous | any change in behaviour or tests, and changes of 2+ files | the session's | builder, plan checker and reviewer `high` | plus a reviewer subagent on risky files |

The rest of `.claude/review-rules.json` (must-fix list, risky paths, checks, and `delegation.minFiles` and
`delegation.log`) is described in [the verification README](../verification/README.md#review-triage-configuration).

## No-idle hook

Every subagent gets this paragraph as start-up context (SubagentStart), whether it is launched in the foreground, in
the background, in a worktree or as a fork:

> [no-idle] Rule: an agent that ends its turn waiting is not resumed by anything. You may start background processes,
> but never end your turn waiting for a monitor, a task or a message. To wait, use a bounded loop in the foreground,
> ten minutes at most per call, that prints the last observed state when it expires. If something does not finish in
> time, deliver your report anyway and say what was left running and what was left undone.

The copy ends with `(via: start)`. With `rewritePrompt` on, the copy appended to the prompt ends with
`(via: prompt)`, so you can see which path reached the agent. The hook never approves or denies a launch, always
exits 0, and stays silent on input it does not understand.

### Configuration

Set `NO_IDLE_RULE` to replace the text, for example in the `env` block of your `settings.json`:

```json
{ "env": { "NO_IDLE_RULE": "[no-idle] Never end your turn waiting; poll in a bounded loop of at most five minutes." } }
```

To also append the rule to the prompt of every `Agent` or `Task` call, set `rewritePrompt` in
`.claude/pau-skills.json` (your user file or the project's):

```json
{ "no-idle": { "rewritePrompt": true } }
```

It is off by default, and only `true` turns it on. Even when it is on, it is skipped for a call made in auto mode,
because auto mode can refuse a call whose input a hook changed after review and ask for it again.

To turn the hook off, set `{ "hooks": { "no-idle": false } }` in `.claude/pau-skills.json` or run with
`PAU_SKILLS_DISABLE=no-idle`. It stays silent on its own in a project whose `.claude/settings.json` or
`.claude/settings.local.json` registers a hook command that names `no-idle` (or `no_idle`, `noidle`), so a project
with its own copy does not get the rule twice. A project hook with another name needs the switch above.

### Known interaction

With `rewritePrompt` on, the PreToolUse path returns the complete tool input with only `prompt` changed, because
Claude Code validates `updatedInput` as a complete input. If another hook also rewrites `Agent` launches, hooks run
in parallel and the last one to resolve wins. In auto mode the hook does not rewrite.

## geppetto: the roster

Install copies `roster/*.md` into the project's `.claude/agents/`, where it is committed so the agents work in cloud
sessions and on every computer, and adds `.claude/worktrees/` to `.gitignore`. `eng-lead` plans, and after a yes
starts the builders and reviewers; it then returns one fix-round message per builder, and the main session sends
them and merges. Audit with `node check-agents.mjs --project <root> [--user <dir>] [--dir <folder>] [--json]`; it
exits 1 on errors. A missing covenant is an error in the project and a warning for personal agents in the user
scope. The overlap warning fires at a word-set score of 0.5. `builder` and `reviewer` carry the production rules
block from `PRODUCTION-RULES.md` (a copy of the one in `launch-readiness`); the audit checks it only where an agent
has one. A designer is made with Create from `templates/designer.md`, never installed with the roster.
