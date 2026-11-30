// The Skills Bench engine's command line (apps/skills-bench/engine.mjs): usage, the settings, the refusals before
// anything is written, the start rule and the cap, the money of runs with no cost or no end, the login with a real
// HOME, forceAdd, prices, the seed, the experiment id and the engine's own record checks. The whole experiment, kills
// and resume are in tests/skills-bench-engine-e2e.test.mjs. Every run goes to the fake claude
// (tests/fixtures/skills-bench/engine/fake-claude.mjs); nothing calls a model or reads the real HOME.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { writeResult, writeExperiment, NOT_FINISHED } from '../apps/skills-bench/engine/records.mjs';
import { loadSettings } from '../apps/skills-bench/engine/args.mjs';
import { makePlan } from '../apps/skills-bench/engine/plan.mjs';
import { repo } from './helpers.mjs';
import {
  SETTINGS, sandbox, engine, runArgs, runLogs, runName, experiments, experimentDir, results, leftRoots, writeSettings, readJson,
} from './fixtures/skills-bench/engine/experiment/helpers.mjs';

const T = { timeout: 60000 };
const count = (list, pred) => list.filter(pred).length;

test('no arguments, an unknown option and a run without --model print the usage and exit 2', T, () => {
  const s = sandbox();
  for (const args of [[], ['run', '--bogus'], ['plan', '--settings', SETTINGS], ['frobnicate']]) {
    const r = engine(s, args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.stderr, /usage:/);
  }
});

test('apps/skills-bench/engine.json loads: the real registry, login, n 3 and the default prices', () => {
  const s = loadSettings();
  assert.equal(s.registry, repo('apps', 'skills-bench', 'registry.json'));
  assert.deepEqual([s.adapter, s.auth, s.n, s.hardStopFactor, s.parallel, s.allowTools], ['claude', 'login', 3, 2, 4, []]);
  assert.deepEqual(s.priceMicros, { simple: 150000, medium: 350000, complex: 900000 });
});

test('a bad settings file is refused with every problem listed', T, () => {
  const s = sandbox();
  const file = writeSettings(s, { format: 'x', adapter: 'other', auth: 'sso', n: 0, hardStopFactor: 11, parallel: 101, usdPerRun: { simple: '0', medium: 0.35 }, allowTools: [''], extra: 1 });
  const r = engine(s, ['plan', '--settings', file, '--model', 'm']);
  assert.equal(r.code, 1);
  for (const problem of ['format must be', 'adapter must be "claude"', 'auth must be', 'n must be a whole number from 1 to 20: 0',
    'hardStopFactor must be a whole number from 1 to 10: 11', 'parallel must be a whole number from 1 to 100: 101', 'usdPerRun.simple must be',
    'usdPerRun.medium must be', 'usdPerRun.complex must be', 'allowTools must be', 'extra is not a setting']) {
    assert.ok(r.stderr.includes(`- ${problem}`), `${problem} in ${r.stderr}`);
  }
  assert.match(r.stderr, /has 11 problems/);
});

test('list prints each skill, its source and its task ids, and resolves no git source', T, () => {
  const s = sandbox();
  let r = engine(s, ['list', '--settings', SETTINGS]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^sort-lines {2}folder \S+sort-lines$/m);
  assert.match(r.stdout, /^ {2}tasks: order-names$/m);
  assert.match(r.stdout, /^ {2}tasks: clean-notes$/m);
  const reg = join(s.dir, 'registry.json');
  const commit = 'a'.repeat(40);
  writeFileSync(reg, JSON.stringify({ format: 'skills-bench-registry/1', skills: [{ name: 'sort-lines', from: { git: 'https://example.invalid/sort-lines.git', commit, path: '.' }, tasks: join(repo('tests', 'fixtures', 'skills-bench', 'engine', 'experiment'), 'tasks', 'sort-lines') }] }));
  r = engine(s, ['list', '--settings', writeSettings(s, { registry: reg })]);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes(`sort-lines  git https://example.invalid/sort-lines.git at ${commit} path .`), r.stdout);
});

// ---------------------------------------------------------------------------------------------------------------
// Refusals: nothing written under --runs, no run started
// ---------------------------------------------------------------------------------------------------------------

function refused(s, r, re) {
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, re);
  assert.ok(!existsSync(s.runs), 'nothing is written under --runs');
  assert.equal(runLogs(s).length, 0, 'no run started');
}

