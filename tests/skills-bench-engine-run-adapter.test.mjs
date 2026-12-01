// The Skills Bench engine's run with a chosen adapter (apps/skills-bench/engine.mjs run --adapter): claude runs as
// before, an unknown adapter is refused with nothing written, the auth default, the token price of the model in
// experiment.json, and the over-the-cap lines. Split from tests/skills-bench-engine-run.test.mjs for its size. Every
// run goes to the fake claude; nothing calls a model or reads the real HOME. The gate of an adapter that needs a check
// is tested with a stub in tests/skills-bench-engine-gate.test.mjs: only claude is registered, and it needs none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import {
  FAKE, SETTINGS, sandbox, engine, runArgs, runLogs, experimentDir, results, writeSettings, readJson,
} from './fixtures/skills-bench/engine/experiment/helpers.mjs';

process.env.SKILL_EVAL_CLAUDE = FAKE;
const T = { timeout: 60000 };
const PRICE = { input: '1.25', cachedInput: '0.125', output: '10' };
const ONE = ['--task', 'order-names', '--n', '1', '--seed', '7'];
/** What a result says of its run, without the times. */
const facts = (rec) => {
  const { startedAt, seconds, experiment, ...rest } = rec;
  return rest;
};
const byRun = (res) => Object.fromEntries(res.map((y) => [`${y.task} ${y.arm} ${y.n}`, facts(y.rec)]));

test('run --adapter claude gives the same runs and results as a run without it, recorded as claude', T, () => {
  const a = sandbox();
  const b = sandbox();
  const ra = engine(a, runArgs(a, ...ONE, '--adapter', 'claude'));
  const rb = engine(b, runArgs(b, ...ONE));
  assert.equal(ra.code, 0, ra.stderr);
  assert.equal(rb.code, 0, rb.stderr);
  assert.deepEqual(byRun(results(experimentDir(a))), byRun(results(experimentDir(b))));
  assert.deepEqual(runLogs(a).map((l) => l.argv), runLogs(b).map((l) => l.argv));
  for (const { rec } of results(experimentDir(a))) assert.equal(rec.adapter, 'claude');
  const x = readJson(join(experimentDir(a), 'experiment.json'));
  assert.equal(x.adapter, 'claude');
  assert.equal(x.adapterVersion, '9.9.9 (Fake Claude)');
  assert.equal(x.adapterCheck, null);
  assert.deepEqual(readExperiment(experimentDir(a)).problems, []);
});

test('run --adapter with an unknown id exits 1 with nothing written and no run started', T, () => {
  for (const id of ['nope', 'constructor', '__proto__']) {
    const s = sandbox();
    const r = engine(s, runArgs(s, '--adapter', id));
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /refused: adapter must be "claude"/);
    assert.ok(!existsSync(s.runs), 'nothing is written under --runs');
    assert.equal(runLogs(s).length, 0, 'no run started');
  }
});

test('the auth of a run without --auth is the settings auth', T, () => {
  const noAuth = (s) => runArgs(s, ...ONE).filter((a, i, all) => a !== '--auth' && all[i - 1] !== '--auth');
  const s = sandbox();
  let r = engine(s, noAuth(s));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(readJson(join(experimentDir(s), 'experiment.json')).auth, 'api-key');
  const t = sandbox();
  const login = writeSettings(t, { auth: 'login' });
  r = engine(t, noAuth(t).map((a) => (a === SETTINGS ? login : a)), { CLAUDE_CODE_OAUTH_TOKEN: 'placeholder-token' });
  assert.equal(r.code, 0, r.stderr);
  const x = readJson(join(experimentDir(t), 'experiment.json'));
  assert.deepEqual([x.auth, x.isolation], ['login', 'empty-home']);
});

test('experiment.json has the settings price of the requested model, and null when the settings price only others', T, () => {
  const s = sandbox();
  const two = writeSettings(s, { usdPerMillionTokens: { 'other-model': { ...PRICE, output: '20' }, 'fake-model': PRICE } });
  let r = engine(s, runArgs(s, ...ONE).map((a) => (a === SETTINGS ? two : a)));
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(readJson(join(experimentDir(s), 'experiment.json')).tokenPriceMicros, { input: 1250000, cachedInput: 125000, output: 10000000 });
  const t = sandbox();
  const other = writeSettings(t, { usdPerMillionTokens: { 'other-model': PRICE } });
  r = engine(t, runArgs(t, ...ONE).map((a) => (a === SETTINGS ? other : a)));
  assert.equal(r.code, 0, r.stderr);
  const x = readJson(join(experimentDir(t), 'experiment.json'));
  assert.ok(Object.hasOwn(x, 'tokenPriceMicros'));
  assert.equal(x.tokenPriceMicros, null);
});

test('a claude run never reads the check records file', T, () => {
  const s = sandbox();
  const bad = join(s.dir, 'checks.json');
  writeFileSync(bad, '{ not json');
  const settings = writeSettings(s, { adapterChecks: bad });
  const r = engine(s, runArgs(s, ...ONE).map((a) => (a === SETTINGS ? settings : a)));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(readJson(join(experimentDir(s), 'experiment.json')).adapterCheck, null);
  assert.equal(runLogs(s).length, 2);
});

test('a claude run over the cap prints the old lines, word for word', T, () => {
  const s = sandbox();
  // A hard stop of 2 micro-dollars a run: the fake's $0.012346 a run passes it and the cap of 10 micro-dollars.
  const tiny = writeSettings(s, { usdPerRun: { simple: '0.000001', medium: '0.000001', complex: '0.000001' } });
  const r = engine(s, runArgs(s, ...ONE).map((a) => (a === SETTINGS ? tiny : a === '5' ? '0.00001' : a)));
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes('Spent $0.024692 of the $0.00001 cap (over the cap: claude checks the hard stop after a call).\n'), r.stdout);
  assert.equal(r.stdout.split('  note: it cost $0.012346, above its hard stop $0.000002\n').length, 3, r.stdout);
});
