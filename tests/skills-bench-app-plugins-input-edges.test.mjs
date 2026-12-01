// The exporter input at its edges (apps/skills-bench/app/server/plugin-data.mjs, exportInput): a skill or task name
// the engine reads but the registry NAME refuses is left out of an experiment scope and named in omitted (and in the
// export's skipped), a file under files/ that the path rules refuse is left out and counted, the diff counts toward
// the total cap, and a pilot round gives no text, diff or files even when its folder holds them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { pluginSandbox, startWith, send, json, enableDemo } from './fixtures/skills-bench/app/plugin-helpers.mjs';
import { exportInput, INPUT_LIMITS } from '../apps/skills-bench/app/server/plugin-data.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';

const ctxOf = (s, results = s.results) => ({ runs: s.runs, results, settings: null, running: () => false });
const ALL = { experiment: '2026-11-29', skill: null, task: null };
const TASK = { experiment: '2026-11-29', skill: 'tdd', task: 'parse-dates' };

/** Renames a skill ("tdd") or a task ("bug-fix/null-config") of the sandbox experiment everywhere the engine reads it. */
function rename(s, from, to) {
  const dir = join(s.runs, '2026-11-29');
  const [skill, task] = from.split('/');
  const [toSkill, toTask] = to.split('/');
  const xFile = join(dir, 'experiment.json');
  const x = JSON.parse(readFileSync(xFile, 'utf8'));
  if (!task) x.skills = Object.fromEntries(Object.entries(x.skills).map(([k, v]) => [k === skill ? toSkill : k, v]));
  x.tasks = x.tasks.map((t) => (t.skill === skill && (!task || t.task === task) ? { ...t, skill: toSkill, task: toTask ?? t.task } : t));
  writeFileSync(xFile, JSON.stringify(x, null, 2));
  const neu = task ? join(dir, toSkill, toTask) : join(dir, toSkill);
  renameSync(task ? join(dir, skill, task) : join(dir, skill), neu);
  for (const f of readdirSync(neu, { recursive: true }).filter((p) => p.endsWith('result.json'))) {
    const p = join(neu, f);
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')), skill: toSkill, ...(task ? { task: toTask } : {}) }, null, 2));
  }
}

/** A sandbox whose tdd/parse-dates/with/1 run kept a 16-byte diff and three text files and a binary one. */
function withFiles() {
  const s = pluginSandbox();
  const run = join(s.runs, '2026-11-29', 'tdd', 'parse-dates', 'with', '1');
  writeFileSync(join(run, 'changes.diff'), '--- a/x\n+++ b/x\n');
  mkdirSync(join(run, 'files', 'src'), { recursive: true });
  writeFileSync(join(run, 'files', 'a.txt'), 'alpha');
  writeFileSync(join(run, 'files', 'src', 'b.js'), 'beta');
  writeFileSync(join(run, 'files', 'c.txt'), 'gamma');
  writeFileSync(join(run, 'files', 'bin.dat'), Buffer.from([1, 0, 2]));
  return { s, run };
}

test('A5: in an experiment scope, a skill or task the engine reads but NAME refuses is left out and named in omitted', () => {
  const s = pluginSandbox();
  rename(s, 'tdd', 'T.dd');
  rename(s, 'bug-fix/null-config', 'bug-fix/Null_config');
  const read = readExperiment(join(s.runs, '2026-11-29'));
  assert.deepEqual(read.problems, [], 'control: the engine reads it');
  assert.equal(read.runs.length, 36);
  const input = exportInput(ctxOf(s), ALL);
  assert.deepEqual(input.skills.map((k) => k.name), ['bug-fix']);
  assert.deepEqual(input.skills[0].tasks.map((t) => t.task), ['off-by-one']);
  assert.equal(input.omitted.length, 2, input.omitted.join('\n'));
  assert.match(input.omitted[0], /^skill "T\.dd": left out/);
  assert.match(input.omitted[1], /^task "bug-fix\/Null_config": left out/);
  assert.deepEqual(exportInput(ctxOf(pluginSandbox()), ALL).omitted, [], 'control: none left out');
  assert.throws(() => exportInput(ctxOf(s), { experiment: '2026-11-29', skill: 'T.dd', task: 'parse-dates' }), (e) => e.status === 400 && /^skill: /.test(e.message));
});

