// The exporter writer (apps/skills-bench/app/server/plugin-write.mjs): the owned folder and its marker, links in the
// way (the file, a parent folder, the owned folder, the marker), part names, case duplicates and path-folder clashes,
// a bad entry last, the caps, copies (a link, over 64 MB, outside the scope, a pilot round), a re-export that
// overwrites and deletes nothing, and nothing outside the owned folder changed. Checks run before any write.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { pluginSandbox, tree } from './fixtures/skills-bench/app/plugin-helpers.mjs';
import { findExperiment } from '../apps/skills-bench/app/server/data.mjs';
import { HttpError } from '../apps/skills-bench/app/server/security.mjs';
import { writeExport, checkTarget, LIMITS, MARKER, MARKER_TEXT, PART, EXTENSIONS } from '../apps/skills-bench/app/server/plugin-write.mjs';

const ALL = { experiment: '2026-11-29', skill: null, task: null };
const TDD = { experiment: '2026-11-29', skill: 'tdd', task: 'parse-dates' };
const text = (...path) => ({ path, text: `${path.join('/')}\n` });
const copy = (name, n = 1, skill = 'tdd', task = 'parse-dates', arm = 'with') => ({ path: ['raw', skill, task, arm, String(n), name], copy: { skill, task, arm, n, name } });

/** A sandbox, its experiment and a function that exports a list of entries into its vault. */
function setup() {
  const s = pluginSandbox();
  const e = findExperiment({ runs: s.runs, results: s.results }, '2026-11-29');
  const realTarget = checkTarget(s.vault, [repo(), s.runs, s.results], 'skills-bench');
  const run = (files, { scope = ALL, limits = LIMITS, skipped = [] } = {}) => writeExport({ realTarget, folder: 'skills-bench', result: { files, skipped }, e, scope, limits });
  const owned = join(s.vault, 'skills-bench');
  return { s, e, run, owned, runDir: join(s.runs, '2026-11-29', 'tdd', 'parse-dates', 'with', '1') };
}
/** The HttpError a call throws: { status, message }. */
function refusal(fn) {
  try { fn(); } catch (err) {
    assert.ok(err instanceof HttpError, err.stack);
    return { status: err.status, message: err.message };
  }
  assert.fail('no refusal');
}

test('a first export makes the owned folder with its marker, then the files; the answer lists them in code-unit order', () => {
  const { s, run, owned } = setup();
  const out = run([text('b.md'), text('a', 'z.txt'), text('A1.json')]);
  assert.deepEqual(out, { folder: owned, files: ['A1.json', 'a/z.txt', 'b.md'], skipped: [] });
  assert.ok(lstatSync(join(owned, MARKER)).isFile());
  assert.equal(readFileSync(join(owned, 'a', 'z.txt'), 'utf8'), 'a/z.txt\n');
  assert.deepEqual(tree(s.vault), ['skills-bench dir', `skills-bench/.skills-bench-export file ${MARKER_TEXT.length}`, 'skills-bench/A1.json file 8', 'skills-bench/a dir', 'skills-bench/a/z.txt file 8', 'skills-bench/b.md file 5']);
});

test('an owned folder without the marker, a marker that is a link, or an owned folder that is a link: 409', () => {
  for (const how of ['no marker', 'marker link', 'folder link', 'a file']) {
    const { s, run, owned } = setup();
    if (how === 'folder link') { mkdirSync(join(s.dir, 'other')); symlinkSync(join(s.dir, 'other'), owned); } else if (how === 'a file') writeFileSync(owned, 'x');
    else {
      mkdirSync(owned);
      if (how === 'marker link') { writeFileSync(join(s.dir, 'm'), ''); symlinkSync(join(s.dir, 'm'), join(owned, MARKER)); }
    }
    const before = tree(s.dir);
    assert.deepEqual(refusal(() => run([text('a.md')])), { status: 409, message: "skills-bench: exists and is not the bench's export folder" }, how);
    assert.deepEqual(tree(s.dir), before, how);
  }
});

test('a target file that is a link: 409, the link still a link and its target unchanged', () => {
  const { s, run, owned } = setup();
  run([text('a.md')]);
  writeFileSync(join(s.dir, 'secret.md'), 'secret');
  symlinkSync(join(s.dir, 'secret.md'), join(owned, 'b.md'));
  const r = refusal(() => run([text('b.md')]));
  assert.equal(r.status, 409);
  assert.match(r.message, /^skills-bench\/b\.md: is a link/);
  assert.ok(lstatSync(join(owned, 'b.md')).isSymbolicLink());
  assert.equal(readlinkSync(join(owned, 'b.md')), join(s.dir, 'secret.md'));
  assert.equal(readFileSync(join(s.dir, 'secret.md'), 'utf8'), 'secret');
});

test('the last entry on a link: 409 at check time, and no earlier entry was written', () => {
  const { s, run, owned } = setup();
  run([text('keep.md')]);
  symlinkSync(join(s.dir, 'nowhere.md'), join(owned, 'last.md'));
  const before = tree(s.vault);
  assert.equal(refusal(() => run([text('first.md'), text('deep', 'second.md'), text('last.md')])).status, 409);
  assert.deepEqual(tree(s.vault), before);
  assert.equal(existsSync(join(s.dir, 'nowhere.md')), false);
});

