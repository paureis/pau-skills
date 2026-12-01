// The Skills Bench engine's adapter registry (apps/skills-bench/engine/adapters/index.mjs), the members every adapter
// adds to the interface (ADAPTERS.md), the settings that pick an adapter and price tokens (args.mjs), the start
// folder names no task may hold (tasks.mjs), and the over-the-cap line, which names the adapter. The check record
// gate is in tests/skills-bench-engine-gate.test.mjs. Nothing here starts an agent: the fake claude is set anyway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from './helpers.mjs';
import { ADAPTERS, adapterOf, defaultAuth } from '../apps/skills-bench/engine/adapters/index.mjs';
import { claude } from '../apps/skills-bench/engine/adapters/claude.mjs';
import { loadSettings } from '../apps/skills-bench/engine/args.mjs';
import { loadTasks } from '../apps/skills-bench/engine/tasks.mjs';
import { overCap, makeContext } from '../apps/skills-bench/engine/experiment.mjs';
import { readFacts } from '../apps/skills-bench/engine/records.mjs';

const TMP = tempDir('q-');
process.env.TMPDIR = TMP;
process.env.SKILL_EVAL_CLAUDE = repo('tests', 'fixtures', 'skills-bench', 'engine', 'fake-claude.mjs');

const SETTINGS = repo('tests', 'fixtures', 'skills-bench', 'engine', 'experiment', 'engine.json');
let made = 0;
/** A settings file: the fixture's engine.json with `patch` over it; a key set to undefined is left out. */
function settingsFile(patch = {}) {
  const file = join(TMP, `engine-${++made}.json`);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(SETTINGS, 'utf8')), ...patch }));
  return file;
}
/** The problems loadSettings lists for these settings. */
function problems(patch) {
  try { loadSettings(settingsFile(patch)); } catch (e) { return e.message.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2)); }
  assert.fail('the settings were taken');
}
const PRICE = { input: '1.25', cachedInput: '0.125', output: '10' };
const RESULT = (extra) => JSON.stringify({ type: 'result', subtype: 'success', num_turns: 1, ...extra });

test('the registry holds claude and codex, and adapterOf returns claude\'s object', () => {
  assert.deepEqual([...ADAPTERS.keys()], ['claude', 'codex']);
  assert.ok(ADAPTERS instanceof Map);
  assert.equal(adapterOf('claude'), claude);
});

test('adapterOf refuses an unknown id, constructor and __proto__ with the list of ids', () => {
  for (const id of ['constructor', '__proto__', 'toString', '', undefined, 'Claude']) {
    assert.throws(() => adapterOf(id), (e) => e.message === 'adapter must be "claude" or "codex"', String(id));
  }
});

test('defaultAuth is the settings auth when the adapter takes it, else the adapter\'s first auth', () => {
  assert.equal(defaultAuth(claude, { auth: 'api-key' }), 'api-key');
  assert.equal(defaultAuth(claude, { auth: 'login' }), 'login');
  assert.equal(defaultAuth(claude, { auth: 'sso' }), 'login');
  assert.equal(defaultAuth(claude, {}), 'login');
  const stub = { auths: ['key-file', 'login'] };
  assert.equal(defaultAuth(stub, { auth: 'api-key' }), 'key-file');
  assert.equal(defaultAuth(stub, { auth: 'login' }), 'login');
});

test('claude has the members every adapter adds: auths, projectDirs, needsCheck, stopsOnCost', () => {
  assert.deepEqual(claude.auths, ['login', 'api-key']);
  assert.deepEqual(claude.projectDirs, ['.claude']);
  assert.equal(claude.needsCheck, false);
  assert.equal(claude.stopsOnCost, true);
});

test('claude durationMs and finalText read the last result line, and are null without a usable value', () => {
  const two = `${RESULT({ duration_ms: 500, result: 'first' })}\n${RESULT({ duration_ms: 1700, result: 'Done.' })}\n`;
  assert.equal(claude.durationMs(two), 1700);
  assert.equal(claude.finalText(two), 'Done.');
  assert.equal(claude.durationMs(RESULT({ duration_ms: '1700' })), null);
  assert.equal(claude.finalText(RESULT({ result: 3 })), null);
  assert.equal(claude.durationMs(''), null);
  assert.equal(claude.finalText('{"type":"system"}\n'), null);
});

