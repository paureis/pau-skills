// The Skills Bench engine's codex adapter (apps/skills-bench/engine/adapters/codex.mjs): the auth plan, what reaches a
// run, the refused passEnv names, the exact arguments, the process (timeout, abort, a transcript written as it comes,
// a failed run), checkAuth and version. read is in tests/skills-bench-engine-codex-read.test.mjs. Every run goes to
// the fake codex (SKILL_BENCH_CODEX, set below before anything runs) and every test that starts it checks the fake's
// log, so a run of the real codex would fail the test. Nothing calls a model or reads the real HOME.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { codex, codexCommand, codexEnv } from '../apps/skills-bench/engine/adapters/codex.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, 'fixtures', 'skills-bench', 'engine');
const FAKE = join(FIX, 'fake-codex.mjs');
const SKILL = join(FIX, 'adapter', 'skill');
const KEY = 'CODEX_API_KEY';
const OPENAI = 'OPENAI_API_KEY';
const LOG_PASS = ['FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE'];
const saved = { TMPDIR: process.env.TMPDIR, SKILL_EVAL_CLAUDE: process.env.SKILL_EVAL_CLAUDE, SKILL_BENCH_CODEX: process.env.SKILL_BENCH_CODEX };
process.env.SKILL_BENCH_CODEX = FAKE;
process.env.SKILL_EVAL_CLAUDE = join(FIX, 'fake-claude.mjs');
const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'q-')));
process.env.TMPDIR = TMP;

before(() => { process.env.SKILL_BENCH_CODEX = FAKE; });
after(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(TMP, { recursive: true, force: true });
});

/** A run folder by hand: the project (with the skill for the with arm), its empty HOME, a user HOME and a log. */
function folders(arm = 'with') {
  const root = realpathSync(mkdtempSync(join(TMP, 'p-')));
  const f = { root, project: join(root, 'notes'), home: join(root, 'home'), user: join(root, 'user'), log: join(root, 'log') };
  for (const d of [f.project, f.home, f.user]) mkdirSync(d);
  if (arm === 'with') codex.installSkill(f.project, SKILL, 'tidy-notes');
  return f;
}

const envFor = (f, extra = {}) => ({
  PATH: process.env.PATH, TMPDIR: TMP, HOME: f.user, FAKE_ENGINE_LOG: f.log, OTHER_THING: 'kept-out', ANTHROPIC_API_KEY: 'value-c', ...extra,
});
const logs = (f) => (existsSync(f.log) ? readdirSync(f.log).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(readFileSync(join(f.log, n), 'utf8'))) : []);
const runs = (f) => logs(f).filter((l) => l.kind === 'run');

async function runFake({ extra = { [KEY]: 'value-a', [OPENAI]: 'value-b' }, arm = 'with', mode, passEnv = [], ...rest } = {}) {
  const f = folders(arm);
  const env = envFor(f, { ...extra, ...(mode ? { FAKE_ENGINE_MODE: mode } : {}) });
  const plan = codex.authPlan({ auth: 'api-key', env });
  const transcriptFile = join(f.root, 'out', 'run.jsonl');
  const res = await codex.run({
    project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'some-model', skill: arm === 'with' ? 'tidy-notes' : null,
    allowTools: ['Bash(ls *)'], timeoutMin: 1, maxBudgetMicros: 300_000, plan, env, passEnv: [...LOG_PASS, ...passEnv], transcriptFile, ...rest,
  });
  return { f, plan, res, log: runs(f), transcript: readFileSync(transcriptFile, 'utf8') };
}

// ---------------------------------------------------------------------------------------------------------------
// authPlan
// ---------------------------------------------------------------------------------------------------------------

const plan = (keySource) => ({ auth: 'api-key', isolation: 'empty-home', passEnv: [KEY], realHome: false, keySource, problem: null });

test('authPlan api-key: CODEX_API_KEY is the source when set, else OPENAI_API_KEY; CODEX_API_KEY wins over both', () => {
  assert.deepEqual(codex.authPlan({ auth: 'api-key', env: { [KEY]: 'value-a', HOME: '/h' } }), plan(KEY));
  assert.deepEqual(codex.authPlan({ auth: 'api-key', env: { [OPENAI]: 'value-b', HOME: '/h' } }), plan(OPENAI));
  assert.deepEqual(codex.authPlan({ auth: 'api-key', env: { [KEY]: '', [OPENAI]: 'value-b' } }), plan(OPENAI));
  assert.deepEqual(codex.authPlan({ auth: 'api-key', env: { [KEY]: 'value-a', [OPENAI]: 'value-b' } }), plan(KEY));
});

