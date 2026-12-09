# Skill eval: trigger tests

Names such as `run` and `actions`, and `${CLAUDE_SKILL_DIR}`, mean what SKILL.md says (this folder).

## What it answers

`triggers` answers "does the right skill start for the right request, and does a wrong one stay quiet?" for a set
of skills. It sends each request of a set of request lists to a headless `claude -p` of one turn, unless
`--max-turns` says more, records the first skill the agent started (or none), and counts per skill:

- **hits**: requests that should start the skill, and did;
- **misses**: requests that should start it, and started another skill or none (each miss names what started, and
  the first tool used when nothing started);
- **wrong starts**: requests meant for another skill, or for none, that started it.

It also counts the near misses that went right and wrong, flags each request whose repeats did not all start the
same thing (unsteady), and compares the round with an earlier one.

Use it after you write or change a skill's description, to check that a whole set of skills still splits requests
the way you meant. It measures which skill starts, not how well the skill then does its job; for that, use the
blind comparison in SKILL.md.

## The request lists

One JSON file per skill in the `--requests` folder; every `*.json` file directly in it is a list, and other files
are ignored. A list names a skill under test, the requests that should start it, and near misses: requests that
look close but should start another installed skill, or nothing (`"none"`). A skill with
`disable-model-invocation: true` cannot start from a request, so it gets no list and no near miss names it.

```json
{
  "skill": "tidy-notes",
  "should": ["tidy my shopping notes", "my list has the same item three times"],
  "nearMisses": [
    { "request": "pack the kitchen boxes for Friday", "expect": "pack-boxes" },
    { "request": "what time is it in Lisbon", "expect": "none" }
  ]
}
```

Any number of each, at least one request in all. Write requests the way a user would type them, on one line. The
command refuses, naming the file: a file that does not have this shape; a skill that is not under test; a list for
a skill named `round` (its part would clash with `round.json`, see summary.json below); two lists for one skill; an
`expect` that is neither an installed skill nor `"none"`; a near miss that expects its own list's skill; a file over
1,000,000 bytes. For a request it also names where it is (`should 2`, `nearMisses 1`): an empty
request, one with a control character (a line break, a tab, NUL and the like), one over 2,000 characters, and one
that starts with `/` (a typed `/name` never goes through the Skill tool, so it cannot show a trigger) or with `-` (it
would read as an option). A folder with no list is refused too. A skill under test with no list is fine: it is
installed and can still collect wrong starts. Keep the lists outside the skill folders, so they are not installed
with the skills.

## The skills

Every `SKILL.md` below each `--skills` folder is a skill under test; every one below an `--also` folder is installed
beside them and never has a list. Discovery does not look inside a folder that has a `SKILL.md`, skips dot folders
and `node_modules`, and follows a link to a folder, as Claude Code does for a linked skill folder. The name comes
from the frontmatter, and the skill is installed under that name, whatever its folder is called. A `SKILL.md` with no name, a name that is not lower
case letters, digits and `-`, the same name twice, and a folder that does not exist (or holds no skill) are refused.

## What a run sees

Each run gets a fresh folder of its own: `<root>/tmp.XXXXXX/project`, with every skill under test and every
`--also` skill copied into the project's `.claude/skills/<name>/` (the real files, also behind a link, without
`.git`), and an empty HOME beside it. The skills go in the
project and not under HOME because `--setting-sources project` hides skills under HOME. The run also sees Claude
Code's built-in skills (`verify`, `debug`, `code-review` and the rest), which compete with yours like any other skill.

Like `run`, every run has an empty HOME, only the project's settings, no MCP server (`--strict-mcp-config`), no saved
session, and an environment built from the allowlist plus the names you pass with `--pass-env`. ISOLATION.md
explains the allowlist, the login check, `--pass-env` and `--real-home` (your HOME, with the same flags; a weaker
isolation to name in the report). The run folders are not git repositories, and the transcripts are written to
`<lab>/runs/<id>.jsonl`, never into a run folder. The root is made in the temporary folder (set `TMPDIR` to move
it); it is refused when it has a `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `AGENTS.override.md`, `.claude`,
`.agents` or `.codex` in it or above it, when it lies inside a git work tree (`git rev-parse --show-toplevel` succeeds
in it, so a run's git commands would reach that repository), or when the run folders' path holds a word that tells a
run it is measured. Each run's folder is removed when the run ends, and the root once every run has ended, also when a
run fails.

A run whose folder, copy or start fails is a failed run with a note; the round goes on, and summary.json and the
report are still written.

Checked on a real run (Claude Code 2.1.312, October 2026, 380 runs): in a folder that is not a git repository, every
project skill is listed in the init line and a start comes back as `Skill {"skill":"<name>"}` with its bare name. With
`--max-turns 1` the call is printed, then the run ends with the subtype `error_max_turns` and a `total_cost_usd`, and
claude exits 1 (350 of the 380 runs; the 29 that answered with no tool ended `success` and exited 0). A
skill with `allowed-tools` is refused permission in `-p`, but its call is still printed, so it still counts as started.
A run cost 0.08 to 0.10 US dollars with 38 skills installed. One run cost 0.21 against a hard stop of 0.16 and ended
`error_max_budget_usd` with its call printed: claude checks `--max-budget-usd` after a turn, not during it, so the hard
stop does not cut a single turn short.

The arguments of every run are exactly:

```
claude -p <request> --max-turns <n> --output-format stream-json --verbose --model <model> --setting-sources project
  --strict-mcp-config --no-session-persistence --max-budget-usd <hard stop>