test('claude read ignores a token price: its cost is the reported dollars', () => {
  const text = `${RESULT({ total_cost_usd: 0.0123455 })}\n`;
  const price = { input: 1250000, cachedInput: 125000, output: 10000000 };
  assert.deepEqual(claude.read(text, { skill: 's', price }), claude.read(text, { skill: 's' }));
  assert.equal(claude.read(text, { skill: 's', price }).costMicros, 12346);
});

test('settings: an adapter that is not registered is refused with the ids, and auth is checked against every adapter', () => {
  assert.deepEqual(problems({ adapter: 'other' }), ['adapter must be "claude" or "codex"']);
  assert.deepEqual(problems({ adapter: 'constructor' }), ['adapter must be "claude" or "codex"']);
  assert.deepEqual(problems({ adapter: 'other', auth: 'sso' }), ['adapter must be "claude" or "codex"', 'auth must be "login" or "api-key"']);
});

test('settings: an auth the adapter does not take is refused', () => {
  assert.deepEqual(problems({ auth: 'sso' }), ['auth must be "login" or "api-key"']);
  assert.deepEqual(problems({ auth: 'constructor' }), ['auth must be "login" or "api-key"']);
});

test('settings: adapterChecks defaults to the tracked file, and takes a relative or an absolute path', () => {
  assert.equal(loadSettings(settingsFile()).adapterChecks, repo('apps', 'skills-bench', 'engine', 'adapter-checks.json'));
  assert.equal(loadSettings(settingsFile({ adapterChecks: 'some/checks.json' })).adapterChecks, repo('some', 'checks.json'));
  const abs = join(TMP, 'checks.json');
  assert.equal(loadSettings(settingsFile({ adapterChecks: abs })).adapterChecks, abs);
  assert.deepEqual(problems({ adapterChecks: '' }), ['adapterChecks must be a path to the check records file']);
  assert.deepEqual(problems({ adapterChecks: 3 }), ['adapterChecks must be a path to the check records file']);
});

test('settings: usdPerMillionTokens gives a Map from model to micro-dollars per million tokens', () => {
  const s = loadSettings(settingsFile({ usdPerMillionTokens: { 'gpt-5.1': PRICE, 'vendor/model:1@x[2]': { input: '0.000001', cachedInput: '2', output: '3.5' } } }));
  assert.ok(s.tokenPrices instanceof Map);
  assert.deepEqual([...s.tokenPrices.entries()], [
    ['gpt-5.1', { input: 1250000, cachedInput: 125000, output: 10000000 }],
    ['vendor/model:1@x[2]', { input: 1, cachedInput: 2000000, output: 3500000 }],
  ]);
  assert.deepEqual([...loadSettings(settingsFile()).tokenPrices], []);
  assert.deepEqual([...loadSettings(settingsFile({ usdPerMillionTokens: {} })).tokenPrices], []);
});

test('settings: a bad price, a bad model id, a missing price and an unknown price are each listed', () => {
  const got = problems({
    usdPerMillionTokens: {
      a: { ...PRICE, input: '0' }, 'bad id': PRICE, b: { input: '1', output: '2' }, c: { ...PRICE, extra: '1' }, d: '1', e: { ...PRICE, output: 2 },
      [`m${'x'.repeat(200)}`]: PRICE,
    },
  });
  assert.deepEqual(got, [
    'usdPerMillionTokens.a.input must be US dollars above 0 with at most 6 decimals, as a string such as "1.25": "0"',
    'usdPerMillionTokens: "bad id" is not a model id',
    'usdPerMillionTokens.b.cachedInput is missing: give US dollars above 0 with at most 6 decimals, as a string such as "1.25"',
    'usdPerMillionTokens.c.extra is not a price (input, cachedInput, output)',
    'usdPerMillionTokens.d must be an object of input, cachedInput and output',
    'usdPerMillionTokens.e.output must be US dollars above 0 with at most 6 decimals, as a string such as "1.25": 2',
    `usdPerMillionTokens: "m${'x'.repeat(200)}" is not a model id`,
  ]);
  assert.deepEqual(problems({ usdPerMillionTokens: [] }), ['usdPerMillionTokens must be an object from model id to prices']);
  assert.deepEqual(problems({ usdPerMillionTokens: { a: { ...PRICE, input: '1.0000001' } } }),
    ['usdPerMillionTokens.a.input must be US dollars above 0 with at most 6 decimals, as a string such as "1.25": "1.0000001"']);
});

