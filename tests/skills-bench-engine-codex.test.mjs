// The Skills Bench engine with the codex adapter, through its command line (apps/skills-bench/engine.mjs run
// --adapter codex): the check record gate, read from the sandbox settings' own adapterChecks file, refuses or lets a
// run go; experiment.json and result.json say codex and carry the record and the cost from tokens; the version
// warning; the auth default; the refusals around a run; and resume. Every run goes to the fake codex, and the tests
// that run one check its log, so a run of the real codex fails them. Nothing calls a model or reads the real HOME.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from './helpers.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import {
  FAKE, FAKE_CODEX, CODEX_ENV, FAKE_RUN_MICROS, sandbox, startEngine, runLogs, experimentDir, results, readJson, filesUnder, until,
  fixtureCopy, codexRecord, codexSettings, codexArgs, codexEngine,
} from './fixtures/skills-bench/engine/experiment/helpers.mjs';

process.env.SKILL_BENCH_CODEX = FAKE_CODEX;
process.env.SKILL_EVAL_CLAUDE = FAKE;
process.env.TMPDIR = tempDir('q-');
const T = { timeout: 60000 };
const TRACKED = repo('apps', 'skills-bench', 'engine', 'adapter-checks.json');
const TRACKED_BYTES = readFileSync(TRACKED);
const HARD_STOP = 300_000;
const COMMAND = 'adapter-check --adapter codex --model fake-model';

/** A refused run: exit 1, the reason in stderr, nothing under --runs and no run started. */
function refused(s, r, pattern) {
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, pattern);
  assert.ok(!existsSync(s.runs), 'nothing is written under --runs');
  assert.equal(runLogs(s).length, 0, 'no run started');
}

test('the gate refuses codex with no record, a newest record that failed, or a pass for another model only', T, () => {
  const failedLater = [codexRecord(), codexRecord({ pass: false, date: '2026-11-02T10:00:00.000Z' })];
  for (const checks of [[], failedLater, [codexRecord({ model: 'other-model' })]]) {
    const s = sandbox();
    const r = codexEngine(s, codexArgs(s, codexSettings(s, { checks })));
    refused(s, r, /refused: .*adapter codex/);
    assert.ok(r.stderr.includes(COMMAND), r.stderr);
  }
});

test('with a passing record a codex run goes: experiment.json keeps the record, result.json says codex and its token cost', T, () => {
  const s = sandbox();
  const r = codexEngine(s, codexArgs(s, codexSettings(s)));
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /warning/);
  const logs = runLogs(s);
  assert.equal(logs.length, 2, 'the fake codex ran both arms');
  const x = readJson(join(experimentDir(s), 'experiment.json'));
  assert.deepEqual([x.adapter, x.adapterVersion, x.auth, x.isolation], ['codex', 'codex-cli 9.9.9', 'api-key', 'empty-home']);
  assert.deepEqual(x.adapterCheck, codexRecord());
  assert.deepEqual(x.tokenPriceMicros, { input: 1_250_000, cachedInput: 125_000, output: 10_000_000 });
  const res = results(experimentDir(s));
  assert.equal(res.length, 2);
  for (const { rec } of res) {
    assert.deepEqual([rec.adapter, rec.finished, rec.costMicros, rec.chargedMicros, rec.hardStopMicros], ['codex', true, FAKE_RUN_MICROS, FAKE_RUN_MICROS, HARD_STOP]);
    assert.equal(rec.modelReported, null);
  }
  assert.equal(res.find((y) => y.arm === 'with').rec.skillStarted, true);
  assert.equal(res.find((y) => y.arm === 'without').rec.skillStarted, false);
  assert.equal(x.spentMicros, 2 * FAKE_RUN_MICROS);
  assert.deepEqual(readExperiment(experimentDir(s)).problems, []);
});

test('a codex run with no token price for its model is charged its hard stop', T, () => {
  const s = sandbox();
  const r = codexEngine(s, codexArgs(s, codexSettings(s, { price: null })));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(runLogs(s).length, 2, 'the fake codex ran both arms');
  assert.equal(readJson(join(experimentDir(s), 'experiment.json')).tokenPriceMicros, null);
  const res = results(experimentDir(s));
  assert.equal(res.length, 2);
  for (const { rec } of res) assert.deepEqual([rec.finished, rec.costMicros, rec.chargedMicros], [true, HARD_STOP, HARD_STOP]);
});

test('the with run\'s skill is tracked at HEAD; files/ and changes.diff hold no .agents or .codex in either arm', T, () => {
  const s = sandbox();
  assert.equal(codexEngine(s, codexArgs(s, codexSettings(s))).code, 0);
  const logs = runLogs(s);
  assert.deepEqual(logs.map((l) => [l.skill, l.tracked]).sort(), [['sort-lines', true], [null, false]].sort());
  for (const l of logs) {
    assert.ok(l.names.includes('CODEX_API_KEY'));
    for (const n of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY']) assert.ok(!l.names.includes(n), n);
    assert.equal(l.codexHomeExisted, true);
  }
  for (const { dir } of results(experimentDir(s))) {
    const files = filesUnder(join(dir, 'files')).map((f) => f.slice(dir.length));
    assert.ok(files.some((f) => f.endsWith('/made.txt')), files.join(', '));
    assert.ok(!files.some((f) => /\/\.(agents|codex)(\/|$)/.test(f)), files.join(', '));
    const diff = readFileSync(join(dir, 'changes.diff'), 'utf8');
    assert.match(diff, /made\.txt/);
    assert.doesNotMatch(diff, /\.agents|\.codex/);
  }
});

test('a passing record of another agent version prints a warning line, and the run goes on', T, () => {
  const s = sandbox();
  const r = codexEngine(s, codexArgs(s, codexSettings(s, { checks: [codexRecord({ agentVersion: 'codex-cli 1.0.0' })] })));
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /^warning: codex here is codex-cli 9\.9\.9, but its check of 2026-11-01T10:00:00\.000Z with fake-model ran codex-cli 1\.0\.0/m);
  assert.equal(runLogs(s).length, 2);
});

