// The Obsidian export plug-in (apps/skills-bench/plugins/obsidian), called directly on inputs from the core's
// exportInput and on hand-made edges: the path set of each scope, the core's part rule, every text from a run inside a
// fence that it cannot close, JSON-quoted front matter, wikilinks and prose that never reach another skill, skills in
// code-unit order, a pilot with wiki notes only, copies only of what a run kept, "none" for null values, the size
// budget, and the skill note the same in both scopes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extname } from 'node:path';
import { repo } from './helpers.mjs';
import { PART, EXTENSIONS, checkResult } from '../apps/skills-bench/app/server/plugin-write.mjs';
import { findExperiment } from '../apps/skills-bench/app/server/data.mjs';
import { PILOT_NOTES } from '../apps/skills-bench/app/server/pilot.mjs';
import { contract, exportFiles } from '../apps/skills-bench/plugins/obsidian/server.mjs';
import {
  EXP, EVIL, TASKS, RUNS, runsWithOutput, inputOf, pilotInput, notesOf, scan, frontMatter, tables, wikilinks, stemOf,
} from './fixtures/skills-bench/plugins/obsidian/helpers.mjs';

const D = runsWithOutput();
const FULL = inputOf(D);
const ONE = inputOf(D, 'tdd', 'parse-dates');
const MB = 1024 * 1024;
const paths = (r) => r.files.map((f) => f.path.join('/'));
const skillOfPath = (p) => p.split('/')[1];

/** The paths a full export of `skill` writes for `tasks`, the copies of tdd/parse-dates/with/1 included. */
function expected(skill, tasks) {
  const out = [`wiki/${skill}/${skill}--${EXP}.md`];
  for (const t of tasks) {
    out.push(`wiki/${skill}/${skill}--${EXP}--${t}.md`);
    for (const r of RUNS) {
      out.push(`outputs/${skill}/${skill}--${EXP}--${t}--${r}.md`);
      const raw = `raw/${skill}/${EXP}/${t}/${r.replace('-', '/')}`;
      out.push(`${raw}/result.json`);
      if (skill === 'tdd' && t === 'parse-dates' && r === 'with-1') out.push(`${raw}/transcript.jsonl`, `${raw}/changes.diff`);
    }
  }
  return out;
}

test('the module names the contract, and an experiment export writes the expected paths', () => {
  assert.equal(contract, 'skills-bench-plugin/1');
  const r = exportFiles(FULL);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(new Set(paths(r)), new Set([...expected('bug-fix', TASKS['bug-fix']), ...expected('tdd', TASKS.tdd)]));
  assert.equal(paths(r).length, new Set(paths(r)).size);
});

test('a task export writes the skill note, that task note, its outputs notes and its raw copies', () => {
  const r = exportFiles(ONE);
  assert.deepEqual(new Set(paths(r)), new Set(expected('tdd', ['parse-dates'])));
});

test('every path passes the core part rule and the result passes the core checks', () => {
  for (const input of [FULL, ONE, pilotInput(D)]) {
    const r = exportFiles(input);
    for (const f of r.files) {
      assert.ok(f.path.length >= 1 && f.path.length <= 8, f.path.join('/'));
      for (const p of f.path) assert.match(p, PART);
      assert.ok(EXTENSIONS.includes(extname(f.path.at(-1))), f.path.join('/'));
    }
    const results = input.experiment.kind === 'pilot' ? repo('apps', 'skills-bench', 'results') : D.results;
    const e = findExperiment({ runs: D.runs, results, settings: null, running: () => false }, input.experiment.id);
    assert.doesNotThrow(() => checkResult(r, e, input.scope));
  }
});

/** The tdd/parse-dates input with one kind of text set to EVIL in its with-1 run. */
function evilInput(kind) {
  const x = structuredClone(ONE);
  const t = x.skills[0].tasks[0];
  const run = t.runs[0];
  if (kind === 'prompt') t.prompt = EVIL;
  if (kind === 'final') run.finalText = EVIL;
  if (kind === 'diff') run.diff = { text: EVIL, truncated: false };
  if (kind === 'file') run.files = [{ path: 'a.txt', text: EVIL, binary: false, truncated: false }];
  if (kind === 'path') run.files = [{ path: '<iframe id=a>.txt', text: 'x', binary: false, truncated: false }];
  if (kind === 'detail') run.record.grade.checks[0].detail = EVIL;
  if (kind === 'error') run.record.gradeError = EVIL;
  return x;
}