test('settings: a model id such as constructor is a plain key of the price Map', () => {
  const s = loadSettings(settingsFile({ usdPerMillionTokens: JSON.parse(`{"constructor": ${JSON.stringify(PRICE)}}`) }));
  assert.deepEqual([...s.tokenPrices.keys()], ['constructor']);
  assert.equal(s.tokenPrices.get('constructor').output, 10000000);
  assert.equal(s.tokenPrices.get('toString'), undefined);
});

test('apps/skills-bench/engine.json writes out adapterChecks and an empty usdPerMillionTokens', () => {
  const raw = JSON.parse(readFileSync(repo('apps', 'skills-bench', 'engine.json'), 'utf8'));
  assert.equal(raw.adapterChecks, 'apps/skills-bench/engine/adapter-checks.json');
  assert.deepEqual(raw.usdPerMillionTokens, {});
  // The tracked records file holds the live checks: the format is right and only the record fields appear.
  const checks = JSON.parse(readFileSync(repo('apps', 'skills-bench', 'engine', 'adapter-checks.json'), 'utf8'));
  assert.equal(checks.format, 'skills-bench-adapter-checks/1');
  assert.deepEqual(Object.keys(checks).sort(), ['checks', 'format']);
});

test('a task start folder may not hold AGENTS.override.md, nor any registered adapter\'s project folders', () => {
  const FIX = repo('tests', 'fixtures', 'skills-bench', 'engine', 'registry');
  const names = ['AGENTS.override.md', ...[...ADAPTERS.values()].flatMap((a) => a.projectDirs)];
  for (const name of names) {
    const root = tempDir('kettle-');
    const dir = join(root, 'tasks', 'kettle');
    cpSync(join(FIX, 'tasks', 'kettle'), dir, { recursive: true });
    mkdirSync(join(dir, 'brew-time', 'start', 'brewer'), { recursive: true });
    writeFileSync(join(dir, 'brew-time', 'start', 'brewer', name), 'x\n');
    const r = loadTasks({ name: 'kettle', from: { folder: join(FIX, 'skills', 'kettle') }, tasksDir: dir }, { root });
    assert.ok(r.problems.includes(`task kettle/brew-time: start/brewer/${name} may not be in a task`), `${name}: ${JSON.stringify(r.problems)}`);
  }
});

test('the over-the-cap line names the adapter, and says when only the timeout stops its runs', () => {
  assert.equal(overCap(claude), '(over the cap: claude checks the hard stop after a call)');
  assert.equal(overCap({ id: 'stub', stopsOnCost: true }), '(over the cap: stub checks the hard stop after a call)');
  assert.equal(overCap({ id: 'stub', stopsOnCost: false }), '(over the cap: stub runs are not stopped on cost; only the timeout stops them)');
});

test('the token price of the experiment reaches the adapter\'s read, through the context', () => {
  const P = { input: 1250000, cachedInput: 125000, output: 10000000 };
  const echo = { read: (text, opts) => opts };
  assert.equal(readFacts(echo, 'x', 's', P).price, P);
  assert.equal(readFacts(echo, 'x', 's', P).skill, 's');
  assert.equal(readFacts(echo, 'x', 's', null).price, null);
  const ctx = (x) => makeContext({ dir: TMP, x: { tasks: [], ...x }, adapter: claude, tasks: [], pairs: [], settings: {}, out: () => {}, err: () => {} });
  assert.equal(ctx({ tokenPriceMicros: P }).price, P);
  assert.equal(ctx({}).price, null);
});
