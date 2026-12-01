// The Skills Bench app says which adapter ran each experiment (apps/skills-bench/app/server/data.mjs, files.mjs and
// the views): the experiments list, History, Results and the Skills screen name it, a run's final text is read by its
// own adapter's finalText, and the Settings hint (recordedModel) names the newest claude experiment's model. Nothing
// pools, ranks or compares two adapters' runs (decision 39). The unknown adapter id in these tests is 'nope': codex
// may be registered by then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { appSandbox, start, get, json, copyExperiment, fixtureRegistry } from './fixtures/skills-bench/app/helpers.mjs';

const T = { timeout: 60000 };
const UI = repo('apps', 'skills-bench', 'app', 'ui');
const XSS = '<img src=x onerror=alert(1)>';
const PILOT = 'pilot-2026-11-28-5fd5';

/** The views in a fresh context with a bare window, as the browser runs them. */
function views() {
  const ctx = vm.createContext({ window: {} });
  for (const f of ['format.js', 'runtime.js', 'views-skills.js', 'views-results.js', 'views-history.js']) vm.runInContext(readFileSync(join(UI, f), 'utf8'), ctx, { filename: f });
  return ctx.window.Bench.views;
}
/** The value of the definition list row `name`, as HTML, in order of the rows: [[dt, dd]]. */
const rowsOf = (h) => [...h.matchAll(/<dt>([^<]*)<\/dt><dd>([^<]*)<\/dd>/g)].map((m) => [m[1], m[2]]);
const transcript = (result) => `${JSON.stringify({ type: 'result', result })}\n`;
const resultFile = (dir, ...p) => join(dir, 'bug-fix', 'off-by-one', ...p, 'result.json');

/**
 * A sandbox with the fixture experiment as 2026-11-29 (claude) and a newer copy, 2026-01-01, whose experiment.json
 * says adapter codex and model codex-model. In 2026-11-29's bug-fix/off-by-one, with 1 says adapter nope, with 2 has
 * no adapter field, with 3 stays claude, without 1 says adapter null; each has a transcript with a result line.
 */
async function setup() {
  const s = appSandbox();
  const old = copyExperiment(s, '2026-11-29');
  copyExperiment(s, '2026-01-01', { patch: (x) => ({ ...x, adapter: 'codex', startedAt: '2026-12-01T09:00:00Z', model: 'codex-model' }) });
  const edit = (arm, n, f) => { const p = resultFile(old, arm, String(n)); writeFileSync(p, JSON.stringify(f(JSON.parse(readFileSync(p, 'utf8'))), null, 2)); };
  edit('with', 1, (r) => ({ ...r, adapter: 'nope' }));
  edit('with', 2, ({ adapter, ...r }) => r);
  edit('without', 1, (r) => ({ ...r, adapter: null }));
  for (const [arm, n] of [['with', 1], ['with', 2], ['with', 3], ['without', 1]]) {
    writeFileSync(join(old, 'bug-fix', 'off-by-one', arm, String(n), 'transcript.jsonl'), transcript(`Final ${arm} ${n}.`));
  }
  const settings = fixtureRegistry(s, ['tdd', 'alpha-notes', 'bug-fix']);
  const app = await start(s, { settings });
  return { s, app, settings };
}

test('the experiments list holds each one adapter; recordedModel skips a newer experiment that is not claude', T, async () => {
  const { app } = await setup();
  try {
    const list = json(await get(app, '/api/experiments')).experiments;
    assert.deepEqual(list.map((x) => [x.id, x.adapter]), [['2026-01-01', 'codex'], ['2026-11-29', 'claude']], 'still by start time');
    assert.equal(json(await get(app, '/api/session')).recordedModel, 'claude-test-model', 'the codex experiment is newer, but the app runs claude');
  } finally {
    await app.close();
  }
});

test('recordedModel takes the newest experiment with no adapter recorded, as a claude one', T, async () => {
  const s = appSandbox();
  copyExperiment(s, '2026-11-29');
  copyExperiment(s, '2026-01-01', { patch: ({ adapter, ...x }) => ({ ...x, startedAt: '2026-12-01T09:00:00Z', model: 'older-run-model' }) });
  const app = await start(s, { settings: fixtureRegistry(s) });
  try {
    const list = json(await get(app, '/api/experiments')).experiments;
    assert.deepEqual(list.map((x) => [x.id, x.adapter]), [['2026-01-01', null], ['2026-11-29', 'claude']]);
    assert.equal(json(await get(app, '/api/session')).recordedModel, 'older-run-model');
  } finally {
    await app.close();
  }
});

test("a run's final text is read by its own adapter: claude's, claude's for no adapter or null, none for an unknown id", T, async () => {
  const { app } = await setup();
  try {
    const runs = json(await get(app, '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs')).runs;
    const got = Object.fromEntries(runs.filter((r) => r.arm === 'with' || r.n === 1).map((r) => [`${r.arm} ${r.n}`, [r.adapter, r.finalText, r.truncated]]));
    assert.deepEqual(got, {
      'with 1': ['nope', null, false], 'with 2': [undefined, 'Final with 2.', false], 'with 3': ['claude', 'Final with 3.', false],
      'without 1': [null, 'Final without 1.', false],
    });
  } finally {
    await app.close();
  }
});

test("the skills' last result names its adapter: the newest experiment that holds the skill, whatever its adapter", T, async () => {
  const { app } = await setup();
  try {
    const skills = json(await get(app, '/api/skills')).skills;
    assert.deepEqual(skills.map((k) => [k.name, k.last && k.last.experiment, k.last && k.last.adapter]),
      [['alpha-notes', null, null], ['bug-fix', '2026-01-01', 'codex'], ['tdd', '2026-01-01', 'codex']], 'in name order, never ranked');
  } finally {
    await app.close();
  }
});

