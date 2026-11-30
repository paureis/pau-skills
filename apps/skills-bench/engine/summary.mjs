// The numbers of one Skills Bench engine experiment, per skill: per task and arm, with minus without per task, the
// paired difference over tasks (overall and per difficulty), the with arm's start rate and the plan for a full round.
// Every number sits under skills.<name> and is worked out from that skill's runs alone: nothing compares, ranks or
// pools two skills (decision 39). apps/skills-bench/engine/STATS.md describes each method and its source.
import { ARMS, DIFFICULTIES } from './results.mjs';
import { mean, sampleVariance, welchInterval, pairedInterval, newcombeDiff, runsPerArm, FEWER_RUNS, NO_SPREAD } from '../lib/analysis/stats.mjs';

export const LEVEL = 0.95;
export const ALPHA = 0.05;
export const POWER = 0.8;
// Below this sd the paired differences are taken as equal: float noise (0.7 - 0.4 against 0.5 - 0.2) is no spread.
const SPREAD_EPSILON = 1e-12;
export const ONE_TASK = 'one task: no paired interval, its Welch interval is shown';
export const NO_TASK = 'no task with both arms';
export const LOW_START = "the with arm started the skill in fewer than half its runs, so the difference says little about the skill's method";
export const NO_START = 'no with run says whether the skill started';
export const NO_PLAN = 'no with or without arm has 2 or more graded runs, so there is no spread to plan from';

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const maxOf = (xs) => (xs.length ? Math.max(...xs) : null);
// Money: sums stay whole micro-dollars; a mean is rounded up once, here, when it is reported.
const meanMicros = (total, count) => (count ? Math.ceil(total / count) : null);

/** The numbers of one task and arm. A run with grade null is a dropout: in runs, cost and seconds, never in scores. */
export function armOf(runs) {
  const graded = runs.filter((r) => r.grade !== null);
  const passes = graded.filter((r) => r.grade.pass).length;
  const costs = runs.map((r) => r.costMicros).filter((x) => x !== null);
  const seconds = runs.map((r) => r.seconds).filter((x) => x !== null);
  const denials = runs.map((r) => r.denials).filter((x) => Number.isSafeInteger(x) && x >= 0);
  const said = runs.filter((r) => typeof r.skillStarted === 'boolean');
  return {
    runs: runs.length,
    graded: graded.length,
    dropouts: runs.length - graded.length,
    passes,
    passRate: graded.length ? passes / graded.length : null,
    meanScore: mean(graded.map((r) => r.grade.score)),
    meanOutcomeScore: mean(graded.map((r) => r.grade.outcomeScore)),
    startRate: said.length ? said.filter((r) => r.skillStarted).length / said.length : null,
    meanDenials: mean(denials),
    costRuns: costs.length,
    costSumMicros: sum(costs),
    costMeanMicros: meanMicros(sum(costs), costs.length),
    costMaxMicros: maxOf(costs),
    chargedMicros: sum(runs.map((r) => r.chargedMicros)),
    secondsMean: mean(seconds),
    secondsMax: maxOf(seconds),
    scores: graded.map((r) => r.grade.score),
    outcomeScores: graded.map((r) => r.grade.outcomeScore),
    flag: graded.length < 2 ? FEWER_RUNS : null,
  };
}

// The pilot rule (lib/analysis/summary.mjs): no pass-rate interval when an arm has fewer than 2 graded runs.
function passDiff(a, b) {
  if (a.graded < 2 || b.graded < 2) {
    return { diff: a.graded && b.graded ? a.passRate - b.passRate : null, lo: null, hi: null, flag: FEWER_RUNS };
  }
  return newcombeDiff(a.passes, a.graded, b.passes, b.graded, LEVEL);
}

/** The paired t interval, with "no spread" when the sd of the differences is below SPREAD_EPSILON. */
function paired(diffs) {
  const k = diffs.length;
  const p = pairedInterval(diffs, LEVEL);
  if (k >= 2 && Math.sqrt(sampleVariance(diffs)) < SPREAD_EPSILON) return { k, mean: p.mean, lo: p.mean, hi: p.mean, df: k - 1, flag: NO_SPREAD };
  return p;
}

// field is 'score' or 'outcome': the Welch interval of each task, whose diff is with minus without.
function pairedOver(tasks, field) {
  const both = tasks.filter((t) => t[field].diff !== null);
  const diffs = both.map((t) => t[field].diff);
  return { tasks: both.map((t) => t.task), diffs, ...paired(diffs) };
}

