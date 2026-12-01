// Obsidian export plug-in for Skills Bench: one experiment, or one task of one skill, as notes and raw copies in the
// raw, wiki and outputs layout of an Obsidian vault. A pure function of its input: it reads no file and opens no
// connection; the core checks the result and writes it. Every path part is a checked name or a fixed word.
// apps/skills-bench/app/PLUGINS.md is the contract; README.md in this folder says what it writes.
import { PART } from '../../app/server/plugin-write.mjs';
import { NAME } from '../../engine/registry.mjs';
import { ARMS } from '../../engine/results.mjs';
import { quote } from './markdown.mjs';
import { skillNote, taskNote, outputsNote } from './notes.mjs';

export const contract = 'skills-bench-plugin/1';

const MAX_SKIPPED = 1000;
const NOT_A_NAME = 'not a registry name (lowercase letters and digits, words joined by single -)';
const isName = (s) => typeof s === 'string' && NAME.test(s) && PART.test(s);
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** A name from the data as it may appear in a skipped line: JSON-quoted, cut, nothing unprintable. */
const shown = (s) => quote(String(s).slice(0, 100));
/** A note's file name when it passes the core's part rule, else null. */
const md = (stem) => (PART.test(`${stem}.md`) ? stem : null);

/** { files, skipped } for one experiment or one task of one skill. */
export function exportFiles(input) {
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
  const budget = { used: 0, skip };
  const seen = new Set();
  const skills = [...(Array.isArray(input.skills) ? input.skills : [])].sort((a, b) => byCodeUnit(String(a?.name), String(b?.name)));
  for (const s of skills) {
    if (!isName(s?.name)) { skip(`skill ${shown(s?.name)}: left out: ${NOT_A_NAME}`); continue; }
    if (seen.has(s.name)) { skip(`skill ${shown(s.name)}: left out: the input names it twice`); continue; }
    seen.add(s.name);
    const skillStem = md(`${s.name}--${x.id}`);
    if (!skillStem) { skip(`skill ${shown(s.name)}: left out: its note name is over 128 characters`); continue; }
    const taskStem = (task) => (isName(task) ? md(`${skillStem}--${task}`) : null);
    const b = { skill: s.name, experiment: x.id, kind: x.kind, facts: x.facts ?? {}, notes: Array.isArray(x.notes) ? x.notes : [], pilot };
    files.push({ path: ['wiki', s.name, `${skillStem}.md`], text: skillNote(b, s.summary, taskStem, budget, `wiki/${s.name}/${skillStem}.md`) });
    const summaryTasks = Array.isArray(s.summary?.tasks) ? s.summary.tasks : [];
    for (const t of Array.isArray(s.tasks) ? s.tasks : []) {
      const stem = taskStem(t?.task);
      if (!stem) { skip(`task ${shown(`${s.name}/${t?.task}`)}: left out: its note name ${isName(t?.task) ? 'is over 128 characters' : `is ${NOT_A_NAME}`}`); continue; }
      const runs = [];
      for (const run of Array.isArray(t.runs) ? t.runs : []) {
        if (!ARMS.includes(run?.arm) || !Number.isSafeInteger(run.n) || run.n < 1) {
          skip(`run ${shown(`${s.name}/${t.task}`)}: left out: its arm or number is not one the engine writes`);
          continue;
        }
        if (pilot) { runs.push({ run, outputs: null, raws: [] }); continue; }
        const outputs = md(`${stem}--${run.arm}-${run.n}`);
        if (!outputs) skip(`run ${shown(`${s.name}/${t.task}/${run.arm}/${run.n}`)}: no outputs note: its name is over 128 characters`);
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
      const st = summaryTasks.find((y) => y?.task === t.task);
      files.push({ path: ['wiki', s.name, `${stem}.md`], text: taskNote(b, t, st, runs, skillStem, budget, `wiki/${s.name}/${stem}.md`) });
    }
  }
  return { files, skipped };
}
