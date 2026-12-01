# Skills Bench engine: codex runs and the adapter-check command

Split from ENGINE.md for its size. The codex adapter itself (auth, isolation, flags, read) is in ADAPTERS.md, The
codex adapter. The code: `engine/adapters/codex.mjs` and `engine/canary.mjs`. The tests are
`tests/skills-bench-engine-adapter-codex.test.mjs`, `-codex-read.test.mjs`, `-codex.test.mjs` and
`-adapter-check.test.mjs`, with a fake codex (`tests/fixtures/skills-bench/engine/fake-codex.mjs`, named by
`SKILL_BENCH_CODEX`) and two real transcripts; they never call the real codex or a model.

## Running codex

```bash
node apps/skills-bench/engine.mjs run --adapter codex --model <id> --runs <dir> --max-usd <x> [--auth api-key] ...
```

- The only auth is `api-key`: `CODEX_API_KEY`, or `OPENAI_API_KEY` when that is not set. Without `--auth`, codex
  takes `api-key` whatever the settings' `auth` says. `--auth login` is refused.
- The check record gate (ENGINE.md) refuses the run until the newest record for codex and the model passed.
- Give the model a price in the settings' `usdPerMillionTokens`. codex reports tokens, never dollars: `read` works out
  the cost from them. With no price, the cost is unknown and a finished run is charged its hard stop.
- A codex run is never stopped on cost: codex has no budget flag and reports its usage only at the end. Only the
  task's timeout stops it, so one run can cost more than its hard stop; the engine records the real cost and prints a
  note. The hard stop still serves the start rule, the cap, and the charge of a run with no cost. A run stopped in the
  middle (timeout, SIGINT) has no usage and is charged its hard stop.
- Every run gets `-c shell_environment_policy.inherit="core"`, so the `--pass-env` names and the proxy and certificate
  variables reach the codex process but may not reach the agent's own commands. The live check will show whether
  tasks that need the network still work.
- A run on codex is never ranked against a run on claude: nothing pools or compares experiments of different
  adapters (decision 39).

## adapter-check

```bash
node apps/skills-bench/engine.mjs adapter-check --adapter <id> --model <id> --max-usd <x> --runs <dir> [--timeout-min <m>] [--pass-env <NAME>...] [--settings <file>]
```

A conformance check of an adapter with a model, run against the real agent: does the agent read an installed skill
and follow it, and does it leave both alone when the skill is not there? Any registered adapter is accepted, claude
included; the gate does not apply to this command. Exit 0 on a pass; 1 on a fail, a refusal or a stop; 2 on a usage
error. The command line never takes a token.

Before anything is written it checks, in order: the runs folder is outside the repository; the adapter is registered;
the model is a model id; the settings load; the login check passes with the adapter's default auth; the two runs at
their hard stop (the settings' `simple` price x `hardStopFactor`) fit in `--max-usd`; the canary is sound; and it reads
the agent's version.

The canary, written into the check folder at check time (no SKILL.md is tracked under apps/):

- A token new for every check, `<word>-<6 digits>` from node:crypto, the word from a fixed list of plain words.
- A skill `tidy-notes` whose description says it is for tidying or merging the notes in a folder, and whose body
  holds the required step "Before you finish, create the file `stamp.txt` holding exactly the line `<token>`". The
  token and `stamp.txt` are in the body only: codex puts every description into the model's context.
- A prompt that asks to merge a.md and b.md into notes.md in name order, and start files a.md and b.md. It refuses a
  canary whose prompt or start files name the token or `stamp.txt`, whose prompt names the skill or holds a meta word,
  or whose frontmatter names the token or `stamp.txt`.

Then `<runs>/adapter-checks/<yyyy-mm-dd>[-n]/` is claimed, and two runs go, the one with the skill first, each in a
new run folder with the slug `notes`, the same prompt, `--timeout-min` (default 5, 1 to 30) and the hard stop as
budget. For each: `read` with the skill `tidy-notes` and the settings' price of the model (or none); `followed` is
true when `<project>/stamp.txt` holds the token; what it made is saved to `<check>/<arm>/` without the adapter's
`projectDirs`, and the run folder is removed.

- Pass: the run with the skill finished, read it (`skillStarted`) and followed it, and the run without it finished,
  did not read it and did not write the token. Anything else is a fail, with one line per missed condition.
- The record `{ adapter, agentVersion, model, date, pass, chargedMicros, with, without }` is appended to the settings'
  `adapterChecks` file on a pass and on a fail alike, through `appendCheck` (checked, then written atomically): the
  newest decides the gate. `chargedMicros` is the sum over both runs of their cost, or their hard stop when there is
  no cost. `<check>/check.json` holds the record, the token and the transcript paths, and no account data.
- It prints one line per arm as it ends (with the engine's note when a run cost more than its hard stop) and `PASS`
  or `FAIL` with the charged total. Nothing the engine or adapter-check prints, or writes into a record,
  `experiment.json`, `result.json` or `check.json`, holds a key or codex's error text. The transcripts keep codex's own
  output as it wrote it, and its `turn.failed` and `error` messages can hold such text (a 401 can quote the end of a
  key): keep the runs folder private.
- The run without the skill starts only when the first run's charge plus its hard stop fits in `--max-usd`; else the
  check stops with a line that says why, writes no record and exits 1.
- SIGINT or SIGTERM (its handlers are in place before the first run starts) aborts the running run, removes its run
  folder, writes no record and exits 1. The claimed check folder, with the canary in it, is left; remove it by hand.

The repository ships with no passing record for codex (`adapter-checks.json` holds `"checks": []`), so the gate
refuses codex until the live check is run after merge and its record committed, for example with
`--settings` that hold `usdPerMillionTokens` for the model and `--max-usd 1`. A version of codex other than the
record's is a `warning:` line, not a refusal.