test('a runs folder inside the repository is refused', T, () => {
  const s = sandbox();
  const inside = repo(`.q46-runs-${randomBytes(4).toString('hex')}`);
  try {
    const r = engine(s, ['run', '--settings', SETTINGS, '--model', 'fake-model', '--auth', 'api-key', '--runs', inside, '--max-usd', '5', '--pass-env', 'FAKE_ENGINE_LOG']);
    refused({ ...s, runs: inside }, r, /inside the repository/);
  } finally { rmSync(inside, { recursive: true, force: true }); }
});

test('a run without --max-usd is refused', T, () => {
  const s = sandbox();
  const r = engine(s, ['run', '--settings', SETTINGS, '--model', 'fake-model', '--runs', s.runs, '--pass-env', 'FAKE_ENGINE_LOG']);
  refused(s, r, /--max-usd/);
});

test('a --skill or --task that names nothing is refused', T, () => {
  const s = sandbox();
  refused(s, engine(s, runArgs(s, '--skill', 'no-such-skill')), /--skill names no skill.*no-such-skill/);
  refused(s, engine(s, runArgs(s, '--task', 'no-such-task')), /--task names no task.*no-such-task/);
});

test('api-key without ANTHROPIC_API_KEY is refused', T, () => {
  const s = sandbox();
  refused(s, engine(s, runArgs(s), { ANTHROPIC_API_KEY: undefined }), /ANTHROPIC_API_KEY/);
});

test('a logged-out login (no token, a HOME with no credentials) is refused', T, () => {
  const s = sandbox();
  const args = runArgs(s).map((a) => (a === 'api-key' ? 'login' : a));
  refused(s, engine(s, args, { ANTHROPIC_API_KEY: undefined }), /found no login/);
});

test('an estimate over the cap is refused', T, () => {
  const s = sandbox();
  const args = runArgs(s).map((a) => (a === '5' ? '0.01' : a));
  refused(s, engine(s, args), /estimate .* passes the cap/);
});

test('a passEnv naming ANTHROPIC_AUTH_TOKEN is refused', T, () => {
  const s = sandbox();
  refused(s, engine(s, [...runArgs(s), 'ANTHROPIC_AUTH_TOKEN'], { ANTHROPIC_AUTH_TOKEN: 'other-login' }), /passEnv names ANTHROPIC_AUTH_TOKEN/);
});

// ---------------------------------------------------------------------------------------------------------------
// The start rule and money
// ---------------------------------------------------------------------------------------------------------------

test('a cap that fits some pairs only: arms stay equal, statuses say so, and spent stays within the cap', T, () => {
  const s = sandbox();
  // Hard stops at 10 x the price: a simple pair needs $3, a medium pair $7. The cap fits one simple pair and the
  // costs of the fake ($0.012346 a run), not two, and no medium pair.
  const settings = writeSettings(s, { hardStopFactor: 10 });
  const r = engine(s, ['run', '--settings', settings, '--model', 'fake-model', '--auth', 'api-key', '--runs', s.runs, '--max-usd', '3.01',
    '--n', '2', '--parallel', '4', '--pass-env', 'FAKE_ENGINE_LOG']);
  assert.equal(r.code, 0, r.stderr);
  const dir = experimentDir(s);
  const x = readJson(join(dir, 'experiment.json'));
  const status = Object.fromEntries(x.tasks.map((t) => [t.task, t.status]));
  assert.deepEqual(status, { 'order-names': 'partial', 'clean-notes': 'not run (cap)' });
  const res = results(dir);
  for (const task of ['order-names', 'clean-notes']) {
    assert.equal(count(res, (y) => y.task === task && y.arm === 'with'), count(res, (y) => y.task === task && y.arm === 'without'), task);
  }
  assert.equal(res.length, 2);
  assert.ok(x.spentMicros <= x.capMicros, `spent ${x.spentMicros} of ${x.capMicros}`);
  assert.equal(x.spentMicros, res.reduce((a, y) => a + y.rec.chargedMicros, 0));
  assert.match(r.stdout, /order-names: partial, 2 of 4 runs/);
  for (const task of ['order-names', 'clean-notes']) assert.equal(r.stdout.split(`${task}: not run: the cap does not fit the next pair`).length, 2, task);
  assert.deepEqual(readExperiment(dir).problems, []);
});

