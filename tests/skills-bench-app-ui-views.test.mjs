// The Skills Bench app UI's views (apps/skills-bench/app/ui/views-*.js) run as the browser runs them, classic scripts
// in a bare context, on real API output: the app started with the fake claude on a sandbox runs folder that holds a
// copy of the 2026-11-29 fixture and one experiment a fake job made (sort-lines, with final text, a diff and files),
// and a second app on the pilot round. Skills: name order from data out of order, text only, one skill per row, the
// engine's own interval text. Results: one skill per figure on its own axis, arm labels, six-decimal money, and the
// pilot's "kept none". History: newest first and the resume command. Every free-text field is escaped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { appSandbox, start, get, send, json, events, copyExperiment, fixtureRegistry } from './fixtures/skills-bench/app/helpers.mjs';
import { FIX } from './fixtures/skills-bench/engine/experiment/helpers.mjs';
import { intervalText } from '../apps/skills-bench/engine/report.mjs';
import { axisFor, byCodeUnit } from '../apps/skills-bench/app/server/format.mjs';

const UI = repo('apps', 'skills-bench', 'app', 'ui');
const T = { timeout: 90000 };
const XSS = '<img src=x onerror=alert(1)>';
const NAMES = ['alpha-notes', 'bug-fix', 'sort-lines', 'tdd'];

/** The views in a fresh context with a bare window: window.Bench.views, and Bench itself. */
function views() {
  const ctx = vm.createContext({ window: {} });
  for (const f of ['format.js', 'runtime.js', 'views-skills.js', 'views-results.js', 'views-history.js']) vm.runInContext(readFileSync(join(UI, f), 'utf8'), ctx, { filename: f });
  return ctx.window.Bench.views;
}
/** The text of some HTML: tags dropped, character references decoded. */
const text = (h) => h.replace(/<[^>]*>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** The rows of the first <tbody> after `from` in h, each as the text of its cells. */
function rows(h, from) {
  const i = h.indexOf(from);
  assert.ok(i >= 0, `${from} is in the HTML`);
  const body = h.slice(h.indexOf('<tbody>', i), h.indexOf('</tbody>', i));
  return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((c) => text(c[1]).trim()));
}
const clone = (x) => JSON.parse(JSON.stringify(x));

/** Both apps and everything the views are fed, read once through the API. */
async function setup() {
  const s = appSandbox();
  copyExperiment(s, '2026-11-29');
  const settings = fixtureRegistry(s, ['tdd', 'alpha-notes', 'bug-fix']);
  const registry = JSON.parse(readFileSync(JSON.parse(readFileSync(settings, 'utf8')).registry, 'utf8'));
  registry.skills.push({ name: 'sort-lines', from: { folder: join(FIX, 'skills', 'sort-lines') }, tasks: join(FIX, 'tasks', 'sort-lines') });
  writeFileSync(JSON.parse(readFileSync(settings, 'utf8')).registry, JSON.stringify(registry, null, 2));
  const app = await start(s, { settings });
  const r = await send(app, '/api/jobs', { skill: 'sort-lines', tasks: ['order-names'], n: 1, capUsd: '5', model: 'fake-model', auth: 'api-key' });
  assert.equal(r.status, 201, r.body);
  const end = (await events(app, json(r).id)).events.at(-1);
  assert.equal(end.data.status, 'done');
  const job = end.data.experimentId;
  const g = async (p) => json(await get(app, p));
  const runsOf = (id, skill, task) => g(`/api/experiments/${id}/tasks/${skill}/${task}/runs`);
  const base = `/api/experiments/${job}/tasks/sort-lines/order-names/runs/with/1`;
  const out = {
    session: await g('/api/session'), skills: await g('/api/skills'), list: (await g('/api/experiments')).experiments,
    d29: await g('/api/experiments/2026-11-29'), dJob: await g(`/api/experiments/${job}`), job,
    tddRuns: (await runsOf('2026-11-29', 'tdd', 'parse-dates')).runs, jobRuns: (await runsOf(job, 'sort-lines', 'order-names')).runs,
    diff: (await get(app, `${base}/diff`)).body, files: (await g(`${base}/files`)).files, file: (await get(app, `${base}/files/made.txt`)).body,
    tddInfo: await g('/api/tasks/tdd/parse-dates'),
  };
  const s2 = appSandbox();
  const pilotApp = await start(s2, { results: repo('apps', 'skills-bench', 'results') });
  const pl = (await (async () => json(await get(pilotApp, '/api/experiments')))()).experiments;
  out.pilotList = pl;
  out.pilot = json(await get(pilotApp, `/api/experiments/${pl[0].id}`));
  const ps = Object.keys(out.pilot.summary.skills).sort(byCodeUnit)[0];
  out.pilotSkill = ps;
  out.pilotTask = out.pilot.summary.skills[ps].tasks[0].task;
  out.pilotRuns = json(await get(pilotApp, `/api/experiments/${pl[0].id}/tasks/${ps}/${out.pilotTask}/runs`)).runs;
  return out;
}
const data = setup();

