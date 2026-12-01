// Obsidian export plug-in for Skills Bench: one experiment, or one task of one skill, as notes and raw copies in the
// raw, wiki and outputs layout of an Obsidian vault. A pure function of its input: it reads no file and opens no
// connection; the core checks the result and writes it. Every path part is a checked name or a fixed word.
// apps/skills-bench/app/PLUGINS.md is the contract; README.md in this folder says what it writes.
import { PART } from '../../app/server/plugin-write.mjs';
import { byCodeUnit } from '../../app/server/format.mjs';
import { NAME } from '../../engine/registry.mjs';
import { ARMS } from '../../engine/results.mjs';
import { quote, BUDGET } from './markdown.mjs';
import { skillNote, taskNote, outputsNote, reserveOf } from './notes.mjs';

export const contract = 'skills-bench-plugin/1';

const MAX_SKIPPED = 1000;
const NOT_A_NAME = 'not a registry name (lowercase letters and digits, words joined by single -)';
const TWICE = 'left out: the input names it twice';
const isName = (s) => typeof s === 'string' && NAME.test(s) && PART.test(s);
/** A name from the data as it may appear in a skipped line: JSON-quoted, cut, nothing unprintable. */
const shown = (s) => quote(String(s).slice(0, 100));
/** A note's file name when it passes the core's part rule, else null. */
const md = (stem) => (PART.test(`${stem}.md`) ? stem : null);
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * { files, skipped } for one experiment or one task of one skill. limits ({ note, export, slack }, in bytes) is the
 * size budget; the core calls this with the input only, so the default holds there.
 */
export function exportFiles(input, limits = BUDGET) {
  const files = [];
  const skipped = [];
  const skip = (line) => {
    if (skipped.length < MAX_SKIPPED - 1) skipped.push(line.slice(0, 500));
    else if (skipped.length === MAX_SKIPPED - 1) skipped.push('more lines were left out of this list');
  };
  const x = input?.experiment ?? {};
  if (!isName(x.id)) {
    skip(`experiment ${shown(x.id)}: nothing exported: ${NOT_A_NAME}`);
    return { files, skipped };
  }
  const pilot = x.kind === 'pilot';
  if (pilot) skip('pilot round: the pilot kept no transcripts, diffs or files, so raw/ and outputs/ get nothing');
  const common = { experiment: x.id, kind: x.kind, facts: x.facts ?? {}, notes: list(x.notes), pilot };
  const skills = [...list(input.skills)].sort((a, b) => byCodeUnit(String(a?.name), String(b?.name)));
  const counts = { notes: 0, runs: 0, rows: 0 };
  for (const s of skills) {
    counts.rows += list(s?.summary?.tasks).length;
    for (const t of list(s?.tasks)) { counts.notes += 2 + list(t?.runs).length; counts.runs += list(t?.runs).length; }
  }
  counts.notes += skills.length;
  const budget = { limits, used: 0, reserve: reserveOf({ skill: '', ...common }, counts), spent: false, skip };
  const seen = new Set();
  for (const s of skills) {
    if (!isName(s?.name)) { skip(`skill ${shown(s?.name)}: left out: ${NOT_A_NAME}`); continue; }
    if (seen.has(s.name)) { skip(`skill ${shown(s.name)}: ${TWICE}`); continue; }
    seen.add(s.name);
    const skillStem = md(`${s.name}--${x.id}`);
    if (!skillStem) { skip(`skill ${shown(s.name)}: left out: its note name is over 128 characters`); continue; }
    const b = { skill: s.name, ...common };
    files.push({ path: ['wiki', s.name, `${skillStem}.md`], text: skillNote(b, s.summary, isName, budget, `wiki/${s.name}/${skillStem}.md`) });
    const seenTasks = new Set();
    for (const t of list(s.tasks)) {
      const stem = isName(t?.task) ? md(`${skillStem}--${t.task}`) : null;
      if (!stem) { skip(`task ${shown(`${s.name}/${t?.task}`)}: left out: its note name ${isName(t?.task) ? 'is over 128 characters' : `is ${NOT_A_NAME}`}`); continue; }
      if (seenTasks.has(t.task)) { skip(`task ${shown(`${s.name}/${t.task}`)}: ${TWICE}`); continue; }
      seenTasks.add(t.task);
      const runs = [];
      const seenRuns = new Set();
      for (const run of list(t.runs)) {
        if (!ARMS.includes(run?.arm) || !Number.isSafeInteger(run.n) || run.n < 1) {
          skip(`run ${shown(`${s.name}/${t.task}`)}: left out: its arm or number is not one the engine writes`);
          continue;
        }
        const id = `${s.name}/${t.task}/${run.arm}/${run.n}`;
        if (seenRuns.has(id)) { skip(`run ${shown(id)}: ${TWICE}`); continue; }
        seenRuns.add(id);
        if (pilot) { runs.push({ run, outputs: null, raws: [] }); continue; }
        const outputs = md(`${stem}--${run.arm}-${run.n}`);
        if (!outputs) skip(`run ${shown(id)}: no outputs note: its name is over 128 characters`);
        const raws = [];
        const dir = ['raw', s.name, x.id, t.task, run.arm, String(run.n)];
        for (const name of ['result.json', run.hasTranscript === true && 'transcript.jsonl', run.diff ? 'changes.diff' : null].filter(Boolean)) {
          files.push({ path: [...dir, name], copy: { skill: s.name, task: t.task, arm: run.arm, n: run.n, name } });
          raws.push([...dir, name].join('/'));
        }
        if (outputs) {
          const path = `outputs/${s.name}/${outputs}.md`;
          files.push({ path: ['outputs', s.name, `${outputs}.md`], text: outputsNote(b, t.task, run, stem, budget, path) });
        }
        runs.push({ run, outputs, raws });
      }
      const st = list(s.summary?.tasks).find((y) => y?.task === t.task);
      files.push({ path: ['wiki', s.name, `${stem}.md`], text: taskNote(b, t, st, runs, skillStem, budget, `wiki/${s.name}/${stem}.md`) });
    }
  }
  return { files, skipped };
}
