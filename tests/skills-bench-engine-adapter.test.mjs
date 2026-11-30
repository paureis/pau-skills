// The Skills Bench engine's claude adapter (apps/skills-bench/engine/adapters/claude.mjs): the auth plan, the login
// check, one run against the fake claude, its timeout, and reading a transcript. Nothing here calls a model or reads
// the real HOME: every run gets an injected env whose HOME is a temp folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { claude } from '../apps/skills-bench/engine/adapters/claude.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, 'fixtures', 'skills-bench', 'engine');
const FAKE = join(FIX, 'fake-claude.mjs');
const SKILL = join(FIX, 'adapter', 'skill');
const KEY = 'ANTHROPIC_API_KEY';
const TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN';
const LOG_PASS = ['FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE'];
const saved = { TMPDIR: process.env.TMPDIR, SKILL_EVAL_CLAUDE: process.env.SKILL_EVAL_CLAUDE };
let TMP;

before(() => {
  // A private temp folder, so the last test can see that nothing was left behind.
  TMP = realpathSync(mkdtempSync(join(tmpdir(), 'q-')));
  process.env.TMPDIR = TMP;
  process.env.SKILL_EVAL_CLAUDE = FAKE;
});
after(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(TMP, { recursive: true, force: true });
});

/** A run folder by hand: the project (with the skill for the with arm), its empty HOME, a user HOME and a log. */
function folders(arm = 'with') {
  const root = realpathSync(mkdtempSync(join(TMP, 'p-')));
  const f = { root, project: join(root, 'notes'), home: join(root, 'home'), user: join(root, 'user'), log: join(root, 'log') };
  for (const d of [f.project, f.home, f.user]) mkdirSync(d);
  if (arm === 'with') claude.installSkill(f.project, SKILL, 'tidy-notes');
  return f;
}

const envFor = (f, extra = {}) => ({ PATH: process.env.PATH, TMPDIR: TMP, HOME: f.user, FAKE_ENGINE_LOG: f.log, OTHER_THING: 'kept-out', ...extra });
const logs = (f) => (existsSync(f.log) ? readdirSync(f.log).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(readFileSync(join(f.log, n), 'utf8'))) : []);

async function runFake({ auth = 'api-key', extra = { [KEY]: 'value-a', [TOKEN]: 'value-b' }, arm = 'with', mode, passEnv = [], ...rest } = {}) {
  const f = folders(arm);
  const env = envFor(f, { ...extra, ...(mode ? { FAKE_ENGINE_MODE: mode } : {}) });
  const plan = claude.authPlan({ auth, env });
  const transcriptFile = join(f.root, 'out', 'run.jsonl');
  const res = await claude.run({
    project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'some-model', skill: arm === 'with' ? 'tidy-notes' : null,
    allowTools: [], timeoutMin: 1, maxBudgetMicros: 0, plan, env, passEnv: [...LOG_PASS, ...passEnv], transcriptFile, ...rest,
  });
  return { f, plan, res, log: logs(f), transcript: readFileSync(transcriptFile, 'utf8') };
}

// ---------------------------------------------------------------------------------------------------------------
// authPlan
// ---------------------------------------------------------------------------------------------------------------

test('authPlan api-key with a key: an empty HOME and the key passed on', () => {
  assert.deepEqual(claude.authPlan({ auth: 'api-key', env: { [KEY]: 'value-a', [TOKEN]: 'value-b', HOME: '/h' } }),
    { auth: 'api-key', isolation: 'empty-home', passEnv: [KEY], realHome: false, problem: null });
});

test('authPlan api-key with the key missing or empty is a problem that names the variable, never a value', () => {
  for (const env of [{ HOME: '/h' }, { [KEY]: '', [TOKEN]: 'value-b', HOME: '/h' }]) {
    const p = claude.authPlan({ auth: 'api-key', env });
    assert.match(p.problem, /ANTHROPIC_API_KEY/);
    assert.doesNotMatch(p.problem, /value-b/);
  }
});

test('authPlan login with an OAuth token: an empty HOME and only the token passed on', () => {
  assert.deepEqual(claude.authPlan({ auth: 'login', env: { [KEY]: 'value-a', [TOKEN]: 'value-b', HOME: '/h' } }),
    { auth: 'login', isolation: 'empty-home', passEnv: [TOKEN], realHome: false, problem: null });
});

test('authPlan login without a token: the real HOME, and no auth variable passed on', () => {
  for (const env of [{ [KEY]: 'value-a', HOME: '/h' }, { [TOKEN]: '', HOME: '/h' }]) {
    assert.deepEqual(claude.authPlan({ auth: 'login', env }),
      { auth: 'login', isolation: 'real-home', passEnv: [], realHome: true, problem: null });
  }
});

