// Resume of a Skills Bench engine experiment (apps/skills-bench/engine/resume.mjs): it runs with what the experiment
// recorded (settings, passEnv, task content), checks the cap at the hard stops of the runs left, and records a run
// folder whose transcript cannot be read. The atomic write of the records is here too. Resume after a kill is in
// tests/skills-bench-engine-e2e.test.mjs. Every run goes to the fake claude; nothing calls a model or reads the real HOME.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { STOPPED, writeJsonAtomic } from '../apps/skills-bench/engine/records.mjs';
import {
  SETTINGS, sandbox, engine, runArgs, runLogs, experimentDir, runDirs, writeSettings, readJson, fixtureCopy, toolsOf,
} from './fixtures/skills-bench/engine/experiment/helpers.mjs';

const T = { timeout: 60000 };
const first = (s, settings, ...extra) => engine(s, ['run', '--settings', settings, '--model', 'fake-model', '--auth', 'api-key', '--runs', s.runs,
  '--max-usd', '5', '--task', 'order-names', '--n', '1', ...extra, '--pass-env', 'FAKE_ENGINE_LOG']);
const resume = (s, dir, ...extra) => engine(s, ['run', '--resume', dir, ...(extra.includes('--max-usd') ? [] : ['--max-usd', '5']), ...extra]);

test('run --resume takes no --settings: the experiment has its own', T, () => {
  const s = sandbox();
  const r = resume(s, join(s.dir, 'x'), '--settings', SETTINGS);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /run --resume takes no --settings/);
});

test('resume runs with the settings the experiment recorded, not a settings file that changed', T, () => {
  const s = sandbox();
  const settings = writeSettings(s, { allowTools: ['Bash(wc *)'] });
  assert.equal(first(s, settings).code, 0);
  const dir = experimentDir(s);
  const [gone] = runDirs(dir);
  rmSync(gone.dir, { recursive: true });
  writeFileSync(settings, JSON.stringify({ ...readJson(settings), allowTools: ['Bash(rm *)'] }));
  const before = runLogs(s);
  const r = resume(s, dir, '--pass-env', 'FAKE_ENGINE_LOG');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const after = runLogs(s);
  assert.equal(after.length, before.length + 1);
  const again = after[after.length - 1];
  assert.deepEqual(toolsOf(again), ['Bash(sort *)', 'Bash(ls *)', 'Bash(wc *)']);
  assert.deepEqual(toolsOf(again), toolsOf(before.find((l) => !!l.skill !== !!again.skill)), 'the same tools as its partner');
});

test('resume refuses a task whose prompt or start folder changed since the experiment began', T, () => {
  const s = sandbox();
  const { settings, tasksDir } = fixtureCopy(s);
  assert.equal(first(s, settings).code, 0);
  const dir = experimentDir(s);
  rmSync(runDirs(dir)[0].dir, { recursive: true });
  const before = runLogs(s).length;
  const task = join(tasksDir, 'sort-lines', 'order-names');
  writeFileSync(join(task, 'prompt.txt'), 'Put the names in names.txt in reverse order.\n');
  let r = resume(s, dir);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /refused: sort-lines\/order-names changed since the experiment began/);
  writeFileSync(join(task, 'prompt.txt'), 'Put the names in names.txt in alphabetical order, one per line.\n');
  writeFileSync(join(task, 'start', 'names.txt'), 'Ada\n');
  r = resume(s, dir);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /changed since the experiment began/);
  assert.equal(runLogs(s).length, before, 'nothing ran');
});

test('resume passes on the names the experiment recorded, and refuses a different --pass-env', T, () => {
  const s = sandbox();
  assert.equal(engine(s, runArgs(s, '--task', 'order-names', '--n', '1')).code, 0);
  const dir = experimentDir(s);
  rmSync(runDirs(dir)[0].dir, { recursive: true });
  const before = runLogs(s).length;
  let r = resume(s, dir, '--pass-env', 'FAKE_ENGINE_LOG');
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /refused: this experiment passes on FAKE_ENGINE_LOG, FAKE_ENGINE_MODE/);
  assert.equal(runLogs(s).length, before, 'nothing ran');
  r = resume(s, dir);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(runLogs(s).length, before + 1, 'the run got FAKE_ENGINE_LOG with no --pass-env given');
  assert.deepEqual(readJson(join(dir, 'experiment.json')).passEnv, ['FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE']);
});

test('resume checks the cap at the hard stops of the runs left, and refuses with nothing written', T, () => {
  const s = sandbox();
  assert.equal(first(s, SETTINGS).code, 0);
  const dir = experimentDir(s);
  rmSync(runDirs(dir)[0].dir, { recursive: true });
  const saved = readFileSync(join(dir, 'experiment.json'), 'utf8');
  const before = runLogs(s).length;
  // Spent $0.012346. With the price of the run left ($0.15) that fits $0.2; with its hard stop ($0.3) it does not.
  let r = resume(s, dir, '--max-usd', '0.2');
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /refused: spent \$0\.012346 plus the hard stops \$0\.3 of the runs left passes the cap \$0\.2/);
  assert.equal(readFileSync(join(dir, 'experiment.json'), 'utf8'), saved, 'nothing is written');
  assert.equal(runLogs(s).length, before, 'nothing ran');
  r = resume(s, dir, '--max-usd', '0.32');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(runLogs(s).length, before + 1);
});

