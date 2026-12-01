// The Skills Bench app's read API (apps/skills-bench/app/server/data.mjs, api.mjs, files.mjs): skills in name order
// by code unit with each one's last result from the newest experiment that holds it, the experiments list (an
// unreadable folder included), the summary as summarizeExperiment gives it, a task's runs, diff and files, and the
// plan, whose numbers and refusal are the engine's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appSandbox, start, get, send, json, copyExperiment, fixtureRegistry } from './fixtures/skills-bench/app/helpers.mjs';
import { repo } from './helpers.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';
import { usd } from '../apps/skills-bench/engine/plan.mjs';

const T = { timeout: 60000 };
const GIT = { git: 'https://example.com/bench/skills.git', commit: 'a'.repeat(40), path: 'tdd' };

/**
 * A sandbox with the fixture experiment as 2026-11-29 and a newer one, 2026-01-01 (its name sorts first, its start is
 * later), that holds tdd only; an unreadable folder 2026-02-02; and a registry written out of name order.
 */
async function setup() {
  const s = appSandbox();
  copyExperiment(s, '2026-11-29');
  const newer = copyExperiment(s, '2026-01-01', {
    patch: (x) => ({ ...x, startedAt: '2026-12-01T09:00:00Z', model: 'newer-model', skills: { tdd: x.skills.tdd }, tasks: x.tasks.filter((t) => t.skill === 'tdd') }),
  });
  rmSync(join(newer, 'bug-fix'), { recursive: true });
  mkdirSync(join(s.runs, '2026-02-02'));
  writeFileSync(join(s.runs, '2026-02-02', 'experiment.json'), '{ not json');
  const settings = fixtureRegistry(s, ['tdd', 'alpha-notes', 'bug-fix'], { tdd: GIT });
  const app = await start(s, { settings });
  return { s, app, settings, newer };
}

test('skills come in name order by code unit from a registry written out of order, each with its source and tasks', T, async () => {
  const { app } = await setup();
  try {
    const r = json(await get(app, '/api/skills'));
    assert.deepEqual(r.problems, []);
    assert.deepEqual(r.skills.map((k) => k.name), ['alpha-notes', 'bug-fix', 'tdd']);
    const tdd = r.skills.find((k) => k.name === 'tdd');
    assert.equal(tdd.source, `git ${GIT.git} at ${GIT.commit} path tdd`);
    assert.match(r.skills[0].source, /^folder .*alpha-notes$/);
    assert.deepEqual(tdd.tasks.map((t) => [t.id, t.difficulty, t.priceMicros]), [['parse-dates', 'simple', 150000], ['slugify', 'medium', 350000]]);
    assert.equal(tdd.tasks[0].summary, 'Add parseDate(text) to src/dates.js for dates written as 2026-11-29.');
  } finally {
    await app.close();
  }
});

test('last comes from the newest experiment by start time that holds the skill, from that skill alone', T, async () => {
  const { app, s, newer } = await setup();
  try {
    const r = json(await get(app, '/api/skills'));
    const by = Object.fromEntries(r.skills.map((k) => [k.name, k]));
    const sumNew = summarizeExperiment(readExperiment(newer));
    const sumOld = summarizeExperiment(readExperiment(join(s.runs, '2026-11-29')));
    assert.deepEqual(by.tdd.last, { experiment: '2026-01-01', startedAt: '2026-12-01T09:00:00Z', adapter: 'claude', paired: sumNew.skills.tdd.paired.score, startRate: sumNew.skills.tdd.startRate });
    // bug-fix is not in the newer experiment: its last is the older one's.
    assert.deepEqual(by['bug-fix'].last, { experiment: '2026-11-29', startedAt: '2026-11-29T09:00:00Z', adapter: 'claude', paired: sumOld.skills['bug-fix'].paired.score, startRate: sumOld.skills['bug-fix'].startRate });
    assert.equal(by['alpha-notes'].last, null);
    const t = sumNew.skills.tdd.tasks.find((x) => x.task === 'parse-dates');
    assert.deepEqual(by.tdd.tasks[0].last, { experiment: '2026-01-01', score: t.score, pass: t.pass, withMeanScore: t.arms.with.meanScore, withoutMeanScore: t.arms.without.meanScore });
    const b = sumOld.skills['bug-fix'].tasks.find((x) => x.task === 'off-by-one');
    assert.deepEqual(by['bug-fix'].tasks[0].last, { experiment: '2026-11-29', score: b.score, pass: b.pass, withMeanScore: b.arms.with.meanScore, withoutMeanScore: b.arms.without.meanScore });
    assert.equal(by['alpha-notes'].tasks[0].last, null);
    // No field anywhere holds two skill names.
    for (const k of r.skills) {
      const others = r.skills.map((y) => y.name).filter((n) => n !== k.name);
      for (const n of others) assert.ok(!JSON.stringify(k).includes(`"${n}"`), `${k.name} holds ${n}`);
    }
    assert.equal(json(await get(app, '/api/session')).recordedModel, 'newer-model');
  } finally {
    await app.close();
  }
});

