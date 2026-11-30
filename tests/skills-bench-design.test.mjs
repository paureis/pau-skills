// Q47 Skills Bench design directions (apps/skills-bench/design/): the generated sample data is what build-data.mjs
// makes, has the engine summary's shape and the pilot's numbers, and the prototypes load nothing from the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT, tempDir } from './helpers.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';

const DESIGN = join(ROOT, 'apps', 'skills-bench', 'design');
const PILOT = join(ROOT, 'apps', 'skills-bench', 'results', '2026-11-28-5fd5');
const FIXTURE = join(ROOT, 'tests', 'fixtures', 'skills-bench', 'engine', 'runs', '2026-11-29');

/** Runs the classic scripts in a fresh context with a bare window, as a page would, and returns that window. */
function runScripts(files, globals = {}) {
  const ctx = vm.createContext({ window: {}, ...globals });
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
  assert.match(r.stdout, /data is up to date/);
  // Through a symbolic link the script must still run its check, never exit 0 having checked nothing.
  const link = join(tempDir(), 'build-data.mjs');
  symlinkSync(join(DESIGN, 'build-data.mjs'), link);
  const viaLink = spawnSync(process.execPath, [link, '--check'], { encoding: 'utf8' });
  assert.equal(viaLink.status, 0, `${viaLink.stdout}${viaLink.stderr}`);
  assert.match(viaLink.stdout, /data is up to date/, 'run through a link, the check ran');
});

/** Every key path of an object, nested objects included and arrays as leaves, sorted: its shape, never its values. */
function shape(o, prefix = '') {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return [];
  return Object.keys(o).flatMap((k) => [`${prefix}${k}`, ...shape(o[k], `${prefix}${k}.`)]).sort();
}