test('Skills: rows in code-unit order from data out of order, text only, one skill per row, the engine interval text', T, async () => {
  const d = clone((await data).skills);
  const V = views();
  const fed = { skills: [d.skills[2], d.skills[0], d.skills[3], d.skills[1]], problems: [] };
  const names = fed.skills.map((k) => k.name);
  assert.notDeepEqual(names, [...names].sort(byCodeUnit), 'control: the data is out of name order');
  const byResult = [...fed.skills].sort((a, b) => (b.last?.paired.mean ?? -9) - (a.last?.paired.mean ?? -9)).map((k) => k.name);
  assert.notDeepEqual(byResult, NAMES, 'control: an order by result is not name order');
  const means = Object.fromEntries(fed.skills.map((k) => [k.name, k.last ? Number(k.last.paired.mean.toFixed(2)) : null]));
  assert.deepEqual([means['alpha-notes'], means['bug-fix'], means.tdd], [null, 0.45, 0.3]);
  const h = V.skillsScreen(fed, 'tdd');
  const allowed = new Set(['table', 'caption', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'button', 'h2', 'h3', 'ul', 'li', 'code', 'p', 'span']);
  for (const m of h.matchAll(/<([a-zA-Z][\w-]*)/g)) assert.ok(allowed.has(m[1].toLowerCase()), `<${m[1]}> is not on the allow list`);
  assert.doesNotMatch(h, /<svg|<progress|<meter|<canvas|<img/i);
  assert.doesNotMatch(h, /axis/i);
  const table = rows(h, 'class="skills-table"');
  assert.deepEqual(table.map((cells) => cells.filter((c) => NAMES.includes(c))), NAMES.map((n) => [n]), 'each row holds exactly one name as a whole cell, in name order');
  for (const [i, name] of NAMES.entries()) {
    const k = fed.skills.find((x) => x.name === name);
    const want = k.last ? intervalText(k.last.paired.mean, k.last.paired) : 'no result yet';
    assert.ok(table[i].includes(want), `${name}: ${want} in ${JSON.stringify(table[i])}`);
    if (k.last) assert.ok(table[i].includes(k.last.experiment), `${name}: the experiment it comes from`);
  }
  // Below the table: the selected skill's tasks with their last results as text.
  const tasks = rows(h, 'class="tasks-table"');
  assert.deepEqual(tasks.map((c) => c[0].split('\n')[0].replace(/Add .*/, '').trim()), ['parse-dates', 'slugify']);
  const tdd = fed.skills.find((x) => x.name === 'tdd');
  assert.ok(tasks[0].includes(intervalText(tdd.tasks[0].last.score.diff, tdd.tasks[0].last.score)));
});