test('a finished run with no cost is charged its hard stop', T, () => {
  const s = sandbox();
  const r = engine(s, runArgs(s, '--task', 'order-names', '--n', '1'), { FAKE_ENGINE_MODE: 'nocost' });
  assert.equal(r.code, 0, r.stderr);
  const dir = experimentDir(s);
  const res = results(dir);
  assert.equal(res.length, 2);
  for (const { rec } of res) {
    assert.equal(rec.finished, true);
    assert.equal(rec.hardStopMicros, 300000);
    assert.equal(rec.costMicros, 300000);
    assert.equal(rec.chargedMicros, 300000);
  }
  assert.equal(readJson(join(dir, 'experiment.json')).spentMicros, 600000);
  assert.deepEqual(readExperiment(dir).problems, []);
});

test('a run that fails is not finished, has no cost and no grade, and is charged its hard stop', T, () => {
  const s = sandbox();
  const r = engine(s, runArgs(s, '--task', 'order-names', '--n', '1'), { FAKE_ENGINE_MODE: 'fail' });
  assert.equal(r.code, 0, r.stderr);
  const dir = experimentDir(s);
  const res = results(dir);
  assert.equal(res.length, 2);
  for (const { rec } of res) {
    assert.equal(rec.finished, false);
    assert.equal(rec.exit, 1);
    assert.equal(rec.costMicros, null);
    assert.equal(rec.chargedMicros, rec.hardStopMicros);
    assert.equal(rec.grade, null);
    assert.equal(rec.gradeError, NOT_FINISHED);
  }
  const read = readExperiment(dir);
  assert.deepEqual(read.problems, []);
  assert.equal(read.runs.length, 2);
});

// ---------------------------------------------------------------------------------------------------------------
// Login, forceAdd, prices, seed, id
// ---------------------------------------------------------------------------------------------------------------

test('login without the token runs with the HOME that holds the credentials and records real-home', T, () => {
  const s = sandbox();
  mkdirSync(join(s.home, '.claude'));
  writeFileSync(join(s.home, '.claude', '.credentials.json'), '{}');
  const args = runArgs(s, '--task', 'order-names', '--n', '1').map((a) => (a === 'api-key' ? 'login' : a));
  const r = engine(s, args, { ANTHROPIC_API_KEY: undefined });
  assert.equal(r.code, 0, r.stderr);
  const dir = experimentDir(s);
  assert.equal(readJson(join(dir, 'experiment.json')).isolation, 'real-home');
  for (const { rec } of results(dir)) {
    assert.equal(rec.auth, 'login');
    assert.equal(rec.isolation, 'real-home');
  }
  const logged = runLogs(s);
  assert.equal(logged.length, 2);
  for (const l of logged) assert.equal(l.home, s.home);
});

test('forceAdd: the with arm has its skill tracked at base even when start/ has a .gitignore listing .claude/', T, () => {
  const s = sandbox();
  const r = engine(s, runArgs(s, '--task', 'clean-notes', '--n', '1'));
  assert.equal(r.code, 0, r.stderr);
  const logged = runLogs(s);
  assert.deepEqual(logged.map(runName).sort(), ['clean-notes with', 'clean-notes without']);
  const w = logged.find((l) => l.skill);
  assert.equal(w.skill, 'tidy-notes');
  assert.equal(w.tracked, true, 'the skill is in git at HEAD');
  assert.equal(logged.find((l) => !l.skill).tracked, false);
});

test('--price raises one difficulty and leaves the others at the engine.json defaults; a lower --price changes nothing', T, () => {
  const s = sandbox();
  let r = engine(s, ['plan', '--settings', SETTINGS, '--model', 'm', '--price', 'simple=0.5']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^simple: price \$0\.5 per run, hard stop \$1 per run$/m);
  assert.match(r.stdout, /^medium: price \$0\.35 per run, hard stop \$0\.7 per run$/m);
  assert.match(r.stdout, /^complex: price \$0\.9 per run, hard stop \$1\.8 per run$/m);
  // n 2: 4 simple runs at $0.5 and 4 medium runs at $0.35.
  assert.match(r.stdout, /^Estimate: \$3\.4$/m);
  r = engine(s, ['plan', '--settings', SETTINGS, '--model', 'm', '--price', 'medium=0.01']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^simple: price \$0\.15 per run/m);
  assert.match(r.stdout, /^medium: price \$0\.35 per run/m);
  assert.match(r.stdout, /^Estimate: \$2$/m);
  r = engine(s, ['plan', '--settings', SETTINGS, '--model', 'm', '--max-usd', '1']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /refused: the estimate \$2 passes the cap \$1/);
  assert.equal(runLogs(s).length, 0);
});

