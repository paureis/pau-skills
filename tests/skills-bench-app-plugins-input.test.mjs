// The exporter input (apps/skills-bench/app/server/plugin-data.mjs, exportInput): skills in code-unit order (the
// fixture lists tdd before bug-fix), a task scope with one skill and one task but that skill's whole summary, no pooled
// money in the facts, records without the page's keys, a run's transcript, diff and files with the 200-file cap,
// the 1 MB cap, binary files and the total cap, the prompt from the recorded registry, and a pilot round with nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { fixtureRegistry } from './fixtures/skills-bench/app/helpers.mjs';
import { pluginSandbox, copyExperiment, startWith, send, enableDemo } from './fixtures/skills-bench/app/plugin-helpers.mjs';
import { exportInput, INPUT_LIMITS } from '../apps/skills-bench/app/server/plugin-data.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';

const ctxOf = (s, results = s.results) => ({ runs: s.runs, results, settings: null, running: () => false });
const SUMMARY = summarizeExperiment(readExperiment(repo('tests', 'fixtures', 'skills-bench', 'engine', 'runs', '2026-11-29')));

/** A sandbox whose tdd/parse-dates/with/1 run kept a transcript, a diff and four files (one binary, one over 1 MB). */
function withOutput() {
  const s = pluginSandbox();
  const run = join(s.runs, '2026-11-29', 'tdd', 'parse-dates', 'with', '1');
  writeFileSync(join(run, 'transcript.jsonl'), `${JSON.stringify({ type: 'result', result: 'All done.' })}\n`);
  writeFileSync(join(run, 'changes.diff'), '--- a/x\n+++ b/x\n');
  mkdirSync(join(run, 'files', 'src'), { recursive: true });
  writeFileSync(join(run, 'files', 'a.txt'), 'alpha');
  writeFileSync(join(run, 'files', 'src', 'b.js'), 'beta');
  writeFileSync(join(run, 'files', 'bin.dat'), Buffer.from([1, 0, 2]));
  writeFileSync(join(run, 'files', 'big.txt'), 'x'.repeat(1024 * 1024 + 10));
  return s;
}

test('the whole experiment: skills in code-unit order, the input shape, facts without pooled money', () => {
  assert.deepEqual(Object.keys(SUMMARY.skills), ['tdd', 'bug-fix'], 'control: the fixture is out of order');
  const s = pluginSandbox();
  const input = exportInput(ctxOf(s), { experiment: '2026-11-29', skill: null, task: null });
  assert.equal(input.contract, 'skills-bench-plugin/1');
  assert.deepEqual(input.scope, { experiment: '2026-11-29', skill: null, task: null });
  assert.deepEqual(input.skills.map((k) => k.name), ['bug-fix', 'tdd']);
  assert.deepEqual(input.experiment.id, '2026-11-29');
  assert.deepEqual(input.experiment.kind, 'engine');
  assert.deepEqual(input.experiment.notes, []);
  for (const k of ['spentMicros', 'estimateMicros', 'capMicros']) assert.equal(Object.hasOwn(input.experiment.facts, k), false, k);
  assert.equal(input.experiment.facts.model, SUMMARY.experiment.model);
  assert.equal(input.truncated, false);
  const tdd = input.skills[1];
  assert.deepEqual(tdd.summary, SUMMARY.skills.tdd);
  assert.deepEqual(tdd.tasks.map((t) => t.task), SUMMARY.skills.tdd.tasks.map((t) => t.task), 'tasks in summary order');
  const run = tdd.tasks[0].runs[0];
  assert.deepEqual(Object.keys(run), ['arm', 'n', 'record', 'finalText', 'finalTextTruncated', 'hasTranscript', 'diff', 'files', 'filesOmitted']);
  for (const k of ['finalText', 'truncated', 'hasDiff', 'hasFiles']) assert.equal(Object.hasOwn(run.record, k), false, k);
  assert.equal(run.record.skill, 'tdd');
  assert.deepEqual(tdd.tasks[0].runs.map((r) => `${r.arm}${r.n}`), ['with1', 'with2', 'with3', 'without1', 'without2', 'without3']);
  assert.equal(tdd.tasks[0].prompt, null, 'the fixture names no registry');
});

test('a task scope holds that one skill and task, with the skill\'s whole summary', () => {
  const s = pluginSandbox();
  const input = exportInput(ctxOf(s), { experiment: '2026-11-29', skill: 'tdd', task: 'slugify' });
  assert.deepEqual(input.skills.map((k) => k.name), ['tdd']);
  assert.deepEqual(input.skills[0].tasks.map((t) => t.task), ['slugify']);
  assert.deepEqual(input.skills[0].summary, SUMMARY.skills.tdd, 'all its tasks, paired, by difficulty and start rate');
  assert.ok(SUMMARY.skills.tdd.tasks.length > 1);
  assert.throws(() => exportInput(ctxOf(s), { experiment: '2026-11-29', skill: 'tdd', task: 'off-by-one' }), /not a task of this experiment/);
});