test('authPlan refuses an auth it does not know', () => {
  assert.match(claude.authPlan({ auth: 'session', env: {} }).problem, /"login" or "api-key"/);
});

// ---------------------------------------------------------------------------------------------------------------
// What reaches a run: the fake logs variable names, never values
// ---------------------------------------------------------------------------------------------------------------

test('api-key run: the key reaches the run, the OAuth token and other variables never do, HOME is the empty one', async () => {
  const { f, res, log } = await runFake({ auth: 'api-key' });
  try {
    assert.equal(res.exit, 0);
    assert.equal(log.length, 1);
    assert.ok(log[0].names.includes(KEY));
    assert.ok(!log[0].names.includes(TOKEN));
    assert.ok(!log[0].names.includes('OTHER_THING'));
    assert.equal(log[0].home, f.home);
    assert.equal(realpathSync(log[0].cwd), f.project);
    assert.doesNotMatch(JSON.stringify(log), /value-a|value-b|kept-out/);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('login run with a token: the token reaches the run, the API key never does, HOME is the empty one', async () => {
  const { f, log } = await runFake({ auth: 'login' });
  try {
    assert.ok(log[0].names.includes(TOKEN));
    assert.ok(!log[0].names.includes(KEY));
    assert.equal(log[0].home, f.home);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('login run without a token: the HOME from env, and neither auth variable reaches the run', async () => {
  const { f, log } = await runFake({ auth: 'login', extra: { [KEY]: 'value-a' } });
  try {
    assert.ok(!log[0].names.includes(KEY));
    assert.ok(!log[0].names.includes(TOKEN));
    assert.equal(log[0].home, f.user);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a run whose plan has a problem, a missing model or a fractional budget is refused before claude starts', async () => {
  const f = folders();
  try {
    const env = envFor(f);
    const base = { project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'm', timeoutMin: 1, env, passEnv: LOG_PASS, transcriptFile: join(f.root, 't.jsonl') };
    await assert.rejects(claude.run({ ...base, plan: claude.authPlan({ auth: 'api-key', env }) }), /ANTHROPIC_API_KEY/);
    const plan = claude.authPlan({ auth: 'login', env });
    await assert.rejects(claude.run({ ...base, plan, model: '' }), /model/);
    await assert.rejects(claude.run({ ...base, plan, maxBudgetMicros: 1.5 }), /maxBudgetMicros/);
    assert.equal(logs(f).length, 0);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a passEnv that names the other mode\'s variable is refused, by run and by checkAuth', async () => {
  const f = folders();
  try {
    const env = envFor(f, { [KEY]: 'value-a', [TOKEN]: 'value-b' });
    const base = { project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'm', timeoutMin: 1, env, transcriptFile: join(f.root, 't.jsonl') };
    for (const [auth, other] of [['login', KEY], ['api-key', TOKEN]]) {
      const plan = claude.authPlan({ auth, env });
      await assert.rejects(claude.run({ ...base, plan, passEnv: [...LOG_PASS, other] }), new RegExp(other));
      assert.match(claude.checkAuth(plan, { env, passEnv: [...LOG_PASS, other] }), new RegExp(other));
    }
    const real = claude.authPlan({ auth: 'login', env: envFor(f) });
    await assert.rejects(claude.run({ ...base, plan: real, passEnv: [KEY] }), /ANTHROPIC_API_KEY/);
    assert.equal(logs(f).length, 0);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------------------------------------------
// checkAuth and version
// ---------------------------------------------------------------------------------------------------------------

test('checkAuth when logged out gives a reason; with a login present it gives null', () => {
  const f = folders();
  try {
    const out = claude.authPlan({ auth: 'login', env: envFor(f) });
    const why = claude.checkAuth(out, { env: envFor(f), passEnv: LOG_PASS });
    assert.match(why, /no login/);
    assert.match(why, /HOME/);
    // It looked in the HOME from env, the real-home case.
    assert.ok(logs(f).some((l) => l.kind === 'auth' && l.home === f.user));

    mkdirSync(join(f.user, '.claude'));
    writeFileSync(join(f.user, '.claude', '.credentials.json'), '{}');
    assert.equal(claude.checkAuth(out, { env: envFor(f), passEnv: LOG_PASS }), null);

    const keyEnv = envFor(f, { [KEY]: 'value-a' });
    assert.equal(claude.checkAuth(claude.authPlan({ auth: 'api-key', env: keyEnv }), { env: keyEnv, passEnv: LOG_PASS }), null);
    // api-key looks under an empty HOME, not the user's.
    assert.ok(logs(f).some((l) => l.kind === 'auth' && l.home !== f.user && l.names.includes(KEY)));
    assert.match(claude.checkAuth(claude.authPlan({ auth: 'api-key', env: envFor(f) }), { env: envFor(f) }), /ANTHROPIC_API_KEY/);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('version gives the first line of --version, or unknown', () => {
  assert.equal(claude.version({ env: { PATH: process.env.PATH } }), '9.9.9 (Fake Claude)');
  process.env.SKILL_EVAL_CLAUDE = join(TMP, 'no-such-claude.mjs');
  try {
    assert.equal(claude.version({ env: { PATH: process.env.PATH } }), 'unknown');
  } finally { process.env.SKILL_EVAL_CLAUDE = FAKE; }
});

test('skillPath and installSkill put the skill under .claude/skills/<name>; a name with a path in it is refused', () => {
  assert.equal(claude.id, 'claude');
  assert.equal(claude.skillPath('tidy-notes'), '.claude/skills/tidy-notes');
  const f = folders('without');
  try {
    claude.installSkill(f.project, SKILL, 'tidy-notes');
    assert.equal(readFileSync(join(f.project, '.claude', 'skills', 'tidy-notes', 'SKILL.md'), 'utf8'), readFileSync(join(SKILL, 'SKILL.md'), 'utf8'));
    assert.throws(() => claude.installSkill(f.project, SKILL, '../up'), /name/);
    assert.throws(() => claude.installSkill(f.project, f.home, 'empty'), /SKILL\.md/);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------------------------------------------
// run
// ---------------------------------------------------------------------------------------------------------------

test('the with arm allows its skill; the without arm gets no skill; both keep the isolation flags', async () => {
  const w = await runFake({ arm: 'with', maxBudgetMicros: 250_000 });
  const wo = await runFake({ arm: 'without' });
  try {
    const a = w.log[0].argv;
    assert.deepEqual(a.slice(a.indexOf('--allowedTools')), ['--allowedTools', 'Skill(tidy-notes)']);
    assert.equal(a[a.indexOf('--max-budget-usd') + 1], '0.25');
    assert.equal(a[a.indexOf('--model') + 1], 'some-model');
    for (const flag of ['--setting-sources', '--strict-mcp-config', '--no-session-persistence']) assert.ok(a.includes(flag), flag);
    const b = wo.log[0].argv;
    assert.ok(!b.some((x) => x.startsWith('Skill(')));
    assert.ok(!b.includes('--max-budget-usd'));
    for (const x of [a, b]) assert.ok(!x.includes('--bare'));
    assert.equal(readFileSync(join(w.f.project, 'made.txt'), 'utf8'), 'arm with\n');
    assert.equal(readFileSync(join(wo.f.project, 'made.txt'), 'utf8'), 'arm without\n');
    assert.deepEqual({ exit: w.res.exit, signal: w.res.signal, timedOut: w.res.timedOut }, { exit: 0, signal: null, timedOut: false });
    assert.equal(typeof w.res.seconds, 'number');
    const r = claude.read(w.transcript, { skill: 'tidy-notes' });
    assert.equal(r.finished, true);
    assert.equal(r.skillStarted, true);
    assert.equal(r.costMicros, 12_346);
    assert.equal(claude.read(wo.transcript, { skill: 'tidy-notes' }).skillStarted, false);
  } finally { for (const x of [w, wo]) rmSync(x.f.root, { recursive: true, force: true }); }
});

test('a failed run gives its exit and the tail of its standard error, and reads as not finished', async () => {
  const { f, res, transcript } = await runFake({ mode: 'fail' });
  try {
    assert.equal(res.exit, 1);
    assert.equal(res.timedOut, false);
    assert.match(res.stderrTail, /fake failure/);
    assert.equal(claude.read(transcript, { skill: 'tidy-notes' }).finished, false);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a run that ignores SIGTERM is stopped at its timeout, with the grandchild that holds its output', { timeout: 15000 }, async () => {
  const started = Date.now();
  const { f, res } = await runFake({ mode: 'hang', timeoutMin: 0.005 });
  const took = Date.now() - started;
  try {
    assert.equal(res.timedOut, true);
    assert.equal(res.signal, 'SIGKILL');
    // The fake and its grandchild sleep 6 s and hold standard output open: ending well before that means both died.
    assert.ok(took < 5000, `the run took ${took} ms`);
    // SIGTERM came first.
    assert.ok(readdirSync(f.log).some((n) => n.startsWith('term-')));
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('the transcript is written as it arrives, not when the run ends', { timeout: 15000 }, async () => {
  const f = folders();
  try {
    const env = envFor(f, { [KEY]: 'value-a', FAKE_ENGINE_MODE: 'wait' });
    const transcriptFile = join(f.root, 'out', 'run.jsonl');
    let settled = false;
    const p = claude.run({
      project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'm', skill: 'tidy-notes', timeoutMin: 1,
      plan: claude.authPlan({ auth: 'api-key', env }), env, passEnv: LOG_PASS, transcriptFile,
    }).then((r) => { settled = true; return r; });
    const until = Date.now() + 5000;
    const has = () => existsSync(transcriptFile) && readFileSync(transcriptFile, 'utf8').includes('"init"');
    while (!has() && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    assert.ok(has(), 'the first line never reached the transcript while the run was going');
    assert.equal(settled, false);
    writeFileSync(join(f.project, 'go'), '');
    const res = await p;
    assert.equal(res.exit, 0);
    assert.equal(claude.read(readFileSync(transcriptFile, 'utf8'), { skill: 'tidy-notes' }).finished, true);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a refused command and a run with no cost read as such', async () => {
  const r1 = await runFake({ mode: 'refuse' });
  const r2 = await runFake({ mode: 'nocost' });
  try {
    const a = claude.read(r1.transcript, { skill: 'tidy-notes' });
    assert.equal(a.denials, 1);
    assert.equal(a.failedToolCalls, 1);
    const b = claude.read(r2.transcript, { skill: 'tidy-notes' });
    assert.equal(b.finished, true);
    assert.equal(b.costMicros, null);
  } finally { for (const x of [r1, r2]) rmSync(x.f.root, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------------------------------------------
// read
// ---------------------------------------------------------------------------------------------------------------

const line = (e) => JSON.stringify(e);
const init = line({ type: 'system', subtype: 'init', model: 'claude-model-x', skills: ['tidy-notes'] });
const call = (id, name, input, parent = null) => line({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] }, parent_tool_use_id: parent });
const reply = (id, isError = false, content = 'ok') => line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content }] } });
const result = (extra = {}) => line({ type: 'result', subtype: 'success', num_turns: 4, total_cost_usd: 0.1234565, permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'ls /' } }], ...extra });

test('read gives the facts of a transcript, the cost in micro-dollars rounded half up', () => {
  const text = [init, call('a', 'Skill', { skill: 'tidy-notes' }), reply('a'), call('b', 'Bash', { command: 'false' }), reply('b', true, ''), 'not json', result()].join('\n');
  const r = claude.read(text, { skill: 'tidy-notes' });
  assert.deepEqual({ ...r, steps: r.steps.length }, {
    finished: true, modelReported: 'claude-model-x', costMicros: 123_457, turns: 4, toolCalls: 2, failedToolCalls: 1,
    denials: 1, skillStarted: true, resultSubtype: 'success', steps: 2,
  });
  assert.equal(claude.read([init, result({ total_cost_usd: 0.0000025 })].join('\n'), {}).costMicros, 3);
  assert.equal(claude.read([init, result({ subtype: 'error_max_turns' })].join('\n'), {}).resultSubtype, 'error_max_turns');
});

test('read counts a start for a bare and a plugin name, from the main agent only', () => {
  const started = (input, parent = null, skill = 'tidy-notes') => claude.read([init, call('a', 'Skill', input, parent), reply('a'), result()].join('\n'), { skill }).skillStarted;
  assert.equal(started({ skill: 'tidy-notes' }), true);
  assert.equal(started({ skill: 'kit:tidy-notes', args: 'now' }), true);
  assert.equal(started({ skill: 'tidy-notes' }, 'parent-call'), false);
  assert.equal(started({ skill: 'verify' }), false);
  assert.equal(started({ skill: 'tidy-notes-plus' }), false);
  assert.equal(started({ skill: 'tidy-notes' }, null, null), false);
});

test('read with no result line: not finished, no cost, no subtype', () => {
  const r = claude.read([init, call('a', 'Skill', { skill: 'tidy-notes' })].join('\n'), { skill: 'tidy-notes' });
  assert.deepEqual([r.finished, r.costMicros, r.resultSubtype, r.turns], [false, null, null, null]);
  assert.equal(claude.read('', {}).finished, false);
});

test('no test leaves a folder behind in the temp folder', () => {
  assert.deepEqual(readdirSync(TMP), []);
});
