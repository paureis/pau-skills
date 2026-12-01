// Shared setup for the Obsidian export plug-in tests (tests/skills-bench-plugin-obsidian*.test.mjs): the 2026-11-29
// fixture copied into a temp runs folder with one run that kept a transcript, a diff and files, the exporter input built
// by the core's exportInput, and readers for the notes: a CommonMark fence scanner, the front matter, the tables and
// the wikilinks outside fences.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from '../../../../helpers.mjs';
import { exportInput } from '../../../../../apps/skills-bench/app/server/plugin-data.mjs';

export const PLUGIN = repo('apps', 'skills-bench', 'plugins', 'obsidian');
export const FIXTURE = repo('tests', 'fixtures', 'skills-bench', 'engine', 'runs', '2026-11-29');
export const EXP = '2026-11-29';
/** Run text that would break out of a short fence and load a frame if it were prose. */
export const EVIL = '<iframe id=a>\n`````\n<iframe id=b>\n';
/** The fixture's skills and tasks, in code-unit order. */
export const TASKS = { 'bug-fix': ['off-by-one', 'null-config'], tdd: ['parse-dates', 'slugify', 'rate-limit', 'lru-cache'] };
export const RUNS = ['with-1', 'with-2', 'with-3', 'without-1', 'without-2', 'without-3'];

/** A temp runs folder holding the fixture; tdd/parse-dates/with/1 kept a transcript, a diff and two files. */
export function runsWithOutput() {
  const dir = tempDir('obsidian-');
  const runs = join(dir, 'runs');
  const results = join(dir, 'results');
  mkdirSync(results);
  cpSync(FIXTURE, join(runs, EXP), { recursive: true });
  const run = join(runs, EXP, 'tdd', 'parse-dates', 'with', '1');
  writeFileSync(join(run, 'transcript.jsonl'), `${JSON.stringify({ type: 'result', result: 'All done.' })}\n`);
  writeFileSync(join(run, 'changes.diff'), '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n');
  mkdirSync(join(run, 'files', 'src'), { recursive: true });
  writeFileSync(join(run, 'files', 'a.txt'), 'alpha\n');
  writeFileSync(join(run, 'files', 'src', 'b.js'), 'export const b = 1;\n');
  return { dir, runs, results };
}

/** The exporter input of a scope (skill and task null for the whole experiment). */
export const inputOf = (d, skill = null, task = null, experiment = EXP, results = d.results) =>
  exportInput({ runs: d.runs, results, settings: null, running: () => false }, { experiment, skill, task });

/** The pilot round's input, read from apps/skills-bench/results. */
export const pilotInput = (d) => inputOf(d, null, null, 'pilot-2026-11-28-5fd5', repo('apps', 'skills-bench', 'results'));

/** The paths a full export of `skill` writes for `tasks`, the copies of tdd/parse-dates/with/1 included. */
export function expected(skill, tasks) {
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

/** A copy of a one-task input with one kind of text set to EVIL in its first run. */
export function evilInput(base, kind) {
  const x = structuredClone(base);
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

/** `n` files of a run, each holding `text`. */
export const filesOf = (n, text, name = 'f') => Array.from({ length: n }, (_, i) => ({ path: `${name}${i}.txt`, text, binary: false, truncated: false }));

/** The text entries of a result as a Map of path to text. */
export const notesOf = (result) => new Map(result.files.filter((f) => Object.hasOwn(f, 'text')).map((f) => [f.path.join('/'), f.text]));

// The fence rules of tests/style.test.mjs: a backtick fence opens with 3 or more and no backtick after it, and closes
// with a line of only the same character, at least as long.
const FENCE_OPEN = /^\s*(`{3,}(?=[^`]*$)|~{3,})/;
const closesFence = (line, fence) => {
  const m = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
  return !!m && m[1][0] === fence[0] && m[1].length >= fence.length;
};

/** A note split by the fence rules: { outside: [lines], blocks: [text of each fenced block] }. */
export function scan(text) {
  const outside = [];
  const blocks = [];
  let fence = null;
  let body = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (fence) {
      if (closesFence(line, fence)) { blocks.push(body.join('\n')); fence = null; body = []; } else body.push(line);
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) { fence = open[1]; continue; }
    outside.push(line);
  }
  if (fence) throw new Error('a fence is never closed');
  return { outside, blocks };
}

/** The front matter lines as [key, raw value] pairs. */
export function frontMatter(text) {
  const lines = text.split('\n');
  if (lines[0] !== '---') throw new Error('no front matter');
  const end = lines.indexOf('---', 1);
  return lines.slice(1, end).map((l) => { const i = l.indexOf(': '); return [l.slice(0, i), l.slice(i + 2)]; });
}

/** The tables of a list of lines: each a list of rows, each row its cells. */
export function tables(lines) {
  const out = [];
  let cur = null;
  for (const l of lines) {
    if (l.startsWith('|')) { if (!cur) out.push((cur = [])); cur.push(l.slice(1, -1).split('|').map((c) => c.trim())); } else cur = null;
  }
  return out;
}

/** The targets of every wikilink in a list of lines. */
export const wikilinks = (lines) => lines.flatMap((l) => [...l.matchAll(/\[\[([^\]]*)\]\]/g)].map((m) => m[1]));

/** The stem of a note path: its file name without .md. */
export const stemOf = (path) => path.split('/').at(-1).replace(/\.md$/, '');
