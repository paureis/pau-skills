// The Skills Bench engine end to end (apps/skills-bench/engine.mjs): a whole experiment read back by readExperiment and
// reported; a run whose claude is killed; SIGINT and SIGTERM of the engine; resume after the engine was killed; and the
// skill snapshot. Every run goes to the fake claude (tests/fixtures/skills-bench/engine/fake-claude.mjs); nothing calls
// a model or reads the real HOME. The command line's other checks are in tests/skills-bench-engine-run.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { NOT_FINISHED, STOPPED } from '../apps/skills-bench/engine/records.mjs';
import {
  FIX, KEY, sandbox, engine, startEngine, runArgs, runLogs, runName, experimentDir, results, runDirs, filesUnder,
  until, alive, leftRoots, writeSettings, readJson, git,
} from './fixtures/skills-bench/engine/experiment/helpers.mjs';

const T = { timeout: 60000 };
const SEPARATOR = '\n----- summary.json -----\n';
const RUN_FILES = ['changes.diff', 'files', 'result.json', 'transcript.jsonl'];

test('an experiment of 2 skills x 1 task x 2 arms x n 2 writes E4, reads back with no problems and reports', T, () => {
  const s = sandbox();
  const r = engine(s, runArgs(s, '--n', '2'), { FAKE_ENGINE_MODE: 'local-settings' });
  assert.equal(r.code, 0, r.stderr);
  const dir = experimentDir(s);
  const id = dir.split(/[\\/]/).pop();
  // The layout: the snapshots sit in <runs>/.cache, never in the experiment folder.
  assert.deepEqual(readdirSync(s.runs).sort(), ['.cache', id]);
  for (const name of ['sort-lines', 'tidy-notes']) assert.ok(existsSync(join(s.runs, '.cache', id, 'skills', name, 'SKILL.md')), name);
  assert.deepEqual(readdirSync(dir).sort(), ['experiment.json', 'sort-lines', 'tidy-notes']);
  const runs = runDirs(dir);
  assert.deepEqual(runs.map((y) => `${y.skill}/${y.task}/${y.arm}/${y.n}`), [
    'sort-lines/order-names/with/1', 'sort-lines/order-names/with/2', 'sort-lines/order-names/without/1', 'sort-lines/order-names/without/2',
    'tidy-notes/clean-notes/with/1', 'tidy-notes/clean-notes/with/2', 'tidy-notes/clean-notes/without/1', 'tidy-notes/clean-notes/without/2',
  ]);
  for (const y of runs) {
    assert.deepEqual(readdirSync(y.dir).sort(), RUN_FILES, y.dir);
    // Nothing of .claude in either arm: an empty .claude/skills/ would show the arm, and so would claude's own files.
    assert.ok(!existsSync(join(y.dir, 'files', '.claude')), `${y.dir}/files/.claude`);
    assert.doesNotMatch(readFileSync(join(y.dir, 'changes.diff'), 'utf8'), /\.claude|sort-lines|tidy-notes/);
    assert.ok(existsSync(join(y.dir, 'files', 'made.txt')));
  }
  const x = readJson(join(dir, 'experiment.json'));
  assert.equal(x.id, id);
  assert.deepEqual(x.passEnv, ['FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE']);
  assert.deepEqual(x.modelsReported, ['fake-model-1']);
  assert.equal(x.adapterVersion, '9.9.9 (Fake Claude)');
  assert.deepEqual(x.runFolders, []);
  assert.deepEqual(x.tasks.map((t) => t.status), ['done', 'done']);
  for (const { rec } of results(dir)) {
    assert.equal(rec.adapter, 'claude');
    assert.equal(rec.auth, 'api-key');
    assert.equal(rec.isolation, 'empty-home');
    assert.equal(rec.model, 'fake-model');
    assert.equal(rec.modelReported, 'fake-model-1');
    assert.equal(rec.skillStarted, rec.arm === 'with');
    assert.equal(rec.grade.score, rec.arm === 'with' ? 1 : 0.5);
  }
  const read = readExperiment(dir);
  assert.deepEqual(read.problems, []);
  assert.equal(read.runs.length, 8);
  // The fake's log: the with runs had their own skill installed and tracked at HEAD; the without runs had none.
  const logged = runLogs(s);
  assert.equal(logged.length, 8);
  for (const l of logged) {
    const task = runName(l).split(' ')[0];
    if (l.skill) {
      assert.equal(l.skill, task === 'order-names' ? 'sort-lines' : 'tidy-notes');
      assert.equal(l.tracked, true);
      assert.equal(l.argv.filter((a) => a === 'Bash(ls *)').length, 1, 'engine.json allowTools added once');
    } else assert.equal(l.tracked, false);
  }
  assert.equal(logged.filter((l) => l.skill).length, 4);
  assert.deepEqual(leftRoots(s), []);
  // The report.
  let rep = engine(s, ['report', dir]);
  assert.equal(rep.code, 0, rep.stderr);
  assert.ok(rep.stdout.includes(SEPARATOR));
  assert.equal(JSON.parse(rep.stdout.split(SEPARATOR)[1]).experiment.id, id);
  assert.match(rep.stdout, /## Skill `sort-lines`/);
  rep = engine(s, ['report', dir, '--write']);
  assert.equal(rep.code, 0, rep.stderr);
  assert.match(readFileSync(join(dir, 'REPORT.md'), 'utf8'), /^# Skills Bench experiment/);
  assert.equal(readJson(join(dir, 'summary.json')).format, 'skills-bench-engine-summary/1');
  // No environment value is stored: the placeholder key is in no file under the runs folder.
  for (const f of filesUnder(s.runs)) assert.ok(!readFileSync(f).includes(KEY), f);
  assert.ok(!r.stdout.includes(KEY) && !r.stderr.includes(KEY));
});

test('report exits 1 when the experiment cannot be read', T, () => {
  const s = sandbox();
  const r = engine(s, ['report', join(s.dir, 'nothing-here')]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /experiment\.json does not exist/);
});

test('a run whose claude is killed resolves with SIGKILL, and the engine records it and carries on', T, async () => {
  const s = sandbox();
  const { done } = startEngine(s, runArgs(s, '--task', 'order-names', '--n', '1', '--parallel', '1'), { FAKE_ENGINE_MODE: 'wait' });
  await until(() => runLogs(s).length === 1, 20000, 'the first run');
  const first = runLogs(s)[0];
  process.kill(first.pid, 'SIGKILL');
  await until(() => runLogs(s).length === 2, 20000, 'the second run');
  writeFileSync(join(runLogs(s)[1].cwd, 'go'), '');
  const end = await done;
  assert.equal(end.code, 0, end.stderr);
  const res = results(experimentDir(s));
  assert.equal(res.length, 2);
  const killed = res.find((y) => y.arm === (first.skill ? 'with' : 'without')).rec;
  assert.equal(killed.signal, 'SIGKILL');
  assert.equal(killed.finished, false);
  assert.equal(killed.chargedMicros, killed.hardStopMicros);
  assert.equal(killed.gradeError, NOT_FINISHED);
  assert.equal(res.find((y) => y.rec !== killed).rec.finished, true);
  assert.deepEqual(readExperiment(experimentDir(s)).problems, []);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  test(`${sig} of the engine kills every running run's process group before it exits`, T, async () => {
    const s = sandbox();
    const { child, done } = startEngine(s, runArgs(s, '--task', 'order-names', '--n', '1', '--parallel', '2'), { FAKE_ENGINE_MODE: 'wait' });
    await until(() => runLogs(s).length === 2, 20000, 'both runs');
    const pids = runLogs(s).map((l) => l.pid);
    child.kill(sig);
    const end = await done;
    assert.equal(end.code, 1, end.stderr);
    assert.match(end.stdout, new RegExp(`Stopped by ${sig}`));
    for (const pid of pids) assert.equal(alive(pid), false, `the fake ${pid} is gone`);
    const res = results(experimentDir(s));
    assert.equal(res.length, 2);
    for (const { rec } of res) {
      assert.equal(rec.aborted, true);
      assert.equal(rec.finished, false);
      assert.equal(rec.chargedMicros, rec.hardStopMicros);
    }
    assert.deepEqual(leftRoots(s), []);
    assert.deepEqual(readExperiment(experimentDir(s)).problems, []);
  });
}

test('a run stopped after its result line is recorded as not finished and aborted, at its real cost', T, async () => {
  const s = sandbox();
  const { child, done } = startEngine(s, runArgs(s, '--task', 'order-names', '--n', '1', '--parallel', '2'), { FAKE_ENGINE_MODE: 'linger' });
  await until(() => existsSync(s.runs) && runDirs(experimentDir(s)).filter((y) => {
    const f = join(y.dir, 'transcript.jsonl');
    return existsSync(f) && readFileSync(f, 'utf8').includes('"type":"result"');
  }).length === 2, 20000, 'both result lines');
  child.kill('SIGTERM');
  const end = await done;
  assert.equal(end.code, 1, end.stderr);
  const res = results(experimentDir(s));
  assert.equal(res.length, 2);
  for (const { rec } of res) {
    assert.equal(rec.aborted, true);
    assert.equal(rec.finished, false);
    assert.equal(rec.resultSubtype, 'success');
    assert.equal(rec.costMicros, 12346);
    assert.equal(rec.chargedMicros, 12346);
    assert.equal(rec.grade, null);
  }
  assert.deepEqual(readExperiment(experimentDir(s)).problems, []);
});

test('resume after the engine was killed: the interrupted run is recorded from its folder, the rest is run', T, async () => {
  const s = sandbox();
  const { child, done } = startEngine(s, runArgs(s, '--task', 'order-names', '--n', '1', '--parallel', '1'), { FAKE_ENGINE_MODE: 'wait' });
  await until(() => runLogs(s).length === 1, 20000, 'the first run');
  const fake = runLogs(s)[0];
  const arm = fake.skill ? 'with' : 'without';
  await until(() => existsSync(s.runs) && runDirs(experimentDir(s)).some((y) => {
    const f = join(y.dir, 'transcript.jsonl');
    return existsSync(f) && readFileSync(f, 'utf8').trim() !== '';
  }), 20000, 'the transcript');
  child.kill('SIGKILL');
  await done;
  process.kill(fake.pid, 'SIGKILL');
  await until(() => !alive(fake.pid), 10000, 'the fake to go');
  const dir = experimentDir(s);
  const [root] = readJson(join(dir, 'experiment.json')).runFolders;
  try {
    assert.ok(root && existsSync(root), 'the stopped engine left its run folder');
    const before = runLogs(s).length;
    // Another model is refused, and nothing runs.
    const other = engine(s, ['run', '--resume', dir, '--max-usd', '5', '--model', 'other-model']);
    assert.equal(other.code, 1);
    assert.match(other.stderr, /refused: this experiment has model fake-model/);
    assert.equal(runLogs(s).length, before);
    const r = engine(s, ['run', '--resume', dir, '--max-usd', '5']);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.includes(`remove it by hand: rm -rf ${root}`), r.stdout);
    assert.ok(existsSync(root), 'resume never deletes it');
    assert.equal(runLogs(s).length, before + 1, 'only the run that never started is run');
    for (const y of runDirs(dir)) assert.ok(existsSync(join(y.dir, 'result.json')), y.dir);
    const res = results(dir);
    assert.equal(res.length, 2);
    const stopped = res.find((y) => y.arm === arm).rec;
    assert.equal(stopped.finished, false);
    assert.equal(stopped.costMicros, null);
    assert.equal(stopped.seconds, null);
    assert.equal(stopped.chargedMicros, stopped.hardStopMicros);
    assert.equal(stopped.grade, null);
    assert.equal(stopped.gradeError, STOPPED);
    assert.equal(res.find((y) => y.arm !== arm).rec.finished, true);
    const read = readExperiment(dir);
    assert.deepEqual(read.problems, []);
    assert.equal(read.runs.length, 2);
    assert.equal(read.experiment.spentMicros, res.reduce((a, y) => a + y.rec.chargedMicros, 0));
    assert.deepEqual(read.experiment.tasks.map((t) => t.status), ['done']);
  } finally {
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

test('resume records a run folder with no transcript as not finished, and skips the runs that have a result', T, () => {
  const s = sandbox();
  assert.equal(engine(s, runArgs(s, '--task', 'order-names', '--n', '1')).code, 0);
  const dir = experimentDir(s);
  const [lost, kept] = runDirs(dir);
  const keptBefore = readFileSync(join(kept.dir, 'result.json'), 'utf8');
  rmSync(join(lost.dir, 'result.json'));
  rmSync(join(lost.dir, 'transcript.jsonl'));
  const before = runLogs(s).length;
  const r = engine(s, ['run', '--resume', dir, '--max-usd', '5']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(runLogs(s).length, before, 'nothing is run again');
  assert.equal(readFileSync(join(kept.dir, 'result.json'), 'utf8'), keptBefore);
  const rec = readJson(join(lost.dir, 'result.json'));
  assert.equal(rec.finished, false);
  assert.equal(rec.costMicros, null);
  assert.equal(rec.seconds, null);
  assert.equal(rec.chargedMicros, rec.hardStopMicros);
  assert.equal(rec.gradeError, STOPPED);
  assert.deepEqual(readExperiment(dir).problems, []);
});

test('every with run installs from the snapshot, so a shared git clone checked out at another commit cannot change it', T, () => {
  const s = sandbox();
  // One repository, two commits: sort-lines is in a/ at the first and gone at the second, where tidy-notes is in b/.
  // Both skills come from the same clone, so resolving tidy-notes checks it out at the second commit.
  const src = join(s.dir, 'src');
  const put = (rel, name) => {
    mkdirSync(join(src, rel), { recursive: true });
    writeFileSync(join(src, rel, 'SKILL.md'), readFileSync(join(FIX, 'skills', name, 'SKILL.md')));
  };
  git(s, s.dir, 'init', '-q', src);
  put('a', 'sort-lines');
  git(s, src, 'add', '-A');
  git(s, src, 'commit', '-q', '-m', 'Add a');
  const first = git(s, src, 'rev-parse', 'HEAD');
  rmSync(join(src, 'a'), { recursive: true });
  put('b', 'tidy-notes');
  git(s, src, 'add', '-A');
  git(s, src, 'commit', '-q', '-m', 'Swap a for b');
  const second = git(s, src, 'rev-parse', 'HEAD');
  const tasks = (name) => join(FIX, 'tasks', name);
  const registry = join(s.dir, 'registry.json');
  writeFileSync(registry, JSON.stringify({ format: 'skills-bench-registry/1', skills: [
    { name: 'sort-lines', from: { git: src, commit: first, path: 'a' }, tasks: tasks('sort-lines') },
    { name: 'tidy-notes', from: { git: src, commit: second, path: 'b' }, tasks: tasks('tidy-notes') },
  ] }));
  const settings = writeSettings(s, { registry });
  const r = engine(s, ['run', '--settings', settings, '--model', 'fake-model', '--auth', 'api-key', '--runs', s.runs, '--max-usd', '5',
    '--n', '1', '--pass-env', 'FAKE_ENGINE_LOG']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const dir = experimentDir(s);
  const x = readJson(join(dir, 'experiment.json'));
  assert.deepEqual(x.tasks.map((t) => t.status), ['done', 'done']);
  assert.equal(x.skills['sort-lines'].source, `${src} at ${first} path a`);
  assert.deepEqual(runLogs(s).filter((l) => l.skill).map((l) => `${l.skill} ${l.tracked}`).sort(), ['sort-lines true', 'tidy-notes true']);
  assert.deepEqual(readExperiment(dir).problems, []);
});

/** A registry of sort-lines (from `from`) and, when given, tidy-notes (from `other`), with settings that use it. */
function registryOf(s, from, other = null) {
  const registry = join(s.dir, `registry-${readdirSync(s.dir).length}.json`);
  const skills = [{ name: 'sort-lines', from, tasks: join(FIX, 'tasks', 'sort-lines') }];
  if (other) skills.push({ name: 'tidy-notes', from: other, tasks: join(FIX, 'tasks', 'tidy-notes') });
  writeFileSync(registry, JSON.stringify({ format: 'skills-bench-registry/1', skills }));
  return writeSettings(s, { registry });
}
const runWith = (s, settings) => engine(s, ['run', '--settings', settings, '--model', 'fake-model', '--auth', 'api-key', '--runs', s.runs,
  '--max-usd', '5', '--n', '1', '--pass-env', 'FAKE_ENGINE_LOG']);

test('a skill that cannot be resolved, or whose folder holds a link, is refused before anything is written', T, () => {
  const s = sandbox();
  const linked = join(s.dir, 'linked');
  cpSync(join(FIX, 'skills', 'sort-lines'), linked, { recursive: true });
  symlinkSync('SKILL.md', join(linked, 'again.md'));
  for (const [from, re] of [
    [{ folder: join(s.dir, 'no-such-folder') }, /no-such-folder is not a folder/],
    [{ folder: join(FIX, 'skills', 'tidy-notes') }, /names the skill "tidy-notes", not sort-lines/],
    [{ folder: linked }, /holds a link \(again\.md\)/],
  ]) {
    const r = runWith(s, registryOf(s, from));
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.match(r.stderr, re);
    assert.ok(!existsSync(s.runs), 'nothing is written under --runs');
    assert.equal(runLogs(s).length, 0, 'no run started');
  }
});

test('a git source that cannot be resolved once the folder exists stops the experiment before any run starts', T, () => {
  const s = sandbox();
  const src = join(s.dir, 'src');
  git(s, s.dir, 'init', '-q', src);
  writeFileSync(join(src, 'x.txt'), 'x\n');
  git(s, src, 'add', '-A');
  git(s, src, 'commit', '-q', '-m', 'One file');
  const r = runWith(s, registryOf(s, { folder: join(FIX, 'skills', 'sort-lines') }, { git: src, commit: '0'.repeat(40), path: 'b' }));
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /tidy-notes: .*not in that repository/);
  assert.equal(runLogs(s).length, 0, 'no run started');
  const x = readJson(join(experimentDir(s), 'experiment.json'));
  assert.deepEqual(x.tasks.map((t) => t.status), ['planned', 'failed']);
  assert.equal(x.skills['tidy-notes'].source, null);
});