test('a parent folder that is a link, or a file where a folder must be: 409 and nothing written', () => {
  const { s, run, owned } = setup();
  run([text('keep.md')]);
  mkdirSync(join(s.dir, 'out'));
  symlinkSync(join(s.dir, 'out'), join(owned, 'wiki'));
  writeFileSync(join(owned, 'plain.md'), 'x');
  const before = tree(s.dir);
  const r = refusal(() => run([text('ok.md'), text('wiki', 'x.md')]));
  assert.deepEqual([r.status, /^skills-bench\/wiki: is a link/.test(r.message)], [409, true]);
  assert.equal(refusal(() => run([text('plain.md', 'x.md')])).status, 409);
  assert.deepEqual(tree(s.dir), before);
});

test('part names: .., a dot name, a bad extension, too many parts are refused; capitals are allowed', () => {
  assert.deepEqual(EXTENSIONS, ['.md', '.json', '.jsonl', '.diff', '.txt']);
  assert.ok(PART.test('README.md') && !PART.test('..') && !PART.test('.x'));
  for (const path of [['..', 'a.md'], ['.x', 'a.md'], ['.x.md'], ['x.exe'], ['a', 'b'], [], ['a b.md'], ['a/b.md'], Array.from({ length: 9 }, (_, i) => (i === 8 ? 'a.md' : 'd')), ['x'.repeat(129) + '.md'], [5]]) {
    const { s, run } = setup();
    const r = refusal(() => run([text('first.md'), { path, text: 'x' }]));
    assert.equal(r.status, 500, JSON.stringify(path));
    assert.match(r.message, /^files\[1\]\.path/);
    assert.deepEqual(tree(s.vault), [], 'a fresh vault stays empty: no owned folder, no marker');
  }
  const { run } = setup();
  assert.deepEqual(run([text('Wiki', 'README.md')]).files, ['Wiki/README.md'], 'control');
});

test('a case duplicate, a path equal to a folder, and folders that differ by case: 500 before anything is written', () => {
  for (const files of [[text('wiki', 'a.md'), text('wiki', 'A.md')], [text('a.md'), text('a.md', 'b.md')], [text('a.md', 'b.md'), text('a.md')],
    [text('Wiki', 'x.md'), text('wiki', 'y.md')], [text('same.md'), text('same.md')]]) {
    const { s, run } = setup();
    const r = refusal(() => run(files));
    assert.equal(r.status, 500, JSON.stringify(files));
    assert.match(r.message, /once lower-cased/);
    assert.deepEqual(tree(s.vault), []);
  }
});

test('a bad entry last: 500, nothing written; the shape of an entry and of the result', () => {
  for (const bad of [{ path: ['z.md'], text: 5 }, { path: ['z.md'] }, { path: ['z.md'], text: 'x', copy: {} }, { path: ['z.md'], text: 'x', extra: 1 }, 'z.md', null]) {
    const { s, run } = setup();
    assert.equal(refusal(() => run([text('a.md'), copy('result.json'), bad])).status, 500, JSON.stringify(bad));
    assert.deepEqual(tree(s.vault), []);
  }
  const { s, e } = setup();
  const realTarget = checkTarget(s.vault, [repo()], 'skills-bench');
  for (const result of [[], { files: [] }, { files: [], skipped: [], more: 1 }, { files: {}, skipped: [] }]) {
    assert.equal(refusal(() => writeExport({ realTarget, folder: 'skills-bench', result, e, scope: ALL })).status, 500, JSON.stringify(result));
  }
});

test('the caps, lowered through limits: entries, text per entry, text in all, skipped lines', () => {
  const { run } = setup();
  const lim = (patch) => ({ ...LIMITS, ...patch });
  assert.match(refusal(() => run([text('a.md'), text('b.md'), text('c.md')], { limits: lim({ entries: 2 }) })).message, /^files: at most 2 entries/);
  assert.match(refusal(() => run([{ path: ['a.md'], text: '\u00e9'.repeat(6) }], { limits: lim({ text: 11 }) })).message, /^files\[0\]\.text: is over 11 bytes/);
  assert.match(refusal(() => run([{ path: ['a.md'], text: 'xxxx' }, { path: ['b.md'], text: 'xxxx' }], { limits: lim({ total: 7 }) })).message, /in all/);
  assert.match(refusal(() => run([], { skipped: ['a', 'b'], limits: lim({ skipped: 1 }) })).message, /^skipped: must be a list of at most 1 lines/);
  assert.match(refusal(() => run([], { skipped: ['x'.repeat(501)] })).message, /^skipped\[0\]/);
  assert.match(refusal(() => run([], { skipped: ['a\nb'] })).message, /^skipped\[0\]/);
  assert.equal(LIMITS.entries, 20000);
  assert.equal(LIMITS.text, 16 * 1024 * 1024);
  assert.equal(LIMITS.total, 256 * 1024 * 1024);
  assert.deepEqual(run([text('a.md')], { skipped: ['theirs'] }).skipped, ['theirs'], 'control: a good line is passed on');
});