test('the same seed gives the same run order', T, () => {
  const order = (seed) => {
    const s = sandbox();
    const r = engine(s, runArgs(s, '--n', '2', '--parallel', '1', '--seed', String(seed)));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(readJson(join(experimentDir(s), 'experiment.json')).seed, seed);
    return runLogs(s).map(runName);
  };
  const a = order(7);
  assert.equal(a.length, 8);
  assert.deepEqual(order(7), a);
  assert.notDeepEqual(order(8), a);
});

test('the plan shuffles the pair order and the arm order with the seed, and numbers each task\'s pairs in that order', () => {
  const tasks = ['a', 'b', 'c'].map((id) => ({ id, skill: 's', difficulty: 'simple' }));
  const prices = { simple: 1, medium: 1, complex: 1 };
  const order = (seed) => makePlan(tasks, { n: 3, seed, prices }).pairs.map((p) => p.task.id).join('');
  const seeds = Array.from({ length: 10 }, (_, i) => i);
  assert.ok(seeds.some((seed) => order(seed) !== 'aaabbbccc'), 'some seed moves a pair');
  assert.ok(new Set(seeds.map(order)).size > 1, 'the order depends on the seed');
  const p = makePlan(tasks, { n: 3, seed: 3, prices });
  assert.equal(p.runs, 18);
  assert.equal(p.estimate, 18);
  for (const id of ['a', 'b', 'c']) assert.deepEqual(p.pairs.filter((q) => q.task.id === id).map((q) => q.runs[0].n), [1, 2, 3]);
  assert.ok(p.pairs.every((q) => q.runs.map((r) => r.arm).sort().join() === 'with,without'));
  assert.ok(new Set(p.pairs.map((q) => q.runs[0].arm)).size === 2, 'both arm orders occur');
});

test('a second experiment on the same runs folder is <date>-2', T, () => {
  const s = sandbox();
  for (let i = 0; i < 2; i++) assert.equal(engine(s, runArgs(s, '--task', 'order-names', '--n', '1')).code, 0);
  const [first, second] = experiments(s);
  assert.match(first, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(second, `${first}-2`);
  assert.equal(readJson(join(s.runs, second, 'experiment.json')).id, second);
  assert.deepEqual(readExperiment(join(s.runs, second)).problems, []);
  assert.deepEqual(leftRoots(s), []);
});

// ---------------------------------------------------------------------------------------------------------------
// The engine's own checks before it writes (readExperiment does not make them)
// ---------------------------------------------------------------------------------------------------------------

const goodExperiment = () => ({
  format: 'skills-bench-experiment/1', id: '2026-11-30', n: 1, seed: 1, capMicros: 1, estimateMicros: 1, spentMicros: 0,
  priceMicros: { simple: 1, medium: 1, complex: 1 }, skills: { a: { source: 's', tasksDir: 't' } },
  tasks: [{ skill: 'a', task: 'b', difficulty: 'simple', status: 'planned', runsPlanned: 2, runsMade: 0 }],
});
const goodRecord = () => ({ skillStarted: false, denials: 0, grade: null, gradeError: NOT_FINISHED });

function refusedWrite(fn, file, re) {
  assert.throws(fn, re);
  assert.ok(!existsSync(file), 'nothing is written');
}

test('experiment.json is not written with a task status outside the list', () => {
  const s = sandbox();
  writeExperiment(s.dir, goodExperiment());
  rmSync(join(s.dir, 'experiment.json'));
  const x = goodExperiment();
  x.tasks[0].status = 'finished';
  refusedWrite(() => writeExperiment(s.dir, x), join(s.dir, 'experiment.json'), /status "finished"/);
});

test('result.json is not written when skillStarted is not a boolean', () => {
  const s = sandbox();
  const file = join(s.dir, 'result.json');
  writeResult(file, goodRecord());
  rmSync(file);
  refusedWrite(() => writeResult(file, { ...goodRecord(), skillStarted: 'yes' }), file, /skillStarted/);
});

test('result.json is not written when denials is not a whole number', () => {
  const s = sandbox();
  const file = join(s.dir, 'result.json');
  for (const denials of [1.5, -1, null]) refusedWrite(() => writeResult(file, { ...goodRecord(), denials }), file, /denials/);
});

test('result.json is not written when grade is null and gradeError is not a string', () => {
  const s = sandbox();
  const file = join(s.dir, 'result.json');
  refusedWrite(() => writeResult(file, { ...goodRecord(), gradeError: null }), file, /gradeError/);
  assert.deepEqual(readdirSync(s.dir).filter((n) => n.includes('result')), []);
});