function overDifficulty(tasks, field) {
  const p = pairedOver(tasks, field);
  if (p.k === 0) return { ...p, flag: NO_TASK };
  if (p.k === 1) return { ...p, flag: ONE_TASK, welch: tasks.find((t) => t.task === p.tasks[0])[field] };
  return p;
}

function startRateOf(runs) {
  const said = runs.filter((r) => r.arm === 'with' && typeof r.skillStarted === 'boolean');
  const started = said.filter((r) => r.skillStarted).length;
  const rate = said.length ? started / said.length : null;
  return { runs: said.length, started, rate, flag: rate === null ? NO_START : rate < 0.5 ? LOW_START : null };
}

function planOf(planned, tasks, experiment, delta) {
  const arms = tasks.flatMap((t) => ARMS.map((a) => t.arms[a])).filter((a) => a.graded >= 2);
  const counts = Object.fromEntries(DIFFICULTIES.map((d) => [d, planned.filter((t) => t.difficulty === d).length]));
  const out = { delta, alpha: ALPHA, power: POWER, level: LEVEL, tasks: counts, priceMicros: { ...experiment.priceMicros } };
  if (!arms.length) return { ...out, pooledSd: null, pooledDf: null, armsUsed: 0, runsPerArm: null, runs: null, budgetMicros: null, flag: NO_PLAN };
  const pooledDf = sum(arms.map((a) => a.graded - 1));
  const pooledSd = Math.sqrt(sum(arms.map((a) => (a.graded - 1) * sampleVariance(a.scores))) / pooledDf);
  const computed = runsPerArm({ sd: pooledSd, delta, alpha: ALPHA, power: POWER });
  const n = Math.max(2, computed);
  // Whole micro-dollars times whole runs: the budget is exact, with nothing to round.
  const budgetMicros = sum(DIFFICULTIES.map((d) => counts[d] * 2 * n * experiment.priceMicros[d]));
  const flag = computed < 2 ? 'no spread observed: 2 runs per arm is the least that gives an interval' : null;
  return { ...out, pooledSd, pooledDf, armsUsed: arms.length, runsPerArm: n, runs: 2 * n * planned.length, budgetMicros, flag };
}

function skillOf(name, experiment, runs, delta) {
  const planned = experiment.tasks.filter((t) => t.skill === name);
  const mine = runs.filter((r) => r.skill === name);
  const tasks = planned.map((t) => {
    const of = (arm) => armOf(mine.filter((r) => r.task === t.task && r.arm === arm).sort((a, b) => a.n - b.n));
    const arms = { with: of('with'), without: of('without') };
    return {
      task: t.task, difficulty: t.difficulty, status: t.status ?? null, runsPlanned: t.runsPlanned ?? null, runsMade: t.runsMade ?? null,
      arms,
      score: welchInterval(arms.with.scores, arms.without.scores, LEVEL),
      outcome: welchInterval(arms.with.outcomeScores, arms.without.outcomeScores, LEVEL),
      pass: passDiff(arms.with, arms.without),
    };
  });
  const info = Object.hasOwn(experiment.skills, name) ? experiment.skills[name] : {};
  return {
    skill: name,
    source: info.source ?? null,
    tasksDir: info.tasksDir ?? null,
    tasks,
    paired: { score: pairedOver(tasks, 'score'), outcome: pairedOver(tasks, 'outcome') },
    byDifficulty: Object.fromEntries(DIFFICULTIES.map((d) => {
      const inD = tasks.filter((t) => t.difficulty === d);
      return [d, { score: overDifficulty(inD, 'score'), outcome: overDifficulty(inD, 'outcome') }];
    })),
    startRate: startRateOf(mine),
    plan: planOf(planned, tasks, experiment, delta),
  };
}

/** The whole summary of what readExperiment returned. */
export function summarizeExperiment({ experiment: x, runs, problems }, { delta = 0.15 } = {}) {
  const names = [...new Set([...Object.keys(x.skills), ...x.tasks.map((t) => t.skill)])];
  const skills = {};
  for (const name of names) skills[name] = skillOf(name, x, runs, delta);
  const keep = ['id', 'startedAt', 'endedAt', 'adapter', 'adapterVersion', 'auth', 'isolation', 'model', 'modelsReported',
    'n', 'seed', 'parallel', 'capMicros', 'estimateMicros', 'spentMicros', 'hardStopFactor'];
  return {
    format: 'skills-bench-engine-summary/1',
    experiment: Object.fromEntries(keep.map((k) => [k, x[k] ?? null])),
    level: LEVEL,
    problems: [...problems],
    skills,
  };
}