test('a run with output: final text, transcript, diff and files with the 1 MB cap and binary detection', () => {
  const s = withOutput();
  const input = exportInput(ctxOf(s), { experiment: '2026-11-29', skill: 'tdd', task: 'parse-dates' });
  const [run, other] = input.skills[0].tasks[0].runs;
  assert.deepEqual([run.finalText, run.finalTextTruncated, run.hasTranscript], ['All done.', false, true]);
  assert.deepEqual(run.diff, { text: '--- a/x\n+++ b/x\n', truncated: false });
  assert.deepEqual(run.files.map((f) => f.path), ['a.txt', 'big.txt', 'bin.dat', 'src/b.js']);
  assert.deepEqual(run.files[0], { path: 'a.txt', text: 'alpha', binary: false, truncated: false });
  assert.equal(run.files[1].text.length, 1024 * 1024);
  assert.equal(run.files[1].truncated, true);
  assert.deepEqual(run.files[2], { path: 'bin.dat', text: null, binary: true, truncated: false });
  assert.equal(run.filesOmitted, 0);
  assert.deepEqual([other.hasTranscript, other.diff, other.files, other.finalText], [false, null, [], null], 'control: a run with nothing');
});

test('the file cap leaves files out and counts them; the total cap leaves files out and sets truncated', () => {
  const s = withOutput();
  const scope = { experiment: '2026-11-29', skill: 'tdd', task: 'parse-dates' };
  assert.equal(INPUT_LIMITS.files, 200);
  assert.equal(INPUT_LIMITS.total, 256 * 1024 * 1024);
  const capped = exportInput(ctxOf(s), scope, { ...INPUT_LIMITS, files: 2 });
  assert.deepEqual(capped.skills[0].tasks[0].runs[0].files.map((f) => f.path), ['a.txt', 'big.txt']);
  assert.equal(capped.skills[0].tasks[0].runs[0].filesOmitted, 2);
  assert.equal(capped.truncated, false);
  const small = exportInput(ctxOf(s), scope, { ...INPUT_LIMITS, total: 100 });
  const run = small.skills[0].tasks[0].runs[0];
  assert.deepEqual(run.files.map((f) => f.path), ['a.txt', 'bin.dat', 'src/b.js']);
  assert.equal(run.filesOmitted, 1);
  assert.equal(small.truncated, true);
});

test('the prompt comes from the registry the experiment recorded', () => {
  const s = pluginSandbox();
  const settings = fixtureRegistry(s);
  const registry = JSON.parse(readFileSync(settings, 'utf8')).registry;
  copyExperiment(s, '2026-11-30', { patch: (x) => ({ ...x, registry }) });
  const input = exportInput(ctxOf(s), { experiment: '2026-11-30', skill: 'tdd', task: 'parse-dates' });
  const want = readFileSync(repo('tests', 'fixtures', 'skills-bench', 'app', 'tasks', 'tdd', 'parse-dates', 'prompt.txt'), 'utf8');
  assert.equal(input.skills[0].tasks[0].prompt.trim(), want.trim());
});

test('a pilot round: notes, no text, no transcript, no diff and no files', () => {
  const s = pluginSandbox();
  const input = exportInput(ctxOf(s, repo('apps', 'skills-bench', 'results')), { experiment: 'pilot-2026-11-28-5fd5', skill: null, task: null });
  assert.equal(input.experiment.kind, 'pilot');
  assert.ok(input.experiment.notes.length > 0);
  assert.deepEqual(input.skills.map((k) => k.name), ['bug-fix', 'tdd']);
  for (const k of input.skills) for (const t of k.tasks) for (const r of t.runs) {
    assert.deepEqual([r.finalText, r.hasTranscript, r.diff, r.files, r.filesOmitted], [null, false, null, [], 0]);
  }
});

test('through the route, a task scope gives the exporter one skill', { timeout: 60000 }, async () => {
  const s = pluginSandbox();
  const app = await startWith(s);
  await enableDemo(app, s.vault);
  globalThis.demoExport.mode = null;
  const r = await send(app, '/api/plugins/demo-export/export', { experiment: '2026-11-29', skill: 'bug-fix', task: 'off-by-one' });
  assert.equal(r.status, 200, r.body);
  const input = globalThis.demoExport.calls.at(-1);
  assert.deepEqual(input.scope, { experiment: '2026-11-29', skill: 'bug-fix', task: 'off-by-one' });
  assert.deepEqual(input.skills.map((k) => k.name), ['bug-fix']);
  assert.deepEqual(input.skills[0].tasks.map((t) => t.task), ['off-by-one']);
});