test('codex with --auth login, or a --pass-env of OPENAI_API_KEY, is refused with nothing written', T, () => {
  let s = sandbox();
  refused(s, codexEngine(s, codexArgs(s, codexSettings(s)).map((a) => (a === 'api-key' ? 'login' : a))), /refused: auth must be "api-key" \(codex takes only an API key\)/);
  s = sandbox();
  const args = [...codexArgs(s, codexSettings(s)), 'OPENAI_API_KEY'];
  refused(s, codexEngine(s, args, { OPENAI_API_KEY: 'sk-placeholder-1111' }), /refused: passEnv names OPENAI_API_KEY/);
});

test('a run without --auth takes codex\'s own api-key when the settings say login', T, () => {
  const s = sandbox();
  const args = codexArgs(s, codexSettings(s, { auth: 'login' })).filter((a, i, all) => a !== '--auth' && all[i - 1] !== '--auth');
  const r = codexEngine(s, args);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(readJson(join(experimentDir(s), 'experiment.json')).auth, 'api-key');
  assert.equal(runLogs(s).length, 2);
});

test('a task whose start folder holds .agents is refused, with nothing written', T, () => {
  const s = sandbox();
  const { settings, tasksDir } = fixtureCopy(s);
  mkdirSync(join(tasksDir, 'sort-lines', 'order-names', 'start', '.agents', 'skills'), { recursive: true });
  writeFileSync(join(tasksDir, 'sort-lines', 'order-names', 'start', '.agents', 'skills', 'x.md'), 'x\n');
  const patched = codexSettings(s, { registry: readJson(settings).registry });
  refused(s, codexEngine(s, codexArgs(s, patched)), /start\/\.agents may not be in a task/);
});

test('a stopped codex experiment resumes: its interrupted run costs its tokens at the recorded price', T, async () => {
  const s = sandbox();
  const settings = codexSettings(s, { checks: [codexRecord({ agentVersion: 'codex-cli 1.0.0' })] });
  const { child, done } = startEngine(s, codexArgs(s, settings, '--parallel', '1'), { ...CODEX_ENV, FAKE_ENGINE_MODE: 'linger' });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  // The engine installs its signal handlers after its Experiment line: a SIGINT before it would end it with no records.
  await until(() => out.includes('Experiment ') && runLogs(s).length === 1 && results(experimentDir(s)).length === 0
    && readFileSync(join(experimentDir(s), 'sort-lines', 'order-names', runLogs(s)[0].skill ? 'with' : 'without', '1', 'transcript.jsonl'), 'utf8').includes('turn.completed'), 20000, 'the turn.completed line');
  child.kill('SIGINT');
  const end = await done;
  assert.equal(end.code, 1, end.stderr);
  const dir = experimentDir(s);
  const [stopped] = results(dir);
  assert.deepEqual([stopped.rec.aborted, stopped.rec.costMicros], [true, FAKE_RUN_MICROS]);
  // As if the engine had died before it wrote the result: resume records the run from its folder.
  rmSync(join(stopped.dir, 'result.json'));
  // The settings change after the start; the experiment keeps the price it began with.
  writeFileSync(settings, JSON.stringify({ ...readJson(settings), usdPerMillionTokens: {} }));
  const other = codexEngine(s, ['run', '--resume', dir, '--max-usd', '5', '--adapter', 'claude']);
  assert.equal(other.code, 1);
  assert.match(other.stderr, /refused: this experiment has adapter codex/);
  const r = codexEngine(s, ['run', '--resume', dir, '--max-usd', '5']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /^warning: codex here is codex-cli 9\.9\.9, but its check of .* ran codex-cli 1\.0\.0/m);
  assert.match(r.stdout, /1 recorded now from their folders, 1 to run/);
  const res = results(dir);
  assert.equal(res.length, 2);
  const again = res.find((y) => y.arm === stopped.arm).rec;
  assert.deepEqual([again.adapter, again.costMicros, again.chargedMicros], ['codex', FAKE_RUN_MICROS, FAKE_RUN_MICROS]);
  assert.equal(res.find((y) => y.arm !== stopped.arm).rec.costMicros, FAKE_RUN_MICROS);
  assert.equal(runLogs(s).length, 2);
  assert.deepEqual(readExperiment(dir).problems, []);
});

test('resume refuses a codex experiment whose kept record is missing or failed, and runs nothing', T, () => {
  const s = sandbox();
  assert.equal(codexEngine(s, codexArgs(s, codexSettings(s))).code, 0);
  const dir = experimentDir(s);
  const x = readJson(join(dir, 'experiment.json'));
  const [first] = results(dir);
  rmSync(first.dir, { recursive: true });
  for (const kept of [null, codexRecord({ pass: false }), codexRecord({ model: 'other-model' })]) {
    writeFileSync(join(dir, 'experiment.json'), JSON.stringify({ ...x, adapterCheck: kept }));
    const r = codexEngine(s, ['run', '--resume', dir, '--max-usd', '5']);
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /refused: this experiment has no passing check record for adapter codex with model fake-model/);
    assert.equal(runLogs(s).length, 2, 'nothing ran');
  }
});

test('the tracked adapter-checks.json is byte for byte as it was', () => {
  assert.deepEqual(readFileSync(TRACKED), TRACKED_BYTES);
});
