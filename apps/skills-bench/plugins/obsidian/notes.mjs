// Obsidian export: the three notes. A skill note is one skill in one experiment, built from its summary alone, so it is
// the same in a task export and an experiment export. A task note is one task of that skill, an outputs note one run.
// Every number is with the skill against without it, for this skill only (decision 39); run text goes in fences.
import { ARMS, DIFFICULTIES } from '../../engine/results.mjs';
import {
  Note, frontMatter, num, signed, count, seconds, yesNo, dollars, flag, difficulty, interval, table, callout, NONE,
} from './markdown.mjs';

const head = (b, extra = []) => frontMatter([
  ['skill', b.skill], ['experiment', b.experiment], ['kind', b.kind], ['model', b.facts.model], ['startedAt', b.facts.startedAt],
  ['endedAt', b.facts.endedAt], ['auth', b.facts.auth], ['isolation', b.facts.isolation], ...extra, ['tags', ['skills-bench']],
]);
const pilotNotes = (b, n) => { if (b.pilot) n.add(callout('Pilot round', b.notes)).add('\n'); };
const bounds = (w) => (Number.isFinite(w?.lo) && Number.isFinite(w?.hi) ? `[${num(w.lo)}, ${num(w.hi)}]` : NONE);

/**
 * The note of one skill in one experiment: its paired score interval, by difficulty, its start rate and a row per task
 * of its summary, each named in plain text (a task export writes one task note, so the table links to none).
 * named(task) is true for a task name that may be shown.
 */
export function skillNote(b, summary, named, budget, name) {
  const n = new Note(name, budget);
  n.add(head(b)).add(`# ${b.skill} in ${b.experiment}\n\n`);
  n.add("One skill in one experiment: each number is a task's outcome with this skill against without it, from this skill's runs only.\n\n");
  pilotNotes(b, n);
  const p = summary?.paired?.score ?? {};
  n.add('## Paired score difference over tasks\n\n');
  n.add(`With minus without, the mean of the per-task score differences: ${interval(p.mean, p)} over ${count(p.k)} tasks. Flag: ${flag(p.flag)}.\n\n`);
  n.add('## By difficulty\n\n');
  const by = summary?.byDifficulty ?? {};
  const levels = DIFFICULTIES.filter((d) => Object.hasOwn(by, d)).map((d) => {
    const w = by[d]?.score ?? {};
    return [d, count(w.k), signed(w.mean), bounds(Number.isFinite(w.lo) ? w : w.welch), flag(w.flag)];
  });
  n.add(table(['Difficulty', 'Tasks', 'Mean', 'Interval', 'Flag'], levels)).add('\n');
  const s = summary?.startRate ?? {};
  n.add('## Start rate\n\n');
  n.add(`The with arm started the skill in ${count(s.started)} of ${count(s.runs)} runs that say whether it started: ${num(s.rate)}. Flag: ${flag(s.flag)}.\n\n`);
  n.add('## Tasks\n\n');
  let left = 0;
  const rows = [];
  for (const t of Array.isArray(summary?.tasks) ? summary.tasks : []) {
    if (!named(t?.task)) { left += 1; continue; }
    rows.push([t.task, difficulty(t.difficulty), num(t.arms?.with?.meanScore), num(t.arms?.without?.meanScore),
      interval(t.score?.diff, t.score, true), interval(t.pass?.diff, t.pass, true)]);
  }
  n.add(table(['Task', 'Difficulty', 'With mean score', 'Without mean score', 'Score difference (Welch)', 'Pass rate difference'], rows));
  if (left) n.add(`\nLeft out of this table: ${left} tasks whose names are not registry names.\n`);
  return n.done();
}

/**
 * The note of one task: its prompt, each arm's numbers, the differences and a line per run. runs is
 * [{ run, outputs, raws }]: the outputs note's name (null for a pilot) and the raw copies this export made.
 */