test('b. the sample summary has the fields of the engine summary', () => {
  const s = bench().summary;
  const f = summarizeExperiment(readExperiment(FIXTURE));
  assert.deepEqual(keys(s), keys(f), 'top level');
  assert.deepEqual(shape(s.experiment), shape(f.experiment), 'experiment');
  assert.deepEqual(keys(s.skills), keys(f.skills), 'skill names');
  const welchShape = shape(f.skills[keys(f.skills)[0]].tasks[0].score);
  for (const name of keys(s.skills)) {
    const k = s.skills[name];
    const fk = f.skills[name];
    assert.deepEqual(keys(k), keys(fk), `skills.${name}`);
    assert.ok(k.tasks.length > 0, `${name} has tasks`);
    // The fixture has fewer tasks than the pilot, so every pilot task is compared with the fixture's first.
    for (const [i, t] of k.tasks.entries()) assert.deepEqual(shape(t), shape(fk.tasks[0]), `${name} tasks[${i}]`);
    assert.deepEqual(shape(k.paired), shape(fk.paired), `${name} paired`);
    assert.deepEqual(keys(k.byDifficulty), keys(fk.byDifficulty), `${name} byDifficulty`);
    for (const d of keys(k.byDifficulty)) {
      // The one optional key: welch, a Welch interval, present exactly when the difficulty has one task.
      const noWelch = (o) => shape(o).filter((x) => !/^(score|outcome)\.welch(\.|$)/.test(x));
      assert.deepEqual(noWelch(k.byDifficulty[d]), noWelch(fk.byDifficulty[d]), `${name} byDifficulty.${d}`);
      for (const m of ['score', 'outcome']) {
        const p = k.byDifficulty[d][m];
        assert.equal(Object.hasOwn(p, 'welch'), p.k === 1, `${name} byDifficulty.${d}.${m} has welch exactly when k is 1`);
        if (p.welch) assert.deepEqual(shape(p.welch), welchShape, `${name} byDifficulty.${d}.${m}.welch`);
      }
    }
    assert.deepEqual(shape(k.startRate), shape(fk.startRate), `${name} startRate`);
    assert.deepEqual(shape(k.plan), shape(fk.plan), `${name} plan`);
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
  // Each run record: its money and seconds are the pilot's, charged at the task's hard stop only when there is no cost.
  const records = bench().runs;
  let runs = 0;
  for (const t of round.tasks) {
    for (const arm of ['with', 'without']) {
      const dir = join(PILOT, t.skill, t.task, arm);
      for (const n of readdirSync(dir).filter((x) => /^\d+$/.test(x))) {
        const pilot = readJson(join(dir, n, 'result.json'));
        const rec = records[`${t.skill}/${t.task}`].find((r) => r.arm === arm && r.n === Number(n));
        const where = `${t.skill}/${t.task}/${arm}/${n}`;
        assert.ok(rec, `${where} has a run record`);
        assert.equal(rec.costMicros, pilot.costMicros, `${where} costMicros`);
        assert.equal(rec.chargedMicros, pilot.costMicros ?? t.hardStopMicros, `${where} chargedMicros`);
        assert.equal(rec.seconds, pilot.seconds, `${where} seconds`);
        runs += 1;
      }
    }
  }
  assert.equal(runs, Object.values(records).flat().length, 'every run record is a pilot with or without run');
  const text = dataFiles().map((f) => readFileSync(f, 'utf8')).join('\n');
  assert.doesNotMatch(text, /"(broken|empty)"/, 'no control arm appears in the data');
});

// ---- The pages ----

const GIT = ['-c', 'commit.gpgsign=false', '-c', 'maintenance.auto=false', '-c', 'gc.auto=0'];
const tracked = () => {
  const r = spawnSync('git', [...GIT, 'ls-files', '-z', '--', 'apps/skills-bench/design'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return new Set(r.stdout.split('\0').filter(Boolean));
};
/** Every file under design/, relative to it, with forward slashes. */
function walk(dir = DESIGN, prefix = '') {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(p).isDirectory()) out.push(...walk(p, rel));
    else out.push(rel);
  }
  return out;
}
const read = (rel) => readFileSync(join(DESIGN, rel), 'utf8');
// A value in double quotes, single quotes or none: <img src=missing.png> is a link too.
const ATTR = /\b(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const attrs = (html) => [...html.matchAll(ATTR)].map((m) => (m[2] ?? m[3] ?? m[4]).trim());
/** A page without its HTML comments, so a commented-out attribute never counts as present. */
const uncommented = (rel) => read(rel).replace(/<!--[\s\S]*?-->/g, '');
/** A link relative to a design/ file, as a path relative to design/; null when it leaves design/. */
function resolveLink(from, link) {
  const parts = from.split('/').slice(0, -1);
  for (const p of link.split(/[?#]/)[0].split('/')) {
    if (p === '..') { if (!parts.length) return null; parts.pop(); } else if (p !== '.' && p !== '') parts.push(p);
  }
  return parts.join('/');
}
const directionFolders = () => readdirSync(DESIGN).filter((n) => statSync(join(DESIGN, n)).isDirectory() && !['data', 'shared'].includes(n)).sort();
/** The entry pages index.html links to, as { folder, page }. */
const linkedDirections = () => attrs(read('index.html')).filter((l) => !l.startsWith('#')).map((l) => resolveLink('index.html', l))
  .filter((p) => p && p.includes('/') && !p.startsWith('data/') && !p.startsWith('shared/'))
  .map((page) => ({ folder: page.split('/')[0], page }));

test('d. every href and src in the pages resolves to a tracked file, and index.html links every direction', () => {
  const files = tracked();
  const pages = walk().filter((f) => f.endsWith('.html'));
  assert.ok(pages.includes('index.html'), 'design/index.html exists');
  const bad = [];
  for (const page of pages) {
    for (const link of attrs(read(page))) {
      if (link.startsWith('#')) continue;
      if (/^(data|blob|javascript):/i.test(link)) { bad.push(`${page}: ${link} is a ${link.split(':')[0]}: URL`); continue; }
      if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('//')) { bad.push(`${page}: ${link} is not a relative link`); continue; }
      if (link.split(/[?#]/)[0].endsWith('/')) { bad.push(`${page}: ${link} points at a folder, not a file`); continue; }
      const target = resolveLink(page, link);
      if (target === null || !files.has(`apps/skills-bench/design/${target}`)) bad.push(`${page}: ${link} is not a tracked file`);
    }
  }
  assert.deepEqual(bad, []);
  const linked = [...new Set(linkedDirections().map((d) => d.folder))].sort();
  assert.deepEqual(linked, directionFolders(), 'the direction folders and the ones index.html links');
});

test('e. nothing under design/ loads anything from the network', () => {
  const bad = [];
  for (const f of walk().filter((x) => /\.(html|css|js|mjs)$/.test(x))) {
    // The SVG namespace is an identifier that is never loaded, so it is the one URL allowed, and only as the exact
    // quoted string: a longer URL that starts with it is still a URL.
    const text = read(f).split('"http://www.w3.org/2000/svg"').join('""').split("'http://www.w3.org/2000/svg'").join("''");
    const rules = [
      [/https?:\/\//i, 'an http or https URL'],
      [/\b(?:src|href)\s*=\s*["']?\s*\/\//i, 'a protocol-relative src or href'],
      [/url\(\s*["']?\s*\/\//i, 'a protocol-relative url()'],
      [/@import\s+(?:url\(\s*)?["']?\s*\/\//i, 'a protocol-relative @import'],
      [/\bsrcset\s*=\s*["']?[^"'>]*(?:\/\/|https?:)/i, 'a srcset with a protocol-relative or http URL'],
      [/\bwss?:\/\//i, 'a ws or wss URL'],
      [/\bWebSocket\b/, 'WebSocket'],
      [/\bEventSource\b/, 'EventSource'],
      [/\bsendBeacon\b/, 'sendBeacon'],
      [/\bfetch\s*\(/, 'fetch('],
      [/XMLHttpRequest/, 'XMLHttpRequest'],
      [/\bimport\s*\(/, 'import('],
      [/type\s*=\s*["']?module/i, 'type="module"'],
    ];
    for (const [re, what] of rules) if (re.test(text)) bad.push(`${f}: ${what}`);
  }
  assert.deepEqual(bad, []);
});

test('f. every linked direction has the seven screens, a theme switch, a window-mode switch and every data file', () => {
  const screens = ['skills', 'run', 'results', 'history', 'settings', 'chat', 'share'];
  const data = readdirSync(join(DESIGN, 'data')).filter((f) => f.endsWith('.js')).sort();
  for (const { page } of linkedDirections()) {
    assert.ok(existsSync(join(DESIGN, page)), `${page} exists`);
    const html = uncommented(page);
    for (const s of screens) assert.match(html, new RegExp(`data-screen="${s}"`), `${page} has data-screen="${s}"`);
    assert.match(html, /data-action="theme"/, `${page} has a theme switch`);
    assert.match(html, /data-action="window-mode"/, `${page} has a window-mode switch`);
    const loaded = attrs(html).map((l) => resolveLink(page, l));
    for (const d of data) assert.ok(loaded.includes(`data/${d}`), `${page} loads data/${d}`);
  }
});

test('g. no file under design/ has an em or an en dash', () => {
  const hits = walk().filter((f) => /[\u2013\u2014]/.test(read(f)));
  assert.deepEqual(hits, []);
});

test('h. the shared formatting prints intervals and money as engine/report.mjs does, and skills come in name order', async () => {
  const { intervalText, renderExperimentReport } = await import('../apps/skills-bench/engine/report.mjs');
  const U = runScripts([...dataFiles(), join(DESIGN, 'shared', 'format.js'), join(DESIGN, 'shared', 'data.js')]).BenchUI;
  const s = bench().summary;
  let n = 0;
  for (const k of Object.values(s.skills)) {
    const ws = [...k.tasks.flatMap((t) => [[t.score.diff, t.score], [t.outcome.diff, t.outcome], [t.pass.diff, t.pass]]),
      [k.paired.score.mean, k.paired.score], ...Object.values(k.byDifficulty).map((d) => [d.score.mean, d.score])];
    for (const [point, w] of ws) { assert.equal(U.intervalText(point, w), intervalText(point, w)); n += 1; }
  }
  assert.ok(n > 30, `${n} intervals compared`);
  const report = renderExperimentReport(s);
  for (const micros of [s.experiment.spentMicros, s.experiment.capMicros, s.experiment.estimateMicros]) assert.ok(report.includes(U.dollars(micros)), U.dollars(micros));
  assert.equal(U.dollars(1234), '$0.001234');
  assert.equal(U.usd(150000), '$0.15');
  assert.equal(U.parseUsdMicros('0.15'), 150000);
  // Skill order never follows the data: a summary with tdd before bug-fix still lists them by code unit.
  const win = runScripts([...dataFiles(), join(DESIGN, 'shared', 'format.js'), join(DESIGN, 'shared', 'data.js')]);
  const skills = win.BENCH.summary.skills;
  const names = Object.keys(skills).sort().reverse();
  win.BENCH.summary.skills = Object.fromEntries(names.map((k) => [k, skills[k]]));
  assert.deepEqual(Object.keys(win.BENCH.summary.skills), ['tdd', 'bug-fix'], 'control: the summary is out of name order');
  assert.deepEqual([...win.BenchUI.skillNames()], ['bug-fix', 'tdd']);
});

test("i. the sample terminal prints the engine's line formats (engine/experiment.mjs)", () => {
  /** The replay of one plan, its timer driven by hand until the job ends; returns its lines. */
  const replay = (capUsd) => {
    let tick = null;
    const shared = ['format.js', 'data.js', 'runtime.js'].map((f) => join(DESIGN, 'shared', f));
    const U = runScripts([...dataFiles(), ...shared], { setInterval: (fn) => { tick = fn; return 1; }, clearInterval: () => { tick = null; } }).BenchUI;
    const job = U.startRun(U.planRun({ skill: 'tdd', tasks: ['page-slice'], n: 1, capMicros: U.parseUsdMicros(capUsd), auth: 'api-key' }));
    for (let i = 0; i < 1000 && tick; i++) tick();
    assert.ok(job.done, 'the replay ends');
    return [...job.lines];
  };
  const fits = replay('1');
  assert.match(fits[0], /^Experiment sample-1 in <runs>\/sample-1: 2 runs in 1 pairs, estimate \$0\.3, cap \$1, seed n\/a, 4 at a time, auth api-key \(empty-home\), adapter /);
  assert.ok(fits.includes('tdd/page-slice with 1: finished, charged $0.115364, grade pass, score 1'), fits.join('\n'));
  assert.ok(fits.includes('tdd/page-slice: done, 2 of 2 runs'), fits.join('\n'));
  // The estimate fits a cap of $0.3, but the start rule needs two hard stops of $0.306716 each.
  const capped = replay('0.3');
  assert.ok(capped.includes('tdd/page-slice: not run: the cap does not fit the next pair (it needs $0.613432 of the $0.3 cap)'), capped.join('\n'));
  assert.ok(capped.includes('Spent $0 of the $0.3 cap.'), capped.join('\n'));
  assert.ok(capped.includes('tdd/page-slice: not run (cap), 0 of 2 runs'), capped.join('\n'));
});