```

with `<n>` the `--max-turns` option (default 1).

Nothing else: `--bare` accepts only an API key, and `--disable-slash-commands` turns off every skill.

## Turns

A run has one turn unless `--max-turns` says more. When the agent's first move is a Skill call, the run records that
skill. When it first looks around (a Read, an `ls`, a search) it may well have started the skill in its second turn,
which a one-turn run never sees. So a miss that started nothing is split in two: "answered or did nothing" (no tool
at all) and "looked first" (a tool, counted by name). Many "looked first" misses mean the one-turn limit costs that
skill; many "answered" ones mean the description did not reach the agent.

`--max-turns 2` (at most 3) lets a run that looks around first still start a skill. The main agent's first Skill call
in any turn counts, and the run records the turn it came in: the number of distinct message ids of the main agent's
assistant lines up to and including the line with that call. claude prints each content block of one reply as its own
line with the same message id, so a text and a tool call in one reply are one turn.

## How a run is counted

- **What started** is the `skill` of the main agent's first Skill call: a call made by a subagent does not count. It
  is compared by the part after its last colon, so a plugin or uploaded skill that comes back as
  `moving-kit:pack-boxes` counts as `pack-boxes`. No Skill call, or one without a skill name, is "none".
- A built-in skill counts as another skill, by name: a should request that started `verify` is a miss, and `verify`
  gets a wrong start.
- A should run is meant for its list's skill; a near miss is meant for its `expect`. A run that started a skill other
  than the one it was meant for is a wrong start for the skill it started.
- A near miss is right when its `expect` started, or when nothing started (nothing starting is never a misfire).
- **The turn** of a start counts the main agent's assistant messages by their distinct ids, up to and including the
  one with the first Skill call; a line with no id counts as a message of its own, and a subagent's lines never
  count. Nothing started is no turn (`null`).
- A request is unsteady when its repeats did not all start the same thing.
- A run with no result line failed. A failed run that started nothing, and a run not made, are left out of every
  count; a failed run that started a skill before it stopped still counts. A run that exits nonzero with a result
  line is not failed.
- A run gets a note when it has no result line, exits nonzero, or its first line lists skills without one of the
  installed ones. Exit 1 after a result line with the subtype `error_max_turns` gets no note: that is how every
  run ends that used a tool in its last turn. Any other exit code, a signal, or exit 1 after another subtype
  (`success`, `error_max_budget_usd`) keeps its note.

## Cost

Every run costs real money. The cost rules:

- **The estimate** is runs x `--usd-per-run` (default 0.08 US dollars, the cost of a one-turn run measured when the
  mode was planned). Runs are every request times `--repeats` (default 2).
- **More turns cost more.** A second turn reads the cached prompt and adds, by estimate and not yet measured, about
  0.02 to 0.04 US dollars a run. So raise `--usd-per-run` with `--max-turns` (0.12 for two turns).
- **`--plan` first.** It prints the skills, the requests, the repeats, the max turns, the runs, the estimate and the
  cap, and stops: no run, no login check, no root, nothing written. It checks the skills, the lists, the baseline,
  and that the lab folder holds no summary.json and no `summary` that is not an empty folder, and is not inside an
  input folder. Tell the user the run count and the estimate, and wait for a yes before the round without `--plan`.
- **The price** is the highest real cost of a run seen so far, never lowered, and at least `--usd-per-run`.
- **The hard stop** of a run is twice the price when it starts, passed as `--max-budget-usd`.
- **The cap** (`--max-usd`, required) refuses, before any call, a round whose estimate passes it (raise the cap or
  lower `--repeats`) and a cap below one hard stop. During the round, a run starts only when what was spent, plus the
  hard stops of the runs in flight, plus its own hard stop, is at most the cap. So the round stops before it can
  pass the cap. When the next run does not fit, the round waits for a run in flight to end and checks again; with
  none in flight it stops, and the rest are "not run (cap)". Only one run starts until the first real cost is known.
  Leave room above the estimate, about one hard stop per parallel run, or the round ends before its last runs.
- **What a run costs**: the cost on its result line; its hard stop when it started claude and printed no cost;
  nothing when claude never started. If a run still costs more than its hard stop and the round ends above the cap,
  the report says by how much and the round exits 1.
- **Parallel runs** default to 3 (`--parallel`, 1 to 10), to stay under rate limits. Each run may take up to
  `--timeout-min` minutes (default 5).
- Money is held as whole micro-dollars and printed in dollars and cents, rounded once, half up. `--max-usd` and
  `--usd-per-run` take a number with at most 6 decimals.

## The skill listing budget

With many skills installed, Claude Code may shorten or drop skill descriptions from what the agent sees, and a skill
whose description was dropped cannot be picked. Each run's first transcript line lists the skills it was offered;
a run whose list lacks an installed skill gets a note. To raise the budget, set `SLASH_COMMAND_TOOL_CHAR_BUDGET` and
pass it with `--pass-env SLASH_COMMAND_TOOL_CHAR_BUDGET`.

## summary.json

Written to `<lab>/summary.json` after the round, and in parts to `<lab>/summary/` (see below). A lab folder that
already holds one is refused.

- `format`: 1. `model`, `repeats`, `maxTurns` (a summary without it reads as 1), `at` (ISO time), `skills` (under
  test), `also`, `parallel`, `realHome`.
- `currency`: `USD`, for every amount below. `capMicros`, `usdPerRunMicros`, `estimateMicros`, `costMicros` (spent,
  counted as in the cost rules), `runsPlanned`, `runsMade`. All money in micro-dollars (1 US dollar is 1,000,000).
- `runs`: one entry per planned run, in plan order: `id` (list, kind, index and repeat, as `tidy-notes-s1-r2` or
  `tidy-notes-n2-r1`), `list`, `kind` (`should` or `nearMiss`), `index`, `repeat`, `request`, `expect`, `started`
  (a bare name, `none`, or `null` for a run not made), `firstTool`, `turn` (the turn of the start; `null` when nothing
  started, for a run that never started claude and for a run not made), `costMicros`, `result` (the result line's
  subtype, `no result line`, `failed before claude started`, or `not run (cap)`), `finished`, `spawned` (whether
  claude started) and `notes`.
- `perSkill`: for every skill with a list or a start, built-ins included: `hits`, `shouldRuns`, `misses` (each with
  `id`, `request`, `started` and `firstTool`) and `wrongStarts` (each with `id`, `list`, `kind`, `request` and
  `meantFor`).
- `nearMisses`: `right`, `total`, and `wrong` (each with `id`, `list`, `request`, `expect` and `started`).
- `unsteady`: each request whose runs differ, with `list`, `kind`, `index`, `request` and the names that started.
- `missKinds`: over the should runs that started nothing, `answered`, `lookedFirst`, and `byTool` (the count per
  first tool).

The command prints a report from it: the cost line (and how far above the cap, if it ended there), one line per
skill (with `maxTurns` above 1, its hits by turn, as `hits 3 of 4 (turn 1: 1, turn 2: 2)`, then one `Hits by turn:`
line over all skills), the near misses right with, for those that name a skill, how many started it and how many
started nothing (`Near misses right: 152 of 152 (of 124 that name a skill: 79 started it, 45 started nothing)`), the
wrong near misses, the unsteady requests, the miss kinds, each run's notes and the runs not made. It exits 0 when
every planned run ran and finished within the cap, 1 when the round stopped at the cap, ended above it, a run failed,
or the round was refused, and 2 on a usage error.

## The summary in parts

A summary of a large round passes 20,000 bytes, the largest file the repository may track, so every round also
writes it in parts to `<lab>/summary/`, and a lab whose `summary` is not an empty folder is refused:

- `<list>.json` for each list: `{ "format": 1, "part": "<list>", "runs": [...], "perSkill": { "<list>": {...} },
  "nearMisses": { "wrong": [...] }, "unsteady": [...] }`, with that list's runs and its entries of each count.
- `round.json`: everything else, without `runs`, with `"part": "round"` and a `perSkill` holding only the skills that
  have no list (built-ins that started, `--also` skills).

A part over 20,000 bytes is still written, with a warning. For a summary.json made before rounds wrote parts, run
`node "${CLAUDE_SKILL_DIR}/skill-eval.mjs" split-summary <summary.json> --out <new folder>`: it writes the same
parts, and refuses an `--out` that is not empty, a summary without `"format": 1`, and a list name that is `round` or
not lower-case letters, digits and `-`. Commit the folder of parts as the baseline, not summary.json.

## Comparing with an earlier round

`--baseline <older summary.json or folder of parts>` checks the baseline before any call, and after the report
prints what got better or worse: per skill, hits and wrong starts that went up or down; per request (matched by
list, kind and request text), a change in the share of its runs that were right (a should run that started its
list's skill, or a right near miss); and the requests that are new or gone. A file must hold `"format": 1`. A folder
is read as `round.json` plus every other `*.json` in it (other files are ignored; a link to a file is read as the
file) and merged back into one summary; it is refused without `round.json`, with a `*.json` entry that is not a file
or a link to one, with a part that lacks `"format": 1`, or with a skill or a run id in two parts.
When the baseline and this round ran with different max turns, the first line says so:
`note: max turns differ: baseline 1, this round 2`. Compare rounds made with the same model, repeats and max turns.

## Reading one run

To see what a run did, pass its transcript to `actions`:
`node "${CLAUDE_SKILL_DIR}/skill-eval.mjs" actions <lab>/runs/<id>.jsonl`.