test('the experiments list is newest first and lists an unreadable folder with readError', T, async () => {
  const { app } = await setup();
  try {
    const list = json(await get(app, '/api/experiments')).experiments;
    assert.deepEqual(list.map((x) => x.id), ['2026-01-01', '2026-11-29', '2026-02-02']);
    const bad = list.find((x) => x.id === '2026-02-02');
    assert.match(bad.readError, /not readable JSON/);
    const old = list.find((x) => x.id === '2026-11-29');
    assert.equal(old.readError, null);
    assert.deepEqual(old.skills, ['bug-fix', 'tdd']);
    assert.equal(old.kind, 'engine');
    assert.equal(old.runs, 36);
    assert.equal(old.spentMicros, 5600001);
    assert.equal(old.running, false);
    assert.equal((await get(app, '/api/experiments/2026-02-02')).status, 400);
    assert.equal((await get(app, '/api/experiments/2026-04-04')).status, 404);
  } finally {
    await app.close();
  }
});

test('an experiment summary is exactly summarizeExperiment(readExperiment(dir))', T, async () => {
  const { app, s } = await setup();
  try {
    const d = json(await get(app, '/api/experiments/2026-11-29'));
    assert.deepEqual(d.summary, summarizeExperiment(readExperiment(join(s.runs, '2026-11-29'))));
    assert.equal(d.summary.experiment.id, '2026-11-29');
    assert.equal(d.kind, 'engine');
    assert.deepEqual(d.notes, []);
    assert.deepEqual(d.problems, d.summary.problems);
  } finally {
    await app.close();
  }
});

test('a task: its registry facts, and its runs with then without in n order, with the final text, diff and files', T, async () => {
  const { app, s } = await setup();
  try {
    assert.deepEqual(json(await get(app, '/api/tasks/bug-fix/off-by-one')), {
      skill: 'bug-fix', task: 'off-by-one', difficulty: 'simple', summary: 'The last page of a list is missing; find the cause and fix it.',
      prompt: 'The last page of a list is missing when the count is not a multiple of the page size. Find the cause and fix it.', startFiles: ['src/pages.js'],
    });
    assert.equal((await get(app, '/api/tasks/bug-fix/parse-dates')).status, 404);
    const run = join(s.runs, '2026-11-29', 'bug-fix', 'off-by-one', 'without', '2');
    const long = 'x'.repeat(20_005);
    writeFileSync(join(run, 'transcript.jsonl'), `${JSON.stringify({ type: 'result', result: 'First.' })}\nnot json\n${JSON.stringify({ type: 'result', result: long })}\n`);
    writeFileSync(join(run, 'changes.diff'), `--- a/made.txt\n+++ b/made.txt\n${'+y\n'.repeat(400_000)}`);
    mkdirSync(join(run, 'files', 'src'), { recursive: true });
    writeFileSync(join(run, 'files', 'src', 'pages.js'), 'one\n');
    writeFileSync(join(run, 'files', 'b.txt'), 'two\n');
    writeFileSync(join(run, 'files', 'Z.txt'), 'three\n');
    writeFileSync(join(run, 'files', 'bin.dat'), Buffer.from([1, 0, 2]));
    const runs = json(await get(app, '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs')).runs;
    assert.deepEqual(runs.map((r) => `${r.arm} ${r.n}`), ['with 1', 'with 2', 'with 3', 'without 1', 'without 2', 'without 3']);
    const mine = runs.find((r) => r.arm === 'without' && r.n === 2);
    assert.equal(mine.finalText, long.slice(0, 20_000));
    assert.equal(mine.truncated, true);
    assert.equal(mine.hasDiff, true);
    assert.equal(mine.hasFiles, true);
    assert.equal(runs[0].finalText, null);
    assert.equal(runs[0].hasDiff, false);
    const rec = JSON.parse(readFileSync(join(s.runs, '2026-11-29', 'bug-fix', 'off-by-one', 'with', '1', 'result.json'), 'utf8'));
    assert.deepEqual(runs[0], { ...rec, finalText: null, truncated: false, hasDiff: false, hasFiles: false }, 'the result.json record');
    const base = '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs/without/2';
    const diff = await get(app, `${base}/diff`);
    assert.equal(diff.status, 200);
    assert.match(diff.headers['content-type'], /^text\/plain/);
    assert.equal(diff.headers['x-bench-truncated'], '1');
    assert.equal(Buffer.byteLength(diff.body), 1024 * 1024);
    assert.equal((await get(app, '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs/with/1/diff')).status, 404);
    assert.deepEqual(json(await get(app, `${base}/files`)).files, ['Z.txt', 'b.txt', 'bin.dat', 'src/pages.js']);
    const f = await get(app, `${base}/files/src/pages.js`);
    assert.equal(f.body, 'one\n');
    assert.equal(f.headers['x-bench-truncated'], undefined);
    assert.equal((await get(app, `${base}/files/bin.dat`)).status, 415);
    assert.equal((await get(app, `${base}/files/none.txt`)).status, 404);
    assert.equal((await get(app, '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs/with/9/files')).status, 404);
  } finally {
    await app.close();
  }
});

