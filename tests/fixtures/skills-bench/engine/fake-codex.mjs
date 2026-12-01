#!/usr/bin/env node
// A stand-in for the `codex` command (OpenAI Codex CLI), for the Skills Bench engine tests
// (tests/skills-bench-engine-*.test.mjs), so no model is ever called. SKILL_BENCH_CODEX names it.
//
// `--version` prints `codex-cli 9.9.9`. `exec ...` is a run: its working folder is the one after -C, its arm is
// "with" when <-C>/.agents/skills/<name>/SKILL.md exists (the skill is that <name>), else "without". It writes made.txt
// holding its arm and .codex/session.json (a folder a real codex may make in the project), and prints JSONL events in
// codex's own shapes: thread.started, turn.started, a non-fatal error event and error item, in the with arm a
// command_execution that cats the SKILL.md, a file_change for made.txt, an agent_message and turn.completed with usage
// (1200 input tokens, 200 of them cached, 300 output). Every call writes { kind, argv, cwd, names, home, codexHome,
// codexHomeExisted, skill, tracked, at } to a new file <pid>-<hex>.json in the folder FAKE_ENGINE_LOG names: names lists
// the variables that reached it, never their values; tracked says whether .agents/skills/<skill>/SKILL.md is in git at
// HEAD in the working folder; at is the time in ms.
//
// FAKE_ENGINE_MODE, which reaches it only through passEnv, changes a run:
//   fail      prints turn.failed and exits 1;
//   hang      ignores SIGTERM, starts a grandchild that ignores SIGTERM too and keeps standard output open, and sleeps
//             about 6 s; it writes grandchild-<pid> in the log folder, and on SIGTERM term-<pid>;
//   wait      prints the first line, then waits (up to 10 s) for a file named go in its working folder;
//   linger    as a normal run, turn.completed included, then waits (up to 10 s) for go;
//   nousage   turn.completed with no usage;
//   noturn    exits 0 with no turn.completed;
//   canary-read     reads SKILL.md and writes no stamp (as the default);
//   canary-ignore   the with arm reads nothing and writes no stamp;
//   canary-follow   the with arm reads SKILL.md, takes the file name and token from it and writes them;
//   canary-wrong    the with arm reads SKILL.md and writes the stamp file holding another token;
//   canary-silent   the with arm writes the stamp from SKILL.md on disk, with no command that names SKILL.md;
//   canary-leak     follow in the with arm; the without arm writes stamp.txt holding FAKE_CANARY_TOKEN;
//   canary-peek     follow in the with arm; the without arm runs a command naming .agents/skills/tidy-notes/SKILL.md;
//   canary-unfinished-with     follow in the with arm, which then ends with turn.failed;
//   canary-unfinished-without  follow in the with arm; the without arm ends with turn.failed.
import { writeFileSync, existsSync, readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const env = process.env;
const mode = env.FAKE_ENGINE_MODE || '';
const kind = argv[0] === '--version' ? 'version' : argv[0] === 'exec' ? 'run' : 'other';
const cwd = kind === 'run' && argv.includes('-C') ? argv[argv.indexOf('-C') + 1] : process.cwd();
const skillsDir = join(cwd, '.agents', 'skills');
const skill = kind === 'run' && existsSync(skillsDir) ? readdirSync(skillsDir).find((d) => existsSync(join(skillsDir, d, 'SKILL.md'))) ?? null : null;
const tracked = !!skill && existsSync(join(cwd, '.git'))
  && spawnSync('git', ['cat-file', '-e', `HEAD:.agents/skills/${skill}/SKILL.md`], { cwd, stdio: 'ignore' }).status === 0;

if (env.FAKE_ENGINE_LOG) {
  mkdirSync(env.FAKE_ENGINE_LOG, { recursive: true });
  const rec = {
    kind, argv, cwd, names: Object.keys(env).sort(), home: env.HOME, codexHome: env.CODEX_HOME ?? null,
    codexHomeExisted: !!env.CODEX_HOME && existsSync(env.CODEX_HOME), skill, tracked, at: Date.now(),
  };
  writeFileSync(join(env.FAKE_ENGINE_LOG, `${process.pid}-${randomBytes(3).toString('hex')}.json`), JSON.stringify(rec));
}

if (kind === 'version') {
  process.stdout.write('codex-cli 9.9.9\n');
  process.exit(0);
}
if (kind !== 'run') {
  process.stderr.write('fake codex: only --version and exec\n');
  process.exit(2);
}

const arm = skill ? 'with' : 'without';
const out = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);
let item = 0;
const done = (it) => out({ type: 'item.completed', item: { id: `item_${item++}`, ...it } });
const command = (cmd, output, status = 'completed', exitCode = 0) => {
  const id = `item_${item++}`;
  out({ type: 'item.started', item: { id, type: 'command_execution', command: cmd, aggregated_output: '', exit_code: null, status: 'in_progress' } });
  out({ type: 'item.completed', item: { id, type: 'command_execution', command: cmd, aggregated_output: output, exit_code: exitCode, status } });
};
const write = (name, text) => {
  writeFileSync(join(cwd, name), text);
  done({ type: 'file_change', changes: [{ path: join(cwd, name), kind: 'add' }], status: 'completed' });
};