test('copies: bytes copied; a link, a missing file and one over 64 MB skipped; outside the scope or not a run is a 500', () => {
  const { s, run, owned, runDir } = setup();
  writeFileSync(join(s.dir, 'secret.jsonl'), 'secret');
  symlinkSync(join(s.dir, 'secret.jsonl'), join(runDir, 'transcript.jsonl'));
  writeFileSync(join(runDir, 'changes.diff'), '');
  truncateSync(join(runDir, 'changes.diff'), 64 * 1024 * 1024 + 1);
  const out = run([copy('result.json'), copy('transcript.jsonl'), copy('changes.diff'), copy('result.json', 2, 'tdd', 'parse-dates', 'without'), copy('transcript.jsonl', 2)], { scope: TDD });
  assert.deepEqual(out.files, ['raw/tdd/parse-dates/with/1/result.json', 'raw/tdd/parse-dates/without/2/result.json']);
  assert.equal(out.skipped.length, 3);
  assert.match(out.skipped[0], /transcript\.jsonl: skipped: .*a link/);
  assert.match(out.skipped[1], /changes\.diff: skipped: .*over 67108864 bytes/);
  assert.match(out.skipped[2], /with\/2\/transcript\.jsonl: skipped: .*is missing/);
  assert.equal(readFileSync(join(owned, 'raw', 'tdd', 'parse-dates', 'with', '1', 'result.json'), 'utf8'), readFileSync(join(runDir, 'result.json'), 'utf8'));
  for (const bad of [copy('result.json', 1, 'bug-fix', 'off-by-one'), copy('result.json', 1, 'tdd', 'slugify'), copy('result.json', 99), copy('experiment.json'),
    copy('result.json', 1, 'tdd', 'parse-dates', 'both'), { path: ['x.json'], copy: { skill: 'tdd', task: 'parse-dates', arm: 'with', n: '1', name: 'result.json' } }]) {
    assert.equal(refusal(() => run([bad], { scope: TDD })).status, 500, JSON.stringify(bad));
  }
});

test('a pilot round: every copy is skipped, the notes are written', () => {
  const { s } = setup();
  const e = findExperiment({ runs: s.runs, results: repo('apps', 'skills-bench', 'results') }, 'pilot-2026-11-28-5fd5');
  const r = e.read.runs[0];
  const realTarget = checkTarget(s.vault, [repo()], 'skills-bench');
  const result = { files: [text('note.md'), { path: ['raw', 'result.json'], copy: { skill: r.skill, task: r.task, arm: r.arm, n: r.n, name: 'result.json' } }], skipped: [] };
  const out = writeExport({ realTarget, folder: 'skills-bench', result, e, scope: { experiment: e.id, skill: null, task: null } });
  assert.deepEqual(out.files, ['note.md']);
  assert.match(out.skipped[0], /^raw\/result\.json: skipped: .*pilot round kept no/);
});

test('a re-export overwrites what it writes, deletes nothing, and changes nothing outside the owned folder', () => {
  const { s, run, owned } = setup();
  writeFileSync(join(s.vault, 'mine.md'), 'my own note');
  mkdirSync(join(s.vault, 'notes'));
  run([text('a.md'), text('wiki', 'b.md')]);
  writeFileSync(join(owned, 'stray.md'), 'stray');
  writeFileSync(join(owned, 'a.md'), 'edited by hand');
  const outside = tree(s.dir).filter((l) => !l.startsWith('vault/skills-bench'));
  const out = run([{ path: ['a.md'], text: 'again' }]);
  assert.deepEqual(out.files, ['a.md']);
  assert.equal(readFileSync(join(owned, 'a.md'), 'utf8'), 'again');
  assert.equal(readFileSync(join(owned, 'stray.md'), 'utf8'), 'stray', 'a stray file survives');
  assert.equal(readFileSync(join(owned, 'wiki', 'b.md'), 'utf8'), 'wiki/b.md\n', 'an earlier file survives');
  assert.deepEqual(tree(s.dir).filter((l) => !l.startsWith('vault/skills-bench')), outside);
  assert.ok(!tree(owned).some((l) => l.endsWith('.tmp')), 'no temp file left');
});

test('a path is read once, at check time: a part that changes on a later read never reaches the disk', () => {
  const { s, run, owned } = setup();
  let reads = 0;
  const path = ['wiki', 'x.md'];
  Object.defineProperty(path, 1, { enumerable: true, get: () => (++reads === 1 ? 'checked.md' : 'swapped.md') });
  const out = run([{ path, text: 'x' }]);
  assert.deepEqual(out.files, ['wiki/checked.md']);
  assert.equal(reads, 1);
  assert.deepEqual(tree(owned).filter((l) => l.startsWith('wiki/')), ['wiki/checked.md file 1']);
  assert.ok(!tree(s.vault).some((l) => l.includes('swapped')));
});