/** The engine's own plan of the same selection, as { estimate, runs, pairs, hardStops, refused }. */
function enginePlan(settings, args) {
  const r = spawnSync(process.execPath, [repo('apps', 'skills-bench', 'engine.mjs'), 'plan', '--settings', settings, '--model', 'm', ...args], { encoding: 'utf8' });
  const line = (name) => new RegExp(`^${name}: (.*)$`, 'm').exec(r.stdout)?.[1];
  const hardStops = [...r.stdout.matchAll(/^\S+\/(\S+)\s+\S+\s+\d+\s+\d+\s+\S+\s+(\S+)\s+\S+$/gm)].map((m) => [m[1], m[2]]);
  return { code: r.status, estimate: line('Estimate'), runs: line('Runs'), pairs: line('Pairs'), hardStops, refused: /^refused: (.*)$/m.exec(r.stderr)?.[1] ?? null };
}

test("the plan's numbers and its refusal are the engine's own", T, async () => {
  const { app, settings } = await setup();
  try {
    const body = { skill: 'tdd', tasks: ['parse-dates', 'slugify'], n: 3, capUsd: '100' };
    const p = json(await send(app, '/api/plan', body));
    const e = enginePlan(settings, ['--skill', 'tdd', '--task', 'parse-dates', '--task', 'slugify', '--n', '3', '--max-usd', '100']);
    assert.equal(e.code, 0);
    assert.equal(usd(p.estimateMicros), e.estimate);
    assert.equal(String(p.runs), e.runs);
    assert.equal(String(p.pairs), e.pairs);
    assert.equal(p.capMicros, 100_000_000);
    assert.equal(p.refused, null);
    assert.deepEqual(p.tasks.map((t) => [t.id, usd(t.hardStopMicros)]), e.hardStops);
    assert.deepEqual(p.tasks.map((t) => [t.id, t.difficulty, t.priceMicros]), [['parse-dates', 'simple', 150000], ['slugify', 'medium', 350000]]);
    const over = json(await send(app, '/api/plan', { ...body, capUsd: '2.5' }));
    const eo = enginePlan(settings, ['--skill', 'tdd', '--task', 'parse-dates', '--task', 'slugify', '--n', '3', '--max-usd', '2.5']);
    assert.equal(eo.code, 1);
    assert.equal(over.refused, eo.refused);
    assert.match(over.refused, /^the estimate \$3 passes the cap \$2\.5$/);
    assert.equal(json(await get(app, '/api/jobs')).length, 0, 'a plan spawns nothing');
  } finally {
    await app.close();
  }
});