test('A5 through the route: 200 with bug-fix only and skipped naming T.dd; a copy of a left-out skill is a 500', { timeout: 60000 }, async () => {
  const s = pluginSandbox();
  rename(s, 'tdd', 'T.dd');
  const app = await startWith(s);
  await enableDemo(app, s.vault);
  globalThis.demoExport.mode = null;
  const r = await send(app, '/api/plugins/demo-export/export', { experiment: '2026-11-29' });
  assert.equal(r.status, 200, r.body);
  const out = json(r);
  assert.ok(out.files.some((f) => f.startsWith('notes/bug-fix/')), 'control: bug-fix was exported');
  assert.ok(out.files.every((f) => !/T\.dd|tdd/.test(f)), out.files.join(' '));
  assert.match(out.skipped[0], /^skill "T\.dd": left out/);
  assert.equal(out.skipped.at(-1), 'demo: nothing left out');
  globalThis.demoExport.mode = 'copy-left-out';
  const bad = await send(app, '/api/plugins/demo-export/export', { experiment: '2026-11-29' });
  globalThis.demoExport.mode = null;
  assert.equal(bad.status, 500, bad.body);
  assert.match(json(bad).error, /^plugin demo-export: files\[\d+\]\.copy: /);
});

test('a file under files/ that the path rules refuse is left out and counted, never a 400 for the whole input', () => {
  const { s, run } = withFiles();
  writeFileSync(join(run, 'files', 'a\\b.txt'), 'odd');
  const r = exportInput(ctxOf(s), TASK).skills[0].tasks[0].runs[0];
  assert.deepEqual(r.files.map((f) => f.path), ['a.txt', 'bin.dat', 'c.txt', 'src/b.js']);
  assert.equal(r.filesOmitted, 1);
});

test('the diff counts toward the total cap: with only the diff under it, every text file is left out', () => {
  const { s } = withFiles();
  const input = exportInput(ctxOf(s), TASK, { ...INPUT_LIMITS, total: 18 });
  const r = input.skills[0].tasks[0].runs[0];
  assert.equal(r.diff.text.length, 16, 'control: the diff is 16 bytes');
  assert.deepEqual(r.files.map((f) => f.path), ['bin.dat']);
  assert.equal(r.filesOmitted, 3);
  assert.equal(input.truncated, true);
});

test('a pilot round whose folder holds a transcript, a diff and files still gives none of them', () => {
  const s = pluginSandbox();
  const results = join(s.dir, 'pilot-results');
  cpSync(repo('apps', 'skills-bench', 'results', '2026-11-28-5fd5'), join(results, '2026-11-28-5fd5'), { recursive: true });
  const scope = { experiment: 'pilot-2026-11-28-5fd5', skill: 'tdd', task: 'booking-cancel' };
  const runs = exportInput(ctxOf(s, results), scope).skills[0].tasks[0].runs;
  assert.ok(runs.length > 0);
  for (const r of runs) {
    const dir = join(results, '2026-11-28-5fd5', 'tdd', 'booking-cancel', r.arm, String(r.n));
    mkdirSync(join(dir, 'files'), { recursive: true });
    writeFileSync(join(dir, 'transcript.jsonl'), `${JSON.stringify({ type: 'result', result: 'kept' })}\n`);
    writeFileSync(join(dir, 'changes.diff'), '+x\n');
    writeFileSync(join(dir, 'files', 'a.txt'), 'a');
  }
  for (const r of exportInput(ctxOf(s, results), scope).skills[0].tasks[0].runs) {
    assert.deepEqual([r.finalText, r.hasTranscript, r.diff, r.files, r.filesOmitted], [null, false, null, [], 0]);
  }
});