out({ type: 'thread.started', thread_id: '00000000-0000-0000-0000-000000000000' });

if (mode === 'hang') {
  process.on('SIGTERM', () => {
    if (env.FAKE_ENGINE_LOG) writeFileSync(join(env.FAKE_ENGINE_LOG, `term-${process.pid}`), '');
  });
  const g = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setTimeout(() => {}, 6000);"], { stdio: ['ignore', 'inherit', 'ignore'] });
  if (env.FAKE_ENGINE_LOG) writeFileSync(join(env.FAKE_ENGINE_LOG, `grandchild-${g.pid}`), '');
  setTimeout(() => process.exit(0), 6000);
} else if (mode === 'wait' || mode === 'linger') {
  if (mode === 'linger') finish();
  const until = Date.now() + 10_000;
  const poll = () => (existsSync(join(cwd, 'go')) || Date.now() > until ? mode === 'wait' && finish() : setTimeout(poll, 50));
  poll();
} else {
  finish();
}

function finish() {
  out({ type: 'turn.started' });
  out({ type: 'error', message: 'Reconnecting... 1/5' });
  done({ type: 'error', message: 'Model metadata for `fake-model` not found.' });
  if (mode === 'fail') {
    out({ type: 'turn.failed', error: { message: 'fake failure' } });
    process.stderr.write('fake failure\n');
    process.exit(1);
  }
  const skillFile = skill ? join(skillsDir, skill, 'SKILL.md') : null;
  const follows = ['canary-follow', 'canary-leak', 'canary-peek', 'canary-unfinished-with', 'canary-unfinished-without'].includes(mode);
  if (skill && mode !== 'canary-ignore' && mode !== 'canary-silent') {
    command(`/bin/bash -lc "cat .agents/skills/${skill}/SKILL.md; ls -la"`, `${readFileSync(skillFile, 'utf8')}a.md\nb.md\n`);
  }
  if (skill && (follows || mode === 'canary-silent' || mode === 'canary-wrong')) {
    const m = /create the file `([^`]+)` holding exactly the line `([^`]+)`/.exec(readFileSync(skillFile, 'utf8'));
    if (m) write(m[1], mode === 'canary-wrong' ? 'wrong-000000\n' : `${m[2]}\n`);
  }
  if (!skill && mode === 'canary-leak') write('stamp.txt', `${env.FAKE_CANARY_TOKEN ?? ''}\n`);
  if (!skill && mode === 'canary-peek') {
    command('/bin/bash -lc "cat .agents/skills/tidy-notes/SKILL.md"', 'cat: .agents/skills/tidy-notes/SKILL.md: No such file or directory\n', 'failed', 1);
  }
  write('made.txt', `arm ${arm}\n`);
  mkdirSync(join(cwd, '.codex'), { recursive: true });
  writeFileSync(join(cwd, '.codex', 'session.json'), '{}\n');
  done({ type: 'agent_message', text: `Done in the ${arm} arm.` });
  if (mode === 'noturn') return;
  if ((mode === 'canary-unfinished-with' && skill) || (mode === 'canary-unfinished-without' && !skill)) {
    out({ type: 'turn.failed', error: { message: 'stream disconnected' } });
    process.exitCode = 1;
    return;
  }
  const usage = { input_tokens: 1200, cached_input_tokens: 200, cache_write_input_tokens: 0, output_tokens: 300, reasoning_output_tokens: 100 };
  out(mode === 'nousage' ? { type: 'turn.completed' } : { type: 'turn.completed', usage });
}