test('resume records a run whose transcript has a line it cannot read as not finished, at its hard stop', T, () => {
  const s = sandbox();
  assert.equal(first(s, SETTINGS).code, 0);
  const dir = experimentDir(s);
  const [lost] = runDirs(dir);
  const file = join(lost.dir, 'transcript.jsonl');
  writeFileSync(file, `${readFileSync(file, 'utf8').split('\n')[0]}\nnull\n`);
  rmSync(join(lost.dir, 'result.json'));
  const r = resume(s, dir);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const rec = readJson(join(lost.dir, 'result.json'));
  assert.equal(rec.finished, false);
  assert.equal(rec.costMicros, null);
  assert.equal(rec.seconds, null);
  assert.equal(rec.chargedMicros, rec.hardStopMicros);
  assert.equal(rec.gradeError, STOPPED);
  assert.deepEqual(readExperiment(dir).problems, []);
});

test('records are written through a temp file and a rename: the old file stays whole and no temp file is left', () => {
  const d = join(sandbox().dir, 'records');
  mkdirSync(d);
  const file = join(d, 'experiment.json');
  writeJsonAtomic(file, { a: 1 });
  const ino = statSync(file).ino;
  const fd = openSync(file, 'r');
  try {
    writeJsonAtomic(file, { a: 2, long: 'x'.repeat(100000) });
    assert.notEqual(statSync(file).ino, ino, 'a new file took the old one\'s place');
    assert.deepEqual(JSON.parse(readFileSync(fd, 'utf8')), { a: 1 }, 'a reader of the old file still reads it whole');
  } finally { closeSync(fd); }
  assert.equal(readJson(file).a, 2);
  assert.deepEqual(readdirSync(d), ['experiment.json'], 'no temp file is left');
  // A write that fails before the rename (here the temp name is taken by a folder) leaves the old file as it was.
  mkdirSync(join(d, `.experiment.json.${process.pid}.tmp`));
  assert.throws(() => writeJsonAtomic(file, { a: 3 }));
  assert.equal(readJson(file).a, 2);
});

test('resume refuses an --adapter other than the experiment\'s, and takes the same one', T, () => {
  const s = sandbox();
  assert.equal(first(s, SETTINGS).code, 0);
  const dir = experimentDir(s);
  rmSync(runDirs(dir)[0].dir, { recursive: true });
  const before = runLogs(s).length;
  let r = resume(s, dir, '--adapter', 'nope');
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /refused: this experiment has adapter claude; resume it with the same --adapter, or none/);
  assert.equal(runLogs(s).length, before, 'nothing ran');
  r = resume(s, dir, '--adapter', 'claude');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(runLogs(s).length, before + 1);
});

test('an experiment from before adapterCheck and tokenPriceMicros still resumes', T, () => {
  const s = sandbox();
  assert.equal(first(s, SETTINGS).code, 0);
  const dir = experimentDir(s);
  rmSync(runDirs(dir)[0].dir, { recursive: true });
  const { adapterCheck, tokenPriceMicros, ...old } = readJson(join(dir, 'experiment.json'));
  writeFileSync(join(dir, 'experiment.json'), JSON.stringify(old));
  const r = resume(s, dir);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(readExperiment(dir).problems, []);
});

test('a run recorded from its folder has seconds from the result line: rounded, 0 without it, null when not finished', T, () => {
  const s = sandbox();
  assert.equal(first(s, SETTINGS).code, 0);
  const dir = experimentDir(s);
  const [a, b] = runDirs(dir);
  const transcript = (d) => join(d.dir, 'transcript.jsonl');
  // a keeps its transcript (duration_ms 1200); b loses the duration_ms of its result line.
  const lines = readFileSync(transcript(b), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const l of lines) delete l.duration_ms;
  writeFileSync(transcript(b), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  for (const d of [a, b]) rmSync(join(d.dir, 'result.json'));
  let r = resume(s, dir);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual([readJson(join(a.dir, 'result.json')).seconds, readJson(join(b.dir, 'result.json')).seconds], [1, 0]);
  // Not finished: the result line is gone.
  writeFileSync(transcript(a), `${readFileSync(transcript(a), 'utf8').split('\n')[0]}\n`);
  rmSync(join(a.dir, 'result.json'));
  r = resume(s, dir);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(readJson(join(a.dir, 'result.json')).seconds, null);
});

test('resume refuses an experiment whose recorded adapter is not registered, and runs nothing', T, () => {
  const s = sandbox();
  assert.equal(first(s, SETTINGS).code, 0);
  const dir = experimentDir(s);
  rmSync(runDirs(dir)[0].dir, { recursive: true });
  writeFileSync(join(dir, 'experiment.json'), JSON.stringify({ ...readJson(join(dir, 'experiment.json')), adapter: 'nope' }));
  const before = runLogs(s).length;
  const r = resume(s, dir);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /adapter must be "claude"/);
  assert.equal(runLogs(s).length, before, 'nothing ran');
});

test('a run recorded from its folder has its duration_ms rounded to seconds, not cut', T, () => {
  const s = sandbox();
  assert.equal(first(s, SETTINGS).code, 0);
  const dir = experimentDir(s);
  const [a] = runDirs(dir);
  const file = join(a.dir, 'transcript.jsonl');
  const lines = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const l of lines) if (l.type === 'result') l.duration_ms = 1700;
  writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  rmSync(join(a.dir, 'result.json'));
  const r = resume(s, dir);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(readJson(join(a.dir, 'result.json')).seconds, 2);
});