export function taskNote(b, t, st, runs, skillStem, budget, name) {
  const n = new Note(name, budget);
  n.add(head(b, [['task', t.task]])).add(`# ${t.task} with and without ${b.skill} in ${b.experiment}\n\n`);
  n.add(`Skill note: [[${skillStem}]]. Difficulty: ${difficulty(st?.difficulty)}.\n\n`);
  pilotNotes(b, n);
  n.add('## Prompt\n\n');
  if (typeof t.prompt === 'string') n.block(t.prompt, '', 'the prompt', "The prompt is past the export's size budget and is not shown.");
  else n.add('No prompt was recorded.\n');
  n.add('\n## Arms\n\n');
  const arms = ARMS.map((arm) => {
    const a = st?.arms?.[arm] ?? {};
    return [arm, count(a.runs), count(a.graded), count(a.dropouts), count(a.passes), num(a.passRate), num(a.meanScore),
      num(a.startRate), dollars(a.costMeanMicros), seconds(a.secondsMean), flag(a.flag)];
  });
  n.add(table(['Arm', 'Runs', 'Graded', 'Dropouts', 'Passes', 'Pass rate', 'Mean score', 'Start rate', 'Mean cost', 'Mean seconds', 'Flag'], arms));
  n.add('\n## With minus without\n\n');
  n.add(`- Score (Welch): ${interval(st?.score?.diff, st?.score)}. Flag: ${flag(st?.score?.flag)}.\n`);
  n.add(`- Pass rate (Newcombe): ${interval(st?.pass?.diff, st?.pass)}. Flag: ${flag(st?.pass?.flag)}.\n`);
  n.add('\n## Runs\n\n');
  if (!b.pilot) n.add('Raw files are named by their path in the export folder.\n\n');
  const copied = "Raw files (copied here when the bench could; the export's skipped list names any it could not)";
  for (const { run, outputs, raws } of runs) {
    const r = run.record ?? {};
    let line = `- ${run.arm} ${run.n}: score ${num(r.grade?.score)}, pass ${yesNo(r.grade?.pass)}, finished ${yesNo(r.finished)}, `
      + `cost ${dollars(r.costMicros)}, seconds ${seconds(r.seconds)}, skill started ${yesNo(r.skillStarted)}.`;
    if (!b.pilot) line += ` Outputs: ${outputs ? `[[${outputs}]]` : NONE}. ${copied}: ${raws.length ? raws.map((p) => `\`${p}\``).join(', ') : NONE}.`;
    n.add(`${line}\n`);
  }
  return n.done();
}

const CUT = (what) => `The ${what} is past the export's size budget and is not shown.`;

/** The note of one engine run: its final text, diff, files and grade, each piece of run text in its own fence. */
export function outputsNote(b, task, run, taskStem, budget, name) {
  const n = new Note(name, budget);
  const files = Array.isArray(run.files) ? run.files : [];
  n.add(head(b, [['task', task], ['arm', run.arm], ['n', run.n]]));
  n.add(run.arm === 'with' ? `# With ${b.skill} (after)\n\n` : '# Without the skill (before)\n\n');
  n.add(`Run ${run.arm} ${run.n} of [[${taskStem}]].\n\n`);
  if (typeof run.finalText !== 'string' && !run.diff && !files.length && !run.filesOmitted) n.add('This run kept no final text, diff or files.\n\n');
  n.add('## Final text\n\n');
  if (typeof run.finalText === 'string') {
    if (run.finalTextTruncated) n.add('The bench cut the final text.\n\n');
    n.block(run.finalText, '', 'the final text', CUT('final text'));
  } else n.add('No final text was kept.\n');
  n.add('\n## Diff\n\n');
  if (typeof run.diff?.text === 'string') {
    if (run.diff.truncated) n.add('The bench cut the diff.\n\n');
    n.block(run.diff.text, 'diff', 'the diff', CUT('diff'));
  } else n.add('No diff was kept.\n');
  n.add('\n## Files\n\n');
  for (const [i, f] of files.entries()) {
    if (n.spent) { n.filesLeftOut(); break; }
    n.add(`### File ${i + 1}\n\n`);
    n.block(String(f.path), '', `file ${i + 1}: path`, CUT('path of this file')).add('\n');
    if (f.binary || typeof f.text !== 'string') n.add('Binary, not shown.\n\n');
    else {
      if (f.truncated) n.add('The bench cut this file.\n\n');
      n.block(f.text, '', `file ${i + 1}: text`, CUT('text of this file')).add('\n');
    }
  }
  if (!files.length) n.add('No files were kept.\n\n');
  if (run.filesOmitted) n.add(`${count(run.filesOmitted)} more files were left out by the bench.\n\n`);
  const r = run.record ?? {};
  n.add('## Grade\n\n');
  n.add(`Score ${num(r.grade?.score)}, pass ${yesNo(r.grade?.pass)}, finished ${yesNo(r.finished)}.\n`);
  if (Array.isArray(r.grade?.checks) && r.grade.checks.length) {
    n.add('\nThe checks, as the grader wrote them:\n\n').block(JSON.stringify(r.grade.checks, null, 2), 'json', 'the grade checks', CUT('list of checks'));
  }
  if (typeof r.gradeError === 'string') n.add('\nThe grade error:\n\n').block(r.gradeError, '', 'the grade error', CUT('grade error'));
  return n.done();
}

/**
 * The bytes kept back from run text for the fixed text of every note, so the export cap holds once run text is cut:
 * per note its front matter (names at their longest) and 4 KB, per run line of a task note 3 KB, per table row 512.
 */
export function reserveOf(b, { notes, runs, rows }) {
  const long = 'x'.repeat(128);
  const fixed = Buffer.byteLength(head({ ...b, skill: long }, [['task', long], ['arm', 'without'], ['n', Number.MAX_SAFE_INTEGER]]), 'utf8')
    + (b.pilot ? Buffer.byteLength(callout('Pilot round', b.notes), 'utf8') : 0);
  return notes * (fixed + 4096) + runs * 3072 + rows * 512;
}