test('a pilot round and its runs say claude', T, async () => {
  const s = appSandbox();
  const app = await start(s, { results: repo('apps', 'skills-bench', 'results') });
  try {
    const list = json(await get(app, '/api/experiments')).experiments;
    assert.deepEqual(list.map((x) => [x.id, x.adapter]), [[PILOT, 'claude']]);
    const runs = json(await get(app, `/api/experiments/${PILOT}/tasks/tdd/page-slice/runs`)).runs;
    assert.ok(runs.length > 0, 'control: the pilot task has runs');
    assert.deepEqual([...new Set(runs.map((r) => r.adapter))], ['claude']);
    // A pilot Results line keeps its note and names the adapter after it.
    const sub = views().resultsSub({ experiment: PILOT, kind: 'pilot', skill: 'tdd', task: 'page-slice', info: null, adapter: 'claude' });
    assert.match(sub, /, a pilot round\. Adapter claude/);
  } finally {
    await app.close();
  }
});

test('History, Results and the Skills screen show the adapter, "not recorded" when there is none, escaped', T, async () => {
  const { app } = await setup();
  let list;
  let skills;
  let detail;
  let runs;
  try {
    list = json(await get(app, '/api/experiments')).experiments;
    skills = json(await get(app, '/api/skills'));
    detail = json(await get(app, '/api/experiments/2026-11-29'));
    runs = json(await get(app, '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs')).runs;
  } finally {
    await app.close();
  }
  const V = views();
  // History: the list and one experiment's page, the adapter row after the model row.
  const h = V.historyList(list, '/runs');
  assert.match(h, /<dt>model<\/dt><dd>codex-model<\/dd><dt>adapter<\/dt><dd>codex<\/dd>/);
  assert.match(h, /<dt>model<\/dt><dd>claude-test-model<\/dd><dt>adapter<\/dt><dd>claude<\/dd>/);
  const page = V.experimentRuns({ entry: list[1], detail, runs: {}, runsDir: '/runs' });
  assert.deepEqual(rowsOf(page).find((r) => r[0] === 'adapter'), ['adapter', 'claude']);
  const none = V.historyList(list.map((x) => ({ ...x, adapter: null })), '/runs');
  assert.equal(rowsOf(none).filter((r) => r[0] === 'adapter' && r[1] === 'not recorded').length, 2);
  // Results: the line under the heading and each run's facts, the adapter row before the model row.
  const sub = (adapter) => V.resultsSub({ experiment: '2026-01-01', kind: 'engine', skill: 'tdd', task: 'parse-dates', info: null, adapter });
  assert.match(sub('codex'), /<\/span>\. Adapter codex$/);
  assert.doesNotMatch(sub(undefined), /Adapter/);
  const facts = rowsOf(V.runFacts({ ...runs[0], adapter: 'codex', model: 'm1' })).map((r) => r.join(' '));
  assert.deepEqual(facts.slice(facts.indexOf('adapter codex'), facts.indexOf('adapter codex') + 2), ['adapter codex', 'model m1']);
  const noAdapter = runs.find((r) => r.n === 2 && r.arm === 'with');
  assert.ok(rowsOf(V.runFacts(noAdapter)).some((r) => r.join(' ') === 'adapter not recorded'));
  // Skills: the last result's adapter in its own column, next to the experiment, and in the selected skill's tasks.
  const sk = V.skillsScreen(skills, 'tdd');
  assert.match(sk, /<th scope="col">From<\/th><th scope="col">Adapter<\/th>/);
  assert.match(sk, /<a href="#\/history\/2026-01-01">2026-01-01<\/a><\/td><td class="mono">codex<\/td>/);
  assert.match(sk, /<th scope="col">Experiment<\/th><th scope="col">Adapter<\/th>/);
  assert.match(sk, /<a href="#\/results\/2026-01-01\/tdd\/parse-dates">2026-01-01<\/a><\/td><td class="mono">codex<\/td>/);
  const unrecorded = V.skillsScreen({ ...skills, skills: skills.skills.map((k) => (k.last ? { ...k, last: { ...k.last, adapter: null } } : k)) }, 'tdd');
  assert.match(unrecorded, /<a href="#\/history\/2026-01-01">2026-01-01<\/a><\/td><td class="mono">not recorded<\/td>/);
  assert.match(unrecorded, /<a href="#\/results\/2026-01-01\/tdd\/parse-dates">2026-01-01<\/a><\/td><td class="mono">not recorded<\/td>/);
  // Every adapter value is escaped.
  const poisoned = [
    V.historyList(list.map((x) => ({ ...x, adapter: XSS })), '/runs'),
    V.experimentRuns({ entry: { ...list[1], adapter: XSS }, detail, runs: {}, runsDir: '/runs' }),
    V.resultsSub({ experiment: '2026-11-29', kind: 'engine', skill: 'tdd', task: 'parse-dates', info: null, adapter: XSS }),
    V.runFacts({ ...runs[0], adapter: XSS }),
    V.skillsScreen({ ...skills, skills: skills.skills.map((k) => (k.last ? { ...k, last: { ...k.last, adapter: XSS } } : k)) }, 'tdd'),
  ];
  for (const [i, x] of poisoned.entries()) {
    assert.ok(x.includes('&lt;img src&#61;x onerror&#61;alert&#40;1&#41;&gt;'), `view ${i} shows the text`);
    assert.doesNotMatch(x, /<img/i, `view ${i}`);
  }
});