test('Results: the inspector holds one skill on its own axis; arm labels are text; money has six decimals', T, async () => {
  const d = clone(await data);
  const V = views();
  const k = d.d29.summary.skills.tdd;
  const own = axisFor([...k.tasks.map((t) => t.score), k.paired.score]);
  const pooled = axisFor([...k.tasks.map((t) => t.score), k.paired.score, ...d.d29.summary.skills['bug-fix'].tasks.map((t) => t.score), d.d29.summary.skills['bug-fix'].paired.score]);
  assert.deepEqual([own.max, pooled.max], [1, 1.25], 'control: the pooled axis differs');
  const insp = V.inspector({ skill: 'tdd', task: 'parse-dates', k });
  const svgs = [...insp.matchAll(/<svg\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(svgs.length, k.tasks.length + 1);
  for (const svg of svgs) {
    assert.match(svg, /data-skill="tdd"/);
    assert.match(svg, /data-axis-max="1"/);
  }
  for (const other of NAMES.filter((n) => n !== 'tdd')) assert.ok(!insp.includes(other), `the tdd inspector names ${other}`);
  const t = k.tasks.find((x) => x.task === 'parse-dates');
  assert.ok(text(insp).includes(intervalText(t.pass.diff, t.pass)), 'the Newcombe pass-rate text of the current task');
  const medium = k.byDifficulty.medium.score;
  assert.ok(text(insp).includes(intervalText(medium.welch.diff, medium.welch)), 'byDifficulty with one task shows its welch');
  assert.ok(text(insp).includes(`${k.startRate.started} of ${k.startRate.runs}`), 'the start rate');
  const bf = d.d29.summary.skills['bug-fix'];
  const bInsp = V.inspector({ skill: 'bug-fix', task: 'off-by-one', k: bf });
  assert.ok(text(bInsp).includes(bf.startRate.flag), 'a flag as text');
  for (const svg of bInsp.match(/<svg\b[^>]*>/g)) assert.match(svg, /data-skill="bug-fix"/);
  assert.ok(!bInsp.includes('tdd'));

  const out = V.output({ experiment: '2026-11-29', kind: 'engine', skill: 'tdd', task: 'parse-dates', t, runs: d.tddRuns, info: d.tddInfo });
  const labels = [...out.matchAll(/<h2 class="arm-label">([^<]*)<\/h2>/g)].map((m) => text(m[1]));
  assert.deepEqual(labels, ['With tdd', 'Without the skill']);
  const money = [...text(out).matchAll(/\$\d+(?:\.\d+)?/g)].map((m) => m[0]);
  assert.ok(money.length >= 8, `money: ${money.length}`);
  for (const m of money) assert.match(m, /^\$\d+\.\d{6}$/, m);
  assert.doesNotMatch(out, /<svg/, 'no figure in the output');
  const jt = d.dJob.summary.skills['sort-lines'].tasks[0];
  const jobOut = V.output({ experiment: d.job, kind: 'engine', skill: 'sort-lines', task: 'order-names', t: jt, runs: d.jobRuns, info: null });
  assert.match(jobOut, /<pre class="final">Done\.<\/pre>/);
  const ch = V.changes({ kind: 'engine', skill: 'sort-lines', runs: d.jobRuns, pick: 'with/1', diff: { text: d.diff, truncated: false } });
  assert.match(ch, /class="d-head"/);
  assert.match(ch, /class="d-add"/);
  assert.match(ch, /class="d-hunk"|class="d-del"/);
  assert.match(ch, /<option value="with\/1" selected>With sort-lines, run 1<\/option>/);
  const fl = V.files({ kind: 'engine', skill: 'sort-lines', runs: d.jobRuns, pick: 'with/1', files: d.files, file: { path: 'made.txt', text: d.file, truncated: false } });
  assert.match(fl, /data-file="made\.txt"/);
  assert.ok(fl.includes(`<pre class="file">${d.file}</pre>`));
  assert.match(V.preview('/api/report?experiment=2026-11-29&skill=tdd&task=parse-dates'), /<iframe [^>]*sandbox[^>]*src="\/api\/report\?experiment&#61;2026-11-29&amp;skill&#61;tdd/);
});

test('Results of a pilot round: Output, Changes and Files say the pilot kept none, and no diff', T, async () => {
  const d = clone(await data);
  const V = views();
  assert.equal(d.pilot.kind, 'pilot');
  const k = d.pilot.summary.skills[d.pilotSkill];
  const t = k.tasks[0];
  const o = { experiment: d.pilot.id, kind: 'pilot', skill: d.pilotSkill, task: d.pilotTask, t, runs: d.pilotRuns, info: null };
  const out = V.output(o);
  assert.match(out, /The pilot kept no output/);
  assert.doesNotMatch(out, /<pre class="final">/);
  assert.ok(d.pilotRuns.length > 0 && d.pilotRuns.every((r) => r.finalText === null));
  const ch = V.changes({ ...o, pick: null, diff: null });
  assert.match(ch, /The pilot kept no diffs/);
  assert.doesNotMatch(ch, /class="d-|<pre/);
  const fl = V.files({ ...o, pick: null, files: null });
  assert.match(fl, /The pilot kept no files/);
  assert.doesNotMatch(fl, /data-file|<pre/);
  for (const m of text(out).matchAll(/\$\d+(?:\.\d+)?/g)) assert.match(m[0], /^\$\d+\.\d{6}$/);
});

test('History: newest first, kinds, money with six decimals, the resume command for a stopped engine experiment', T, async () => {
  const d = clone(await data);
  const V = views();
  const h = V.historyList(d.list, d.session.runsDir);
  const ids = [...h.matchAll(/<h2><a class="mono" href="[^"]*">([^<]*)<\/a>/g)].map((m) => text(m[1]));
  assert.deepEqual(ids, d.list.map((x) => x.id), 'in the API order, newest first');
  assert.equal(ids.length, 2);
  assert.match(text(h), /engine experiment/);
  assert.match(text(h), /\$5\.600001 of \$20\.000000/);
  assert.doesNotMatch(text(h), /--resume/, 'nothing stopped yet');
  const stopped = d.list.map((x) => (x.id === '2026-11-29' ? { ...x, stopped: true } : x));
  const hs = text(V.historyList(stopped, d.session.runsDir));
  assert.ok(hs.includes(`node apps/skills-bench/engine.mjs run --resume '${d.session.runsDir}/2026-11-29' --max-usd <x>`), hs);
  // The folder is quoted for a POSIX shell, so a path with a space or a single quote still copies and runs.
  assert.equal(V.resumeCommand("/home/a b/it's runs", '2026-11-29'), "node apps/skills-bench/engine.mjs run --resume '/home/a b/it'\\''s runs/2026-11-29' --max-usd <x>");
  const pilot = text(V.historyList(d.pilotList.map((x) => ({ ...x, stopped: true })), d.session.runsDir));
  assert.match(pilot, /pilot round/);
  assert.doesNotMatch(pilot, /--resume/, 'a pilot round is never resumed');
  const runs = {};
  for (const s of Object.keys(d.d29.summary.skills)) for (const t of d.d29.summary.skills[s].tasks) runs[`${s}/${t.task}`] = s === 'tdd' && t.task === 'parse-dates' ? d.tddRuns : [];
  const x = V.experimentRuns({ entry: d.list.find((e) => e.id === '2026-11-29'), detail: d.d29, runs, runsDir: d.session.runsDir });
  assert.deepEqual([...x.matchAll(/<caption><code>([^<]*)<\/code><\/caption>/g)].map((m) => m[1]), ['bug-fix', 'tdd'], 'one table per skill, code-unit order');
  assert.match(x, /href="#\/history\/2026-11-29\/run\/tdd\/parse-dates\/with\/1"/);
  const rd = V.runDetail({ experiment: '2026-11-29', kind: 'engine', run: d.tddRuns[0] });
  assert.match(rd, /href="#\/results\/2026-11-29\/tdd\/parse-dates"/);
  assert.match(rd, /href="#\/share\/2026-11-29\/tdd\/parse-dates\/with\/1"/);
});

test('every free-text field from the API is escaped in every view', T, async () => {
  const d = clone(await data);
  const V = views();
  const poison = (r) => ({
    ...r, finalText: XSS, gradeError: XSS, model: XSS, modelReported: XSS,
    grade: r.grade && { ...r.grade, checks: r.grade.checks.map((c) => ({ ...c, detail: XSS, name: XSS })) },
  });
  const runs = d.tddRuns.map(poison);
  runs[1] = { ...runs[1], grade: null };
  const skills = d.skills.skills.map((k) => ({ ...k, source: XSS, tasks: k.tasks.map((t) => ({ ...t, summary: XSS })) }));
  const list = d.list.map((x) => ({ ...x, readError: XSS, problems: [XSS], model: XSS, auth: XSS, isolation: XSS, stopped: true }));
  const detail = { ...d.d29, notes: [XSS] };
  const info = { ...d.tddInfo, prompt: XSS, summary: XSS };
  const k = d.d29.summary.skills.tdd;
  const t = k.tasks[0];
  const outs = [
    V.skillsScreen({ skills, problems: [XSS] }, 'tdd'),
    V.output({ experiment: '2026-11-29', kind: 'engine', skill: 'tdd', task: t.task, t, runs, info }),
    V.resultsSub({ experiment: '2026-11-29', kind: 'engine', skill: 'tdd', task: t.task, info }),
    V.changes({ kind: 'engine', skill: 'tdd', runs, pick: 'with/1', diff: { text: `--- a/x\n+${XSS}\n-${XSS}\n@@ ${XSS}`, truncated: false } }),
    V.changes({ kind: 'engine', skill: 'tdd', runs, pick: 'with/1', error: XSS }),
    V.files({ kind: 'engine', skill: 'tdd', runs, pick: 'with/1', files: [XSS], file: { path: XSS, text: XSS, truncated: false } }),
    V.files({ kind: 'engine', skill: 'tdd', runs, pick: 'with/1', error: XSS }),
    V.inspector({ skill: 'tdd', task: t.task, k: { ...k, startRate: { ...k.startRate, flag: XSS } } }),
    V.historyList(list, XSS),
    V.experimentRuns({ entry: list[1], detail, runs: { 'tdd/parse-dates': runs }, runsDir: XSS }),
    V.runDetail({ experiment: '2026-11-29', kind: 'engine', run: runs[0] }),
    V.chatLog([{ question: XSS }, { reply: XSS, costMicros: 12346, modelReported: XSS, finished: true }, { error: XSS }]),
    V.jobsPopover([{ id: '0123456789abcdef', skill: 'tdd', tasks: ['parse-dates'], n: 1, status: XSS, exit: null, experimentId: '2026-11-29', lines: 3 }]),
    V.railJobs([{ id: '0123456789abcdef', skill: 'tdd', status: XSS }]),
    V.statusBar({ session: { runsDir: XSS }, settings: { model: XSS, auth: 'login' }, running: 0 }),
    V.railExperiments({ list: [{ id: XSS, kind: 'engine', running: true }], current: XSS, skill: 'tdd', task: XSS,
      detail: { id: XSS, summary: { skills: { tdd: { tasks: [{ task: XSS }] } } } } }),
  ];
  for (const [i, h] of outs.entries()) {
    assert.ok(text(h).includes(XSS), `view ${i} shows the text`);
    assert.doesNotMatch(h, /<img/i, `view ${i}`);
    assert.doesNotMatch(h, /onerror=/i, `view ${i}`);
  }
});
