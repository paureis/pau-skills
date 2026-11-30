// REPORT.md for one Skills Bench engine experiment, from the summary that summary.mjs makes. One section per skill,
// in name order, so the order never depends on the results; no table row holds two skills; nothing compares, ranks or
// pools two skills (decision 39). Only fixed text and numbers: names from the experiment go in inline code with
// dashes, backticks and pipes replaced, so a saved report passes tests/style.test.mjs.
import { DIFFICULTIES } from './results.mjs';

const clean = (s) => String(s).replace(/[\u2013\u2014]/g, '-').replace(/[`\r\n]/g, ' ').replace(/\|/g, '/').trim();
const code = (s) => `\`${clean(s ?? 'unknown')}\``;
const missing = (x) => x === null || x === undefined;

/** x to `places` decimals, never "-0.000". */
function num(x, places = 3) {
  if (missing(x)) return 'n/a';
  const v = Number(x.toFixed(places));
  return (Object.is(v, -0) ? 0 : v).toFixed(places);
}

/** A point with a sign when it shows above 0. */
function signed(x) {
  const text = num(x);
  return Number(text) > 0 ? `+${text}` : text;
}

/** "+0.056 [-0.013, 0.125]", with the flag after it; "n/a (<flag>)" in place of the brackets when there is no interval. */
export function intervalText(point, w) {
  if (missing(w.lo)) return [missing(point) ? null : signed(point), `n/a (${w.flag ?? 'no interval'})`].filter(Boolean).join(' ');
  return `${signed(point)} [${num(w.lo)}, ${num(w.hi)}]${w.flag ? ` (${w.flag})` : ''}`;
}

/** Whole micro-dollars as dollars with all six decimals, so nothing is rounded for display. */
function dollars(micros) {
  if (missing(micros)) return 'n/a';
  return `$${Math.floor(micros / 1e6)}.${String(micros % 1e6).padStart(6, '0')}`;
}

const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)];

function header(s) {
  const x = s.experiment;
  const models = Array.isArray(x.modelsReported) && x.modelsReported.length ? x.modelsReported.map(code).join(', ') : 'none';
  return [
    `# Skills Bench experiment ${code(x.id)}`,
    '',
    `Adapter ${code(x.adapter)} (${code(x.adapterVersion)}), auth ${code(x.auth)}, isolation ${code(x.isolation)}. Model requested ${code(x.model)}; models reported ${models}.`,
    `Started ${code(x.startedAt)}, ended ${code(x.endedAt)}. Runs per arm planned: ${x.n ?? 'n/a'}. Seed ${x.seed ?? 'n/a'}, ${x.parallel ?? 'n/a'} runs at a time.`,
    `Spent ${dollars(x.spentMicros)} of a ${dollars(x.capMicros)} cap; the estimate was ${dollars(x.estimateMicros)}.`,
    '',
    `Intervals are ${Math.round(s.level * 100)}%, written as the point and then [low, high]. Scores run from 0 to 1; with minus without above 0 means the runs with the skill scored higher.`,
    'A run with no grade is a dropout: it counts in runs, cost and seconds, never in pass rate or scores.',
    'Each skill has its own section, in name order, and is measured only against its own runs without it: nothing here compares one skill with another.',
    'The methods and their sources are in apps/skills-bench/engine/STATS.md.',
  ];
}

function problems(s) {
  return ['## Problems', '', ...(s.problems.length ? s.problems.map((p) => `- ${code(p)}`) : ['None.'])];
}

function armRows(k) {
  const head = ['Task', 'Difficulty', 'Arm', 'Runs', 'Graded', 'Dropouts', 'Pass rate', 'Mean score', 'Mean outcome',
    'Start rate', 'Mean denials', 'Cost per run (mean, max)', 'Charged', 'Seconds per run (mean, max)'];
  const rows = k.tasks.flatMap((t) => ['with', 'without'].map((arm) => {
    const a = t.arms[arm];
    return [code(t.task), t.difficulty, arm, a.runs, a.graded, a.dropouts, num(a.passRate), num(a.meanScore), num(a.meanOutcomeScore),
      num(a.startRate), num(a.meanDenials), `${dollars(a.costMeanMicros)}, ${dollars(a.costMaxMicros)}`, dollars(a.chargedMicros),
      `${num(a.secondsMean, 1)}, ${a.secondsMax ?? 'n/a'}`];
  }));
  return ['### Runs per task and arm', '', ...table(head, rows)];
}