test('authPlan api-key with no key, or empty ones, is a problem naming both variables and no value', () => {
  for (const env of [{ HOME: '/h' }, { [KEY]: '', [OPENAI]: '', ANTHROPIC_API_KEY: 'value-c' }]) {
    const p = codex.authPlan({ auth: 'api-key', env });
    assert.match(p.problem, /CODEX_API_KEY/);
    assert.match(p.problem, /OPENAI_API_KEY/);
    assert.doesNotMatch(p.problem, /value-/);
  }
});

test('authPlan refuses login and any auth other than api-key', () => {
  for (const auth of ['login', 'sso', undefined]) {
    assert.equal(codex.authPlan({ auth, env: { [KEY]: 'value-a' } }).problem, 'auth must be "api-key" (codex takes only an API key)');
  }
});

// ---------------------------------------------------------------------------------------------------------------
// What reaches a run: the fake logs variable names, never values
// ---------------------------------------------------------------------------------------------------------------

test('a run gets CODEX_API_KEY by name, an empty HOME and a CODEX_HOME made in it; no other key or variable', async () => {
  for (const extra of [{ [KEY]: 'value-a', [OPENAI]: 'value-b' }, { [OPENAI]: 'value-b' }, { [KEY]: '', [OPENAI]: 'value-b' }]) {
    const { f, res, log } = await runFake({ extra });
    try {
      assert.equal(res.exit, 0);
      assert.equal(log.length, 1, 'the fake ran once');
      const names = log[0].names;
      assert.ok(names.includes(KEY), JSON.stringify(extra));
      for (const n of [OPENAI, 'ANTHROPIC_API_KEY', 'OTHER_THING']) assert.ok(!names.includes(n), n);
      assert.equal(log[0].home, f.home);
      assert.equal(log[0].codexHome, join(f.home, '.codex'));
      assert.equal(log[0].codexHomeExisted, true);
      assert.equal(realpathSync(log[0].cwd), f.project);
      assert.doesNotMatch(JSON.stringify(logs(f)), /value-a|value-b|value-c|kept-out/);
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  }
});

test('the run\'s CODEX_API_KEY is CODEX_API_KEY\'s value when set and not empty, else OPENAI_API_KEY\'s', () => {
  const f = folders('without');
  try {
    const keyOf = (env) => codexEnv(codex.authPlan({ auth: 'api-key', env }), env, f.home, [])[KEY];
    assert.equal(keyOf({ [KEY]: 'value-a', [OPENAI]: 'value-b' }), 'value-a');
    assert.equal(keyOf({ [OPENAI]: 'value-b' }), 'value-b');
    assert.equal(keyOf({ [KEY]: '', [OPENAI]: 'value-b' }), 'value-b');
    assert.ok(!Object.hasOwn(codexEnv(codex.authPlan({ auth: 'api-key', env: { [OPENAI]: 'value-b' } }), { [OPENAI]: 'value-b' }, f.home, []), OPENAI));
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a passEnv naming HOME, CODEX_HOME, another OPENAI_ or CODEX_ variable, or another vendor\'s login is refused', async () => {
  const f = folders();
  try {
    const env = envFor(f, { [KEY]: 'value-a', [OPENAI]: 'value-b', CLAUDE_CODE_OAUTH_TOKEN: 'value-d' });
    const p = codex.authPlan({ auth: 'api-key', env });
    const base = { project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'm', timeoutMin: 1, plan: p, env, transcriptFile: join(f.root, 't.jsonl') };
    for (const name of ['HOME', 'CODEX_HOME', OPENAI, 'OPENAI_BASE_URL', 'CODEX_X', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR']) {
      await assert.rejects(codex.run({ ...base, passEnv: [...LOG_PASS, name] }), (e) => e.message.startsWith('refused:') && e.message.includes(name), name);
      assert.ok(codex.checkAuth(p, { env, passEnv: [...LOG_PASS, name] }).includes(name), name);
    }
    assert.equal(logs(f).length, 0, 'the fake never started');
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a run with a plan problem, no model, a bad time limit or a fractional budget is refused before codex starts', async () => {
  const f = folders();
  try {
    const env = envFor(f, { [KEY]: 'value-a' });
    const p = codex.authPlan({ auth: 'api-key', env });
    const base = { project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'm', timeoutMin: 1, plan: p, env, passEnv: LOG_PASS, transcriptFile: join(f.root, 't.jsonl') };
    await assert.rejects(codex.run({ ...base, plan: codex.authPlan({ auth: 'api-key', env: {} }) }), /CODEX_API_KEY/);
    await assert.rejects(codex.run({ ...base, plan: codex.authPlan({ auth: 'login', env }) }), /api-key/);
    await assert.rejects(codex.run({ ...base, model: '' }), /model/);
    for (const timeoutMin of [0, 121, '1']) await assert.rejects(codex.run({ ...base, timeoutMin }), /timeoutMin/);
    for (const maxBudgetMicros of [1.5, -1]) await assert.rejects(codex.run({ ...base, maxBudgetMicros }), /maxBudgetMicros/);
    assert.equal(logs(f).length, 0);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------------------------------------------

const FLAGS = ['exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'workspace-write', '-c', 'approval_policy="never"',
  '-c', 'web_search="disabled"', '-c', 'shell_environment_policy.inherit="core"'];

test('the arguments are the fixed flags, then -m, -C <project>, -- and the prompt last, the same in both arms', async () => {
  const w = await runFake({ arm: 'with' });
  const wo = await runFake({ arm: 'without', prompt: '-starts with a dash' });
  try {
    assert.deepEqual(w.log[0].argv, [...FLAGS, '-m', 'some-model', '-C', w.f.project, '--', 'Tidy the notes.']);
    assert.deepEqual(wo.log[0].argv, [...FLAGS, '-m', 'some-model', '-C', wo.f.project, '--', '-starts with a dash']);
    assert.equal(w.log[0].skill, 'tidy-notes');
    assert.equal(wo.log[0].skill, null);
    assert.equal(readFileSync(join(w.f.project, 'made.txt'), 'utf8'), 'arm with\n');
    assert.equal(readFileSync(join(wo.f.project, 'made.txt'), 'utf8'), 'arm without\n');
  } finally { for (const x of [w, wo]) rmSync(x.f.root, { recursive: true, force: true }); }
});

test('codexCommand: a .mjs or .js path runs with node, another path as it is, and none is codex on PATH', () => {
  const was = process.env.SKILL_BENCH_CODEX;
  try {
    process.env.SKILL_BENCH_CODEX = '/x/fake.js';
    assert.deepEqual(codexCommand(['--version']), { file: process.execPath, args: ['/x/fake.js', '--version'] });
    process.env.SKILL_BENCH_CODEX = '/x/bin/codex';
    assert.deepEqual(codexCommand(['--version']), { file: '/x/bin/codex', args: ['--version'] });
    delete process.env.SKILL_BENCH_CODEX;
    assert.deepEqual(codexCommand(['--version']), { file: 'codex', args: ['--version'] });
  } finally { process.env.SKILL_BENCH_CODEX = was; }
});

// ---------------------------------------------------------------------------------------------------------------
// Process
// ---------------------------------------------------------------------------------------------------------------

test('a run that ignores SIGTERM is stopped at its timeout, with the grandchild that holds its output', { timeout: 15000 }, async () => {
  const started = Date.now();
  const { f, res, log } = await runFake({ mode: 'hang', timeoutMin: 0.005 });
  const took = Date.now() - started;
  try {
    assert.equal(log.length, 1);
    assert.equal(res.timedOut, true);
    assert.equal(res.signal, 'SIGKILL');
    assert.ok(took < 5000, `the run took ${took} ms`);
    assert.ok(readdirSync(f.log).some((n) => n.startsWith('term-')), 'SIGTERM came first');
    await grandchildGone(f);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

/**
 * True while a process with this pid runs. A zombie (state Z in /proc, where there is one) has exited: it waits only
 * to be reaped, which a container's first process may never do.
 */
function alive(pid) {
  try { if (/^Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').pop())) return false; } catch { /* no /proc, or gone */ }
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
/** The hang fake's grandchild, which ignores SIGTERM and holds standard output, is gone: the group kill reached it. */
async function grandchildGone(f) {
  const name = readdirSync(f.log).find((n) => n.startsWith('grandchild-'));
  assert.ok(name, 'the fake logged its grandchild');
  const pid = Number(name.slice('grandchild-'.length));
  const end = Date.now() + 1000;
  while (alive(pid) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  assert.equal(alive(pid), false, `the grandchild ${pid} is still running`);
}

test('an abort kills the whole process group, the grandchild that ignores SIGTERM included', { timeout: 15000 }, async () => {
  const f = folders();
  try {
    const env = envFor(f, { [KEY]: 'value-a', FAKE_ENGINE_MODE: 'hang' });
    const ac = new AbortController();
    const p = codex.run({
      project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'm', skill: 'tidy-notes', timeoutMin: 1,
      plan: codex.authPlan({ auth: 'api-key', env }), env, passEnv: LOG_PASS, transcriptFile: join(f.root, 'out', 'run.jsonl'), signal: ac.signal,
    });
    const end = Date.now() + 5000;
    while (!(existsSync(f.log) && readdirSync(f.log).some((n) => n.startsWith('grandchild-'))) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    ac.abort();
    const res = await p;
    assert.equal(res.aborted, true);
    assert.equal(runs(f).length, 1);
    await grandchildGone(f);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('an AbortSignal stops a run, which says it was aborted; the transcript is written while it goes', { timeout: 15000 }, async () => {
  for (const how of ['abort', 'go']) {
    const f = folders();
    try {
      const env = envFor(f, { [KEY]: 'value-a', FAKE_ENGINE_MODE: 'wait' });
      const transcriptFile = join(f.root, 'out', 'run.jsonl');
      const ac = new AbortController();
      let settled = false;
      const p = codex.run({
        project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'm', skill: 'tidy-notes', timeoutMin: 1,
        plan: codex.authPlan({ auth: 'api-key', env }), env, passEnv: LOG_PASS, transcriptFile, signal: ac.signal,
      }).then((r) => { settled = true; return r; });
      const end = Date.now() + 5000;
      const has = () => existsSync(transcriptFile) && readFileSync(transcriptFile, 'utf8').includes('thread.started');
      while (!has() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
      assert.ok(has(), 'the first line never reached the transcript while the run was going');
      assert.equal(settled, false);
      assert.equal(runs(f).length, 1);
      if (how === 'abort') ac.abort(); else writeFileSync(join(f.project, 'go'), '');
      const res = await p;
      assert.equal(res.aborted, how === 'abort');
      assert.equal(codex.read(readFileSync(transcriptFile, 'utf8'), { skill: 'tidy-notes', price: null }).finished, how === 'go');
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  }
});

test('a failed run exits 1, reads as not finished, and gives back none of its standard error', async () => {
  const { f, res, log, transcript } = await runFake({ mode: 'fail' });
  try {
    assert.equal(log.length, 1);
    assert.equal(res.exit, 1);
    assert.equal(res.stderrTail, '');
    const r = codex.read(transcript, { skill: 'tidy-notes', price: null });
    assert.deepEqual([r.finished, r.resultSubtype], [false, 'failed']);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------------------------------------------
// checkAuth, version and the other members
// ---------------------------------------------------------------------------------------------------------------

test('checkAuth runs codex --version under an empty HOME and CODEX_HOME: null when it starts, else the exit code', () => {
  const f = folders();
  try {
    const env = envFor(f, { [OPENAI]: 'value-b' });
    const p = codex.authPlan({ auth: 'api-key', env });
    assert.equal(codex.checkAuth(p, { env, passEnv: LOG_PASS }), null);
    const [v] = logs(f).filter((l) => l.kind === 'version');
    assert.ok(v, 'the fake ran --version');
    assert.notEqual(v.home, f.user);
    assert.equal(v.codexHome, join(v.home, '.codex'));
    assert.equal(v.codexHomeExisted, true);
    assert.ok(v.names.includes(KEY) && !v.names.includes(OPENAI));
    assert.ok(!existsSync(dirname(v.home)), 'the scratch folder is removed');
    assert.match(codex.checkAuth(codex.authPlan({ auth: 'api-key', env: {} }), { env: {} }), /CODEX_API_KEY/);
    process.env.SKILL_BENCH_CODEX = join(TMP, 'no-such-codex.mjs');
    const why = codex.checkAuth(p, { env, passEnv: LOG_PASS });
    assert.match(why, /exit 1/);
    assert.doesNotMatch(why, /value-|Cannot find module/);
  } finally {
    process.env.SKILL_BENCH_CODEX = FAKE;
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('version gives the first line of codex --version, or unknown', () => {
  assert.equal(codex.version({ env: { PATH: process.env.PATH } }), 'codex-cli 9.9.9');
  process.env.SKILL_BENCH_CODEX = join(TMP, 'no-such-codex.mjs');
  try {
    assert.equal(codex.version({ env: { PATH: process.env.PATH } }), 'unknown');
  } finally { process.env.SKILL_BENCH_CODEX = FAKE; }
});

test('codex declares its members: api-key only, .agents and .codex, a check needed, not stopped on cost', () => {
  assert.equal(codex.id, 'codex');
  assert.deepEqual(codex.auths, ['api-key']);
  assert.deepEqual(codex.projectDirs, ['.agents', '.codex']);
  assert.equal(codex.needsCheck, true);
  assert.equal(codex.stopsOnCost, false);
  assert.equal(codex.durationMs('{"type":"turn.completed"}\n'), null);
});

test('skillPath and installSkill put the skill under .agents/skills/<name>; a bad name or folder is refused', () => {
  assert.equal(codex.skillPath('tidy-notes'), '.agents/skills/tidy-notes');
  const f = folders('without');
  try {
    codex.installSkill(f.project, SKILL, 'tidy-notes');
    assert.equal(readFileSync(join(f.project, '.agents', 'skills', 'tidy-notes', 'SKILL.md'), 'utf8'), readFileSync(join(SKILL, 'SKILL.md'), 'utf8'));
    assert.throws(() => codex.installSkill(f.project, SKILL, '../up'), /name/);
    assert.throws(() => codex.installSkill(f.project, f.home, 'empty'), /SKILL\.md/);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('no test leaves a folder behind in the temp folder', () => {
  assert.deepEqual(readdirSync(TMP), []);
});
