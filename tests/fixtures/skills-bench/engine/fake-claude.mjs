#!/usr/bin/env node
// A stand-in for the `claude` command, for the Skills Bench engine tests (tests/skills-bench-engine-*.test.mjs), so no
// model is ever called.
//
// `--version` prints one plain line. `auth status` prints { loggedIn } and exits 1 when logged out: it is logged in
// when ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN is present and not empty, or when HOME holds .claude/.credentials.json.
// Any other call is a run: it learns its arm from the installed .claude/skills/<name>/SKILL.md (none installed is
// "without"), writes made.txt with its arm and prints stream-json lines. With a skill it starts the skill; without, a
// subagent starts it, which a reader must not count. Every call writes { kind, argv, cwd, names, home, skill, tracked,
// at } to a new file <pid>-<hex>.json in the folder FAKE_ENGINE_LOG names: names lists the variables that reached it,
// never their values; skill is the installed skill's name (null for none or for a call that is not a run); tracked
// says whether .claude/skills/<skill>/SKILL.md is in git at HEAD in the working folder; at is the time in ms.
//
// FAKE_ENGINE_MODE, which reaches it only through passEnv, changes a run:
//   fail     prints the first line, then exits 1 with no result line;
//   hang     ignores SIGTERM, starts a grandchild that ignores SIGTERM too and keeps standard output open, and sleeps
//            about 6 s; on SIGTERM it writes term-<pid> in the log folder;
//   escape   ignores SIGTERM and starts a grandchild in its own process group that holds standard output open for
//            about 12 s; it writes escaped-<grandchild pid> in the log folder, so a test can stop it;
//   wait     prints the first line, then waits (up to 10 s) for a file named go in its working folder;
//   nocost   prints a result line with no cost;
//   refuse   one command is refused: a failed tool call and a permission denial;
//   local-settings  as a normal run, after writing .claude/settings.local.json in its working folder, as claude may;
//   linger   as a normal run, result line included, then waits (up to 10 s) for a file named go in its working folder.
import { writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const cwd = process.cwd();
const env = process.env;
const mode = env.FAKE_ENGINE_MODE || '';
const kind = argv[0] === '--version' ? 'version' : argv[0] === 'auth' ? 'auth' : 'run';
const skillsDir = join(cwd, '.claude', 'skills');
const skill = kind === 'run' && existsSync(skillsDir) ? readdirSync(skillsDir).find((d) => existsSync(join(skillsDir, d, 'SKILL.md'))) ?? null : null;
const tracked = !!skill && existsSync(join(cwd, '.git'))
  && spawnSync('git', ['cat-file', '-e', `HEAD:.claude/skills/${skill}/SKILL.md`], { cwd, stdio: 'ignore' }).status === 0;

if (env.FAKE_ENGINE_LOG) {
  mkdirSync(env.FAKE_ENGINE_LOG, { recursive: true });
  const rec = { kind, argv, cwd, names: Object.keys(env).sort(), home: env.HOME, skill, tracked, at: Date.now() };
  writeFileSync(join(env.FAKE_ENGINE_LOG, `${process.pid}-${randomBytes(3).toString('hex')}.json`), JSON.stringify(rec));
}

if (kind === 'version') {
  process.stdout.write('9.9.9 (Fake Claude)\nsecond line\n');
  process.exit(0);
}
if (kind === 'auth') {
  const loggedIn = !!env.ANTHROPIC_API_KEY || !!env.CLAUDE_CODE_OAUTH_TOKEN
    || (!!env.HOME && existsSync(join(env.HOME, '.claude', '.credentials.json')));
  process.stdout.write(JSON.stringify({ loggedIn }));
  process.exit(loggedIn ? 0 : 1);
}

const arm = skill ? 'with' : 'without';
const out = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);
out({ type: 'system', subtype: 'init', cwd, model: 'fake-model-1', skills: skill ? [skill, 'verify'] : ['verify'] });

if (mode === 'fail') {
  process.stderr.write('fake failure\n');
  process.exit(1);
}
if (mode === 'hang') {
  process.on('SIGTERM', () => {
    if (env.FAKE_ENGINE_LOG) writeFileSync(join(env.FAKE_ENGINE_LOG, `term-${process.pid}`), '');
  });
  spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setTimeout(() => {}, 6000);"], { stdio: ['ignore', 'inherit', 'ignore'] });
  setTimeout(() => process.exit(0), 6000);
} else if (mode === 'escape') {
  process.on('SIGTERM', () => {});
  // detached: a new session and process group, out of reach of a kill of the run's group, holding standard output.
  const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 12000);'], { stdio: ['ignore', 'inherit', 'ignore'], detached: true });
  if (env.FAKE_ENGINE_LOG) writeFileSync(join(env.FAKE_ENGINE_LOG, `escaped-${g.pid}`), '');
  setTimeout(() => process.exit(0), 12000);
} else if (mode === 'wait' || mode === 'linger') {
  if (mode === 'linger') finish();
  const until = Date.now() + 10_000;
  const poll = () => (existsSync(join(cwd, 'go')) || Date.now() > until ? mode === 'wait' && finish() : setTimeout(poll, 50));
  poll();
} else {
  finish();
}

function finish() {
  if (mode === 'local-settings') {
    mkdirSync(join(cwd, '.claude'), { recursive: true });
    writeFileSync(join(cwd, '.claude', 'settings.local.json'), '{}\n');
  }
  let id = 0;
  const step = (name, input, { fail = false, parent = null } = {}) => {
    const tid = `t${++id}`;
    out({ type: 'assistant', message: { role: 'assistant', model: 'fake-model-1', content: [{ type: 'tool_use', id: tid, name, input }] }, parent_tool_use_id: parent });
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tid, content: fail ? 'refused' : 'ok', is_error: fail }] }, parent_tool_use_id: parent });
    return tid;
  };
  if (skill) step('Skill', { skill });
  else step('Skill', { skill: 'tidy-notes' }, { parent: step('Agent', { subagent_type: 'general-purpose', description: 'look around' }) });
  writeFileSync(join(cwd, 'made.txt'), `arm ${arm}\n`);
  step('Write', { file_path: join(cwd, 'made.txt') });
  const denials = [];
  if (mode === 'refuse') {
    step('Bash', { command: 'rm -rf build' }, { fail: true });
    denials.push({ tool_name: 'Bash', tool_input: { command: 'rm -rf build' } });
  }
  const result = { type: 'result', subtype: 'success', is_error: false, num_turns: id + 1, duration_ms: 1200, result: 'Done.', permission_denials: denials };
  if (mode !== 'nocost') result.total_cost_usd = 0.0123455;
  out(result);
}