const dfText = (df, places) => (missing(df) ? 'n/a' : num(df, places));

function taskRows(k) {
  const head = ['Task', 'Difficulty', 'Score (Welch)', 'df', 'Outcome score (Welch)', 'df', 'Pass rate (Newcombe)'];
  const rows = k.tasks.map((t) => [code(t.task), t.difficulty, intervalText(t.score.diff, t.score), dfText(t.score.df, 2),
    intervalText(t.outcome.diff, t.outcome), dfText(t.outcome.df, 2), intervalText(t.pass.diff, t.pass)]);
  return ['### With minus without, per task', '', ...table(head, rows)];
}

function overRow(over, measure, p) {
  // One task: the paired interval does not exist, so that task's Welch interval is shown, and the note says so.
  if (p.welch) return [over, measure, p.k, intervalText(p.welch.diff, p.welch), dfText(p.welch.df, 2), p.flag];
  return [over, measure, p.k, intervalText(p.mean, p), dfText(p.df, 0), ''];
}

function overRows(k) {
  const head = ['Over', 'Measure', 'Tasks (k)', 'Mean difference', 'df', 'Note'];
  const measures = [['score', 'score'], ['outcome', 'outcome score']];
  const rows = [
    ...measures.map(([f, label]) => overRow('all tasks', label, k.paired[f])),
    ...DIFFICULTIES.flatMap((d) => measures.map(([f, label]) => overRow(d, label, k.byDifficulty[d][f]))),
  ];
  return [
    '### With minus without, over tasks', '',
    'The unit is the task: for each task with graded runs in both arms, mean with minus mean without; then a Student t interval on k - 1 df over those tasks.', '',
    ...table(head, rows),
  ];
}

function startRate(k) {
  const r = k.startRate;
  const text = r.rate === null ? `With arm: ${r.flag}.` : `With arm: ${r.started} of the ${r.runs} runs that say started the skill (${num(r.rate)}).${r.flag ? ` Flag: ${r.flag}.` : ''}`;
  return ['### Skill start rate', '', text];
}

function plan(k) {
  const p = k.plan;
  if (p.runsPerArm === null) return ['### Plan for a full round', '', `No plan: ${p.flag}.`];
  return [
    '### Plan for a full round', '',
    `Spread (pooled within-arm sd of score): ${num(p.pooledSd)} over ${p.armsUsed} arms on ${p.pooledDf} df.`,
    `Runs per arm to detect a difference of ${p.delta} at alpha ${p.alpha} and power ${p.power}: ${p.runsPerArm}.${p.flag ? ` Flag: ${p.flag}.` : ''}`,
    `The same ${p.tasks.simple + p.tasks.medium + p.tasks.complex} tasks with and without: ${p.runs} runs, a budget of ${dollars(p.budgetMicros)} at the experiment's price per run (simple ${dollars(p.priceMicros.simple)}, medium ${dollars(p.priceMicros.medium)}, complex ${dollars(p.priceMicros.complex)}).`,
  ];
}

function skillSection(k) {
  const where = [k.source && `source ${code(k.source)}`, k.tasksDir && `tasks ${code(k.tasksDir)}`].filter(Boolean).join(', ');
  return [
    `## Skill ${code(k.skill)}`, '',
    ...(where ? [`${where[0].toUpperCase()}${where.slice(1)}.`, ''] : []),
    ...startRate(k), '', ...armRows(k), '', ...taskRows(k), '', ...overRows(k), '', ...plan(k),
  ];
}

/** The whole report as Markdown. */
export function renderExperimentReport(s) {
  // Name order (code units, not the locale), never the order of the results or of experiment.json.
  const names = Object.keys(s.skills).sort();
  const parts = [header(s), problems(s), ...names.map((name) => skillSection(s.skills[name]))];
  return `${parts.map((p) => p.join('\n')).join('\n\n')}\n`;
}