for (const kind of ['prompt', 'final', 'diff', 'file', 'path', 'detail', 'error']) {
  test(`run text (${kind}) stays inside a fence it cannot close`, () => {
    let inside = 0;
    for (const [p, text] of notesOf(exportFiles(evilInput(kind)))) {
      const { outside, blocks } = scan(text);
      for (const l of outside) assert.doesNotMatch(l, /<iframe/, `${p}: ${l}`);
      inside += blocks.filter((b) => b.includes('<iframe id=a>')).length;
    }
    assert.ok(inside >= 1, 'the text is in a fence');
  });
}

test('the prompt, the final text and the diff are fenced whole; a null prompt says so', () => {
  const notes = notesOf(exportFiles(evilInput('prompt')));
  assert.ok(scan(notes.get(`wiki/tdd/tdd--${EXP}--parse-dates.md`)).blocks.includes(EVIL.slice(0, -1)));
  assert.match(notesOf(exportFiles(ONE)).get(`wiki/tdd/tdd--${EXP}--parse-dates.md`), /^No prompt was recorded\.$/m);
  const out = notesOf(exportFiles(ONE)).get(`outputs/tdd/tdd--${EXP}--parse-dates--with-1.md`);
  assert.match(out, /```diff\n--- a\/x\n\+\+\+ b\/x\n/);
  assert.match(out, /```\nalpha\n```/);
  assert.match(out, /^# With tdd \(after\)$/m);
  assert.match(notesOf(exportFiles(ONE)).get(`outputs/tdd/tdd--${EXP}--parse-dates--without-1.md`), /^# Without the skill \(before\)$/m);
});

const KEYS = {
  wiki: ['skill', 'experiment', 'kind', 'model', 'startedAt', 'endedAt', 'auth', 'isolation', 'tags'],
};
KEYS.task = [...KEYS.wiki, 'task'];
KEYS.outputs = [...KEYS.task, 'arm', 'n'];
const YAML_PRINTABLE = /^[\t\n\r -~\u0085\u00a0-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]*$/u;

test('front matter: JSON-quoted values with the listed keys; a hostile model stays on its own line', () => {
  const x = structuredClone(ONE);
  const model = 'm"x": [[x]] <b> #t \u0085\u007f\ufeff\ufffe\u2028';
  x.experiment.facts.model = model;
  for (const [p, text] of notesOf(exportFiles(x))) {
    const fm = frontMatter(text);
    const kind = p.startsWith('outputs/') ? 'outputs' : stemOf(p).split('--').length === 3 ? 'task' : 'wiki';
    assert.deepEqual(new Set(fm.map(([k]) => k)), new Set(KEYS[kind]), p);
    for (const [k, v] of fm) assert.doesNotThrow(() => JSON.parse(v), `${p} ${k}: ${v}`);
    const values = Object.fromEntries(fm.map(([k, v]) => [k, JSON.parse(v)]));
    assert.equal(values.model, model);
    assert.equal(values.skill, 'tdd');
    assert.equal(values.experiment, EXP);
    assert.deepEqual(values.tags, ['skills-bench']);
    if (kind === 'outputs') assert.equal(typeof values.n, 'number');
    const head = text.slice(0, text.indexOf('\n---\n', 4));
    assert.match(head, YAML_PRINTABLE, p);
    const lines = text.split('\n').filter((l) => l.includes('[[x]]') || l.includes('<b>'));
    assert.deepEqual(lines.map((l) => l.slice(0, 7)), ['model: '], p);
  }
});

test('every wikilink names a note of the same skill that the export writes, with no alias', () => {
  const r = exportFiles(FULL);
  const stems = new Set(paths(r).filter((p) => p.endsWith('.md')).map(stemOf));
  for (const [p, text] of notesOf(r)) {
    const links = wikilinks(scan(text).outside);
    assert.ok(links.length > 0, p);
    for (const l of links) {
      assert.ok(l.startsWith(`${skillOfPath(p)}--`), `${p}: ${l}`);
      assert.ok(stems.has(l), `${p}: ${l}`);
    }
  }
});

test('outside fences no note names the other skill; no money of the experiment appears', () => {
  const x = structuredClone(FULL);
  Object.assign(x.experiment.facts, { spentMicros: 987654321, capMicros: 876543219, estimateMicros: 765432198 });
  for (const [p, text] of notesOf(exportFiles(x))) {
    const other = skillOfPath(p) === 'tdd' ? 'bug-fix' : 'tdd';
    for (const l of scan(text).outside) assert.ok(!l.includes(other), `${p}: ${l}`);
    for (const m of ['987', '876', '765']) assert.ok(!text.includes(m), `${p}: ${m}`);
  }
});

test('skills come out in code-unit order from input given out of order', () => {
  const x = structuredClone(FULL);
  x.skills.reverse();
  assert.deepEqual(x.skills.map((s) => s.name), ['tdd', 'bug-fix'], 'control: out of order');
  const r = exportFiles(x);
  const order = [...new Set(r.files.map((f) => skillOfPath(f.path.join('/'))))];
  assert.deepEqual(order, ['bug-fix', 'tdd']);
  assert.deepEqual(r, exportFiles(FULL));
});

test('a pilot export writes wiki notes only, with the pilot notes in each, and says why', () => {
  const input = pilotInput(D);
  const r = exportFiles(input);
  const id = 'pilot-2026-11-28-5fd5';
  const want = input.skills.flatMap((s) => [`wiki/${s.name}/${s.name}--${id}.md`, ...s.tasks.map((t) => `wiki/${s.name}/${s.name}--${id}--${t.task}.md`)]);
  assert.ok(want.length > 4);
  assert.deepEqual(paths(r), want);
  assert.deepEqual(r.skipped, ['pilot round: the pilot kept no transcripts, diffs or files, so raw/ and outputs/ get nothing']);
  for (const [p, text] of notesOf(r)) {
    for (const n of PILOT_NOTES) assert.ok(text.includes(`\n> ${n}\n`), `${p}: ${n}`);
    assert.equal(JSON.parse(Object.fromEntries(frontMatter(text)).experiment), id);
    assert.ok(!text.includes('raw/') && !text.includes('--with-1]]'), p);
  }
});

test('copies of transcript.jsonl and changes.diff only for a run that kept them', () => {
  const copies = exportFiles(FULL).files.filter((f) => f.copy);
  assert.equal(copies.filter((f) => f.copy.name === 'result.json').length, 36);
  const kept = copies.filter((f) => f.copy.name !== 'result.json');
  assert.deepEqual(kept.map((f) => f.copy), ['transcript.jsonl', 'changes.diff'].map((name) => ({ skill: 'tdd', task: 'parse-dates', arm: 'with', n: 1, name })));
  for (const f of copies) assert.equal(f.path.at(-1), f.copy.name);
  const task = notesOf(exportFiles(ONE)).get(`wiki/tdd/tdd--${EXP}--parse-dates.md`);
  assert.ok(task.includes('`raw/tdd/2026-11-29/parse-dates/with/1/transcript.jsonl`'));
  assert.ok(!task.includes('raw/tdd/2026-11-29/parse-dates/with/2/transcript.jsonl'));
});

test('null values show as none; money in dollars with six decimals by integer arithmetic', () => {
  const notes = notesOf(exportFiles(FULL));
  const rate = notes.get(`wiki/tdd/tdd--${EXP}--rate-limit.md`);
  assert.match(rate, /^- without 3: score none, pass none, finished no, cost none, seconds none, skill started no\./m);
  assert.match(rate, /^- with 1: score 1\.000, pass yes, finished yes, cost \$0\.200000, seconds 60, skill started yes\./m);
  assert.match(notes.get(`wiki/tdd/tdd--${EXP}--lru-cache.md`), /^\| without \| 3 \| 0 \| 3 \| 0 \| none \| none \|/m);
  assert.match(notes.get(`wiki/tdd/tdd--${EXP}--slugify.md`), /^- with 3: .* skill started none\./m);
  const x = structuredClone(ONE);
  x.skills[0].tasks[0].runs[0].record.costMicros = 2 ** 53 - 1;
  assert.match(notesOf(exportFiles(x)).get(`wiki/tdd/tdd--${EXP}--parse-dates.md`), /cost \$9007199254\.740991,/);
});

test('the skill note: the paired score interval and flag, not the outcome; tables keep their cell count', () => {
  const notes = notesOf(exportFiles(FULL));
  const skill = notes.get(`wiki/tdd/tdd--${EXP}.md`);
  assert.match(skill, /\+0\.300 \[0\.052, 0\.548\] over 3 tasks\. Flag: none\./);
  assert.ok(!skill.includes('[0.026, 0.274]'), 'the paired outcome is left out');
  assert.match(skill, /^\| \[\[tdd--2026-11-29--parse-dates\]\] \| simple \| 0\.800 \| 0\.400 \| \+0\.400 \[-0\.053, 0\.853\] \| \+0\.667 \[-0\.059, 0\.939\] \|$/m);
  for (const [p, text] of notes) {
    for (const rows of tables(scan(text).outside)) for (const row of rows) assert.equal(row.length, rows[0].length, `${p}: ${row.join('|')}`);
  }
});

test('the skill note of a task export is byte for byte the one of the experiment export', () => {
  const path = `wiki/tdd/tdd--${EXP}.md`;
  assert.equal(notesOf(exportFiles(ONE)).get(path), notesOf(exportFiles(FULL)).get(path));
});

test('every engine run gets an outputs note; one that kept nothing says so; cut texts say so', () => {
  const notes = notesOf(exportFiles(FULL));
  assert.match(notes.get(`outputs/bug-fix/bug-fix--${EXP}--off-by-one--without-2.md`), /^This run kept no final text, diff or files\.$/m);
  const x = structuredClone(ONE);
  const run = x.skills[0].tasks[0].runs[0];
  Object.assign(run, { finalText: 'done', finalTextTruncated: true, diff: { text: '+a\n', truncated: true }, filesOmitted: 3 });
  run.files.push({ path: 'bin.dat', text: null, binary: true, truncated: false }, { path: 'big.txt', text: 'x', binary: false, truncated: true });
  const out = notesOf(exportFiles(x)).get(`outputs/tdd/tdd--${EXP}--parse-dates--with-1.md`);
  for (const line of ['The bench cut the final text.', 'The bench cut the diff.', 'Binary, not shown.', 'The bench cut this file.', '3 more files were left out by the bench.']) {
    assert.ok(out.includes(`\n${line}\n`), line);
  }
  assert.ok(!out.includes('This run kept no'));
});

test('a name that fails the registry rule or the part length is left out with a skipped line', () => {
  const bad = structuredClone(ONE);
  bad.experiment.id = 'Bad--Id';
  assert.deepEqual(exportFiles(bad).files, []);
  assert.match(exportFiles(bad).skipped[0], /^experiment "Bad--Id": nothing exported: /);
  const long = structuredClone(ONE);
  long.skills[0].tasks[0].task = `t-${'a'.repeat(120)}`;
  const r = exportFiles(long);
  assert.deepEqual(paths(r), [`wiki/tdd/tdd--${EXP}.md`]);
  assert.match(r.skipped[0], /^task "tdd\/t-a+": left out: its note name /);
  for (const s of r.skipped) assert.ok(s.length <= 500 && !/[\u0000-\u001f\u007f]/.test(s));
});

test('the size budget: a note stays under 4 MB and the export under 128 MB, with lines that say what was cut', () => {
  const x = structuredClone(ONE);
  const big = 'x'.repeat(MB);
  x.skills[0].tasks[0].runs[0].files = Array.from({ length: 20 }, (_, i) => ({ path: `f${i}.txt`, text: big, binary: false, truncated: false }));
  const r = exportFiles(x);
  const out = notesOf(r).get(`outputs/tdd/tdd--${EXP}--parse-dates--with-1.md`);
  assert.ok(Buffer.byteLength(out) <= 4 * MB);
  assert.ok(Buffer.byteLength(out) > 3 * MB, 'the budget is used, not skipped');
  assert.match(out, /^The text of this file is past the export's size budget and is not shown\.$/m);
  assert.ok(r.skipped.some((s) => /parse-dates--with-1\.md: file 20: text left out: past the size budget/.test(s)), r.skipped.join('\n'));
  const all = structuredClone(FULL);
  const part = 'y'.repeat(800 * 1024);
  for (const s of all.skills) for (const t of s.tasks) for (const run of t.runs) run.files = Array.from({ length: 5 }, (_, i) => ({ path: `f${i}.txt`, text: part, binary: false, truncated: false }));
  const total = exportFiles(all).files.reduce((n, f) => n + (f.text === undefined ? 0 : Buffer.byteLength(f.text)), 0);
  assert.ok(total <= 128 * MB && total > 120 * MB, String(total));
});
