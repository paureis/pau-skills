// Q47 Skills Bench design directions (apps/skills-bench/design/): the generated sample data is what build-data.mjs
// makes, has the engine summary's shape and the pilot's numbers, and the prototypes load nothing from the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT } from './helpers.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';

const DESIGN = join(ROOT, 'apps', 'skills-bench', 'design');
const PILOT = join(ROOT, 'apps', 'skills-bench', 'results', '2026-11-28-5fd5');
const FIXTURE = join(ROOT, 'tests', 'fixtures', 'skills-bench', 'engine', 'runs', '2026-11-29');

/** Runs the classic scripts in a fresh context with a bare window, as a page would, and returns that window. */
function runScripts(files) {
  const ctx = vm.createContext({ window: {} });
  for (const f of files) vm.runInContext(readFileSync(f, 'utf8'), ctx, { filename: f });
  return ctx.window;
}
const dataFiles = () => readdirSync(join(DESIGN, 'data')).filter((f) => f.endsWith('.js')).sort().map((f) => join(DESIGN, 'data', f));
// Through JSON, so its arrays and objects belong to this realm and deepEqual compares only their values.
const bench = () => JSON.parse(JSON.stringify(runScripts(dataFiles()).BENCH));
const keys = (o) => Object.keys(o).sort();
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));

test('a. the committed data is what build-data.mjs makes', () => {
  const r = spawnSync(process.execPath, [join(DESIGN, 'build-data.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, `build-data.mjs --check failed:\n${r.stdout}${r.stderr}`);
});

test('b. the sample summary has the fields of the engine summary', () => {
  const s = bench().summary;
  const f = summarizeExperiment(readExperiment(FIXTURE));
  assert.deepEqual(keys(s), keys(f), 'top level');
  assert.deepEqual(keys(s.experiment), keys(f.experiment), 'experiment');
  assert.deepEqual(keys(s.skills), keys(f.skills), 'skill names');
  for (const name of keys(s.skills)) {
    const k = s.skills[name];
    const fk = f.skills[name];
    assert.deepEqual(keys(k), keys(fk), `skills.${name}`);
    assert.ok(k.tasks.length > 0, `${name} has tasks`);
    for (const [i, t] of k.tasks.entries()) {
      const ft = fk.tasks[0];
      assert.deepEqual(keys(t), keys(ft), `${name} tasks[${i}]`);
      for (const arm of ['with', 'without']) assert.deepEqual(keys(t.arms[arm]), keys(ft.arms[arm]), `${name} tasks[${i}].arms.${arm}`);
      assert.deepEqual(keys(t.score), keys(ft.score), `${name} tasks[${i}].score`);
      assert.deepEqual(keys(t.pass), keys(ft.pass), `${name} tasks[${i}].pass`);
    }
    assert.deepEqual(keys(k.paired.score), keys(fk.paired.score), `${name} paired.score`);
    assert.deepEqual(keys(k.byDifficulty), keys(fk.byDifficulty), `${name} byDifficulty`);
    for (const d of keys(k.byDifficulty)) {
      const p = k.byDifficulty[d].score;
      const without = (o) => keys(o).filter((x) => x !== 'welch');
      assert.deepEqual(without(p), without(fk.byDifficulty[d].score), `${name} byDifficulty.${d}.score`);
      assert.equal(Object.hasOwn(p, 'welch'), p.k === 1, `${name} byDifficulty.${d}.score has welch exactly when k is 1`);
    }
    assert.deepEqual(keys(k.startRate), keys(fk.startRate), `${name} startRate`);
    assert.deepEqual(keys(k.plan), keys(fk.plan), `${name} plan`);
  }
});

test("c. the sample numbers are the pilot round's", () => {
  const s = bench().summary;
  const round = readJson(join(PILOT, 'round.json'));
  assert.equal(s.experiment.spentMicros, round.spentMicros);
  assert.equal(s.experiment.capMicros, round.capMicros);
  assert.equal(s.experiment.model, round.model);
  let compared = 0;
  for (const t of round.tasks) {
    const task = s.skills[t.skill].tasks.find((x) => x.task === t.task);
    assert.ok(task, `${t.skill}/${t.task} is in the summary`);
    for (const arm of ['with', 'without']) {
      const dir = join(PILOT, t.skill, t.task, arm);
      const ns = readdirSync(dir).filter((n) => /^\d+$/.test(n)).sort((a, b) => Number(a) - Number(b));
      const scores = ns.map((n) => readJson(join(dir, n, 'result.json')).grade).filter((g) => g !== null).map((g) => g.score);
      assert.ok(scores.length > 0, `${t.skill}/${t.task}/${arm} has graded runs`);
      assert.deepEqual(task.arms[arm].scores, scores, `${t.skill}/${t.task}/${arm} scores`);
      compared += 1;
    }
    assert.deepEqual(keys(task.arms), ['with', 'without'], `${t.skill}/${t.task} has no control arm`);
  }
  assert.equal(compared, 2 * round.tasks.length);
  const text = dataFiles().map((f) => readFileSync(f, 'utf8')).join('\n');
  assert.doesNotMatch(text, /"(broken|empty)"/, 'no control arm appears in the data');
});
