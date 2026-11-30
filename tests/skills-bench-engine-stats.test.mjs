// The Skills Bench engine's reading and numbers (apps/skills-bench/engine/results.mjs and summary.mjs) on the
// hand-written experiments in tests/fixtures/skills-bench/engine/runs. Every expected value is worked by hand from
// the runs listed in the comments, never from the code. t at 0.975: 12.706205 (df 1), 4.302653 (df 2), 2.776445
// (df 4), from the NIST/SEMATECH table; z(0.975) + z(0.8) = 1.959964 + 0.841621 = 2.801585.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from './helpers.mjs';
import { readExperiment, runProblem } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';

const RUNS = repo('tests', 'fixtures', 'skills-bench', 'engine', 'runs');
const MAIN = join(RUNS, '2026-11-29');
const PROBLEMS = join(RUNS, '2026-11-29-2');
const s = summarizeExperiment(readExperiment(MAIN));

const near = (actual, expected, places, what) => {
  assert.equal(typeof actual, 'number', `${what}: ${actual} is not a number`);
  assert.ok(Math.abs(actual - expected) <= 0.5 * 10 ** -places, `${what}: ${actual} is not ${expected} to ${places} decimals`);
};
const interval = (w, [point, lo, hi], what, field = 'diff') => {
  near(w[field], point, 9, `${what} point`);
  near(w.lo, lo, 4, `${what} lo`);
  near(w.hi, hi, 4, `${what} hi`);
};
const task = (skill, name) => s.skills[skill].tasks.find((t) => t.task === name);
const FEWER = 'fewer than 2 graded runs';

test('the main experiment reads without problems', () => {
  const read = readExperiment(MAIN);
  assert.deepEqual(read.problems, []);
  assert.equal(read.runs.length, 36);
  assert.equal(read.experiment.id, '2026-11-29');
  assert.deepEqual(Object.keys(s.skills), ['tdd', 'bug-fix']);
});

test('per task and arm: runs, dropouts, rates, means, denials, cost, charged and seconds', () => {
  // tdd/parse-dates/with: scores 1.0, 0.8, 0.6 (pass, pass, fail); outcome 0.5, 0.4, 0.3; started true, true,
  // false; denials 0, 1, 2; costs 100000, 100000, 100001 (sum 300001, mean 100000.33 rounded up once to 100001);
  // seconds 50, 60, 70.
  const a = task('tdd', 'parse-dates').arms.with;
  assert.deepEqual([a.runs, a.graded, a.dropouts, a.passes], [3, 3, 0, 2]);
  near(a.passRate, 2 / 3, 9, 'pass rate');
  near(a.meanScore, 0.8, 9, 'mean score');
  near(a.meanOutcomeScore, 0.4, 9, 'mean outcome');
  near(a.startRate, 2 / 3, 9, 'start rate');
  assert.equal(a.meanDenials, 1);
  assert.deepEqual([a.costRuns, a.costSumMicros, a.costMeanMicros, a.costMaxMicros, a.chargedMicros], [3, 300001, 100001, 100001, 300001]);
  assert.deepEqual([a.secondsMean, a.secondsMax, a.flag], [60, 70, null]);
  // tdd/rate-limit/without: 0.6, 0.6 and a run that never finished: no cost, no seconds, no denials, charged its
  // hard stop 400000. Cost mean and max over the two costs 200000; charged 200000 + 200000 + 400000.
  const b = task('tdd', 'rate-limit').arms.without;
  assert.deepEqual([b.runs, b.graded, b.dropouts, b.passes, b.passRate], [3, 2, 1, 0, 0]);
  near(b.meanScore, 0.6, 9, 'mean score');
  near(b.meanOutcomeScore, 0.3, 9, 'mean outcome');
  assert.deepEqual([b.costRuns, b.costMeanMicros, b.costMaxMicros, b.chargedMicros], [2, 200000, 200000, 800000]);
  assert.deepEqual([b.secondsMean, b.secondsMax, b.meanDenials, b.startRate], [150, 200, 0, 0]);
  // tdd/lru-cache: with 0.6, 0.4 and a finished dropout that started the skill; without three finished dropouts.
  // A dropout counts in runs, cost and the start rate, never in pass rate or scores.
  const c = task('tdd', 'lru-cache').arms;
  assert.deepEqual([c.with.runs, c.with.graded, c.with.dropouts, c.with.passRate], [3, 2, 1, 0]);
  near(c.with.meanScore, 0.5, 9, 'lru with mean');
  near(c.with.startRate, 1 / 3, 9, 'lru start rate');
  assert.deepEqual([c.with.costMeanMicros, c.with.chargedMicros], [300000, 900000]);
  assert.deepEqual([c.without.graded, c.without.dropouts, c.without.passRate, c.without.meanScore, c.without.meanOutcomeScore, c.without.flag],
    [0, 3, null, null, null, FEWER]);
  assert.deepEqual([c.without.costMeanMicros, c.without.chargedMicros], [300000, 900000]);
  // slugify/with: started true, false and one run that does not say (null): 1 of 2.
  assert.equal(task('tdd', 'slugify').arms.with.startRate, 0.5);
});

test('per task: Welch intervals on score and outcome, Newcombe on pass rate', () => {
  // parse-dates score: 0.8 - 0.4; variances 0.04 and 0.04, se sqrt(0.04/3 + 0.04/3) = 0.163299, df 4, half
  // 2.776445 x 0.163299 = 0.453392. Outcome: half of each score, so se 0.081650, half 0.226696.
  const p = task('tdd', 'parse-dates');
  interval(p.score, [0.4, -0.0534, 0.8534], 'parse-dates score');
  near(p.score.df, 4, 6, 'parse-dates df');
  interval(p.outcome, [0.2, -0.0267, 0.4267], 'parse-dates outcome');
  // Pass 2 of 3 minus 0 of 3. Wilson 2/3 is 0.207660 to 0.938508, Wilson 0/3 is 0 to 0.561497:
  // lo = 2/3 - sqrt(0.459007^2 + 0.561497^2) = -0.058569, hi = 2/3 + sqrt(0.271841^2 + 0) = 0.938508.
  interval(p.pass, [2 / 3, -0.0586, 0.9385], 'parse-dates pass');
  assert.equal('df' in p.pass, false);
  // slugify: with 0.9, 0.7, 0.5 (variance 0.04) minus without 0.5 x 3 (variance 0): se sqrt(0.04/3) = 0.115470,
  // df 2, half 4.302653 x 0.115470 = 0.496828. Pass 1/3 minus 0/3: Wilson 1/3 is 0.061492 to 0.792340, so
  // lo = 1/3 - sqrt(0.271841^2 + 0.561497^2) = -0.290507, hi = 1/3 + 0.459007 = 0.792340.
  const sl = task('tdd', 'slugify');
  interval(sl.score, [0.2, -0.2968, 0.6968], 'slugify score');
  near(sl.score.df, 2, 6, 'slugify df');
  interval(sl.pass, [1 / 3, -0.2905, 0.7923], 'slugify pass');
  // rate-limit: 1.0, 0.9, 0.8 minus 0.6, 0.6 (the dropout left out): se sqrt(0.01/3) = 0.057735, df 2, half
  // 0.248414. Outcome 0.45 - 0.3, se 0.028868, half 0.124207. Pass 3/3 minus 0/2: Wilson 3/3 from 0.438503, Wilson
  // 0/2 up to 0.657620: lo = 1 - sqrt(0.561497^2 + 0.657620^2) = 0.135279, hi = 1.
  const r = task('tdd', 'rate-limit');
  interval(r.score, [0.3, 0.0516, 0.5484], 'rate-limit score');
  near(r.score.df, 2, 6, 'rate-limit df');
  interval(r.outcome, [0.15, 0.0258, 0.2742], 'rate-limit outcome');
  interval(r.pass, [1, 0.1353, 1], 'rate-limit pass');
  // lru-cache: no graded run without, so no difference at all.
  const l = task('tdd', 'lru-cache');
  assert.deepEqual([l.score.diff, l.score.lo, l.score.flag, l.outcome.diff, l.pass.diff, l.pass.lo, l.pass.flag],
    [null, null, FEWER, null, null, null, FEWER]);
});

test('per skill: the paired difference over tasks with both arms, on k - 1 df', () => {
  // tdd: parse-dates 0.4, slugify 0.2, rate-limit 0.3 (lru-cache has no graded run without, so k = 3). Mean 0.3,
  // variance (0.01 + 0.01 + 0) / 2 = 0.01, se 0.1 / sqrt(3) = 0.057735, half 4.302653 x 0.057735 = 0.248414.
  const t = s.skills.tdd.paired;
  assert.deepEqual([t.score.k, t.score.df, t.score.tasks, t.score.flag], [3, 2, ['parse-dates', 'slugify', 'rate-limit'], null]);
  interval(t.score, [0.3, 0.0516, 0.5484], 'tdd score', 'mean');
  // Outcome diffs 0.2, 0.1, 0.15: mean 0.15, variance 0.0025, se 0.028868, half 0.124207.
  assert.deepEqual([t.outcome.k, t.outcome.df], [3, 2]);
  interval(t.outcome, [0.15, 0.0258, 0.2742], 'tdd outcome', 'mean');
  // bug-fix score diffs 0.4 (off-by-one 0.9 - 0.5) and 0.5 (null-config 0.8 - 0.3): mean 0.45, se 0.05, df 1, half
  // 12.706205 x 0.05 = 0.635310.
  const b = s.skills['bug-fix'].paired;
  assert.deepEqual([b.score.k, b.score.df, b.score.flag], [2, 1, null]);
  interval(b.score, [0.45, -0.1853, 1.0853], 'bug-fix score', 'mean');
  // Per-task Welch, bug-fix: every arm has variance 0.01 on 3 runs, se 0.081650, df 4, half 0.226696.
  interval(task('bug-fix', 'off-by-one').score, [0.4, 0.1733, 0.6267], 'off-by-one score');
  interval(task('bug-fix', 'null-config').outcome, [0.3, 0.0733, 0.5267], 'null-config outcome');
  interval(task('bug-fix', 'off-by-one').pass, [1, 0.2059, 1], 'off-by-one pass');
});

test('all-equal outcome differences give "no spread", even when the floats differ in the last bit', () => {
  // off-by-one outcome 0.7 - 0.4 and null-config 0.5 - 0.2: both 0.3, but as floats 0.3000000000000001 and
  // 0.30000000000000004, so stats.mjs alone would give an interval of width 1e-15. The sd is below 1e-12.
  const o = s.skills['bug-fix'].paired.outcome;
  assert.notEqual(o.diffs[0], o.diffs[1]);
  assert.deepEqual([o.k, o.df, o.flag, o.lo, o.hi], [2, 1, 'no spread', o.mean, o.mean]);
  near(o.mean, 0.3, 9, 'outcome mean');
});

test('per skill and difficulty: 2 tasks on df 1, 1 task shows its Welch interval, 0 tasks says so', () => {
  // tdd simple: parse-dates 0.4 and slugify 0.2: mean 0.3, se 0.1, half 12.706205 x 0.1 = 1.270621. Outcome 0.2 and
  // 0.1: mean 0.15, se 0.05, half 0.635310.
  const d = s.skills.tdd.byDifficulty;
  assert.deepEqual([d.simple.score.k, d.simple.score.df, d.simple.score.tasks], [2, 1, ['parse-dates', 'slugify']]);
  interval(d.simple.score, [0.3, -0.9706, 1.5706], 'simple score', 'mean');
  interval(d.simple.outcome, [0.15, -0.4853, 0.7853], 'simple outcome', 'mean');
  // Medium: rate-limit alone. No paired interval; its Welch intervals are shown, flagged, for score and outcome.
  const one = 'one task: no paired interval, its Welch interval is shown';
  assert.deepEqual([d.medium.score.k, d.medium.score.lo, d.medium.score.flag, d.medium.outcome.flag], [1, null, one, one]);
  near(d.medium.score.mean, 0.3, 9, 'medium mean');
  interval(d.medium.score.welch, [0.3, 0.0516, 0.5484], 'medium Welch score');
  interval(d.medium.outcome.welch, [0.15, 0.0258, 0.2742], 'medium Welch outcome');
  // Complex: lru-cache has no graded run without.
  assert.deepEqual([d.complex.score.k, d.complex.score.mean, d.complex.score.flag], [0, null, 'no task with both arms']);
  assert.deepEqual(Object.keys(d), ['simple', 'medium', 'complex']);
});

test('the with arm start rate, and its flag under one half', () => {
  // tdd with runs: parse-dates true, true, false; slugify true, false, null; rate-limit true, false, null;
  // lru-cache false, false, true (the dropout counts). 10 runs say, 5 started: exactly 0.5, so no flag.
  assert.deepEqual(s.skills.tdd.startRate, { runs: 10, started: 5, rate: 0.5, flag: null });
  // bug-fix with runs: off-by-one true, false, false; null-config false, true, false: 2 of 6.
  const b = s.skills['bug-fix'].startRate;
  assert.deepEqual([b.runs, b.started], [6, 2]);
  near(b.rate, 1 / 3, 9, 'bug-fix rate');
  assert.equal(b.flag, "the with arm started the skill in fewer than half its runs, so the difference says little about the skill's method");
});

test('the plan for a full round: pooled spread per skill, runs per arm, budget from priceMicros', () => {
  // tdd arms with 2 or more graded runs, (n - 1) s^2: parse-dates 0.08 + 0.08, slugify 0.08 + 0, rate-limit with
  // 0.02 and without 0 (2 graded, 1 df), lru-cache with 0.02 (2 graded, 1 df): 0.28 over 2+2+2+2+2+1+1 = 12 df.
  // n = 2 x 2.801585^2 x (0.28 / 12) / 0.15^2 = 16.28, so 17. Budget: 2 x 17 = 34 runs per task, at simple 100000
  // (2 tasks), medium 200000 and complex 300000: 34 x 700000 = 23800000.
  const p = s.skills.tdd.plan;
  near(p.pooledSd, Math.sqrt(0.28 / 12), 9, 'tdd sd');
  assert.deepEqual([p.pooledDf, p.armsUsed, p.runsPerArm, p.runs, p.budgetMicros, p.flag], [12, 7, 17, 136, 23800000, null]);
  assert.deepEqual(p.tasks, { simple: 2, medium: 1, complex: 1 });
  // bug-fix: four arms of variance 0.01 on 2 df: sd 0.1, n = 15.697758 x 0.01 / 0.0225 = 6.98, so 7; 2 x 14 x 100000.
  const b = s.skills['bug-fix'].plan;
  near(b.pooledSd, 0.1, 9, 'bug-fix sd');
  assert.deepEqual([b.pooledDf, b.runsPerArm, b.runs, b.budgetMicros], [8, 7, 28, 2800000]);
  // delta 0.3: 16.28 / 4 = 4.07, so 5.
  assert.equal(summarizeExperiment(readExperiment(MAIN), { delta: 0.3 }).skills.tdd.plan.runsPerArm, 5);
});

test('each left-out result.json is listed, and nothing it holds is counted', () => {
  const read = readExperiment(PROBLEMS);
  const at = (n) => `tdd/t1/with/${n}/result.json`;
  const expected = [
    [at(2), 'skill is "bug-fix" but the folder says "tdd"'],
    [at(3), 'task is "other" but the folder says "t1"'],
    [at(4), 'arm is "without" but the folder says "with"'],
    [at(5), 'n is 6 but the folder says 5'],
    [at(6), 'difficulty is "medium" but experiment.json says "simple"'],
    [at(7), 'costMicros 140000.5 is not a whole number of micro-dollars'],
    [at(8), 'chargedMicros 99 is not costMicros, or hardStopMicros when there is no cost'],
    [at(9), 'costMicros null is not a whole number of micro-dollars'],
    [at(10), 'grade score 1.5 is not from 0 to 1'],
    [at(11), 'grade checks is not a list of checks'],
    [at(12), 'format is "skills-bench-run/1", not "skills-bench-engine-run/1"'],
    [at(13), 'experiment is "2026-11-28" but experiment.json says "2026-11-29-2"'],
  ];
  for (const [file, why] of expected) assert.ok(read.problems.includes(`${file}: ${why}; left out`), `${file}: ${why}\n${read.problems.join('\n')}`);
  assert.ok(read.problems.includes('tdd/t1/broken is not an arm (with, without); left out'));
  assert.ok(read.problems.includes('tdd/t1/without/x/result.json is missing or its folder is not a run number; left out'));
  assert.ok(read.problems.includes('tdd/stray is not a task in experiment.json; left out'));
  assert.equal(read.problems.length, expected.length + 3);
  assert.deepEqual(read.runs.map((r) => `${r.arm}/${r.n}`).sort(), ['with/1', 'without/1']);
  // One graded run per arm: no interval on score, outcome or pass rate (the pilot rule), but the points stay.
  const t = summarizeExperiment(read).skills.tdd.tasks[0];
  assert.deepEqual([t.arms.with.runs, t.arms.without.runs], [1, 1]);
  assert.deepEqual([t.score.diff, t.score.lo, t.score.flag, t.pass.diff, t.pass.lo, t.pass.flag], [0.5, null, FEWER, 1, null, FEWER]);
  const sum = summarizeExperiment(read);
  assert.deepEqual([sum.skills.tdd.paired.score.k, sum.skills.tdd.paired.score.flag], [1, 'fewer than 2 tasks']);
  assert.equal(sum.skills.tdd.plan.runsPerArm, null);
  assert.equal(sum.skills.tdd.plan.flag, 'no with or without arm has 2 or more graded runs, so there is no spread to plan from');
  assert.deepEqual(sum.problems, read.problems);
});

test('a bad experiment.json stops the read', () => {
  const good = JSON.parse(readFileSync(join(PROBLEMS, 'experiment.json'), 'utf8'));
  const cases = [
    [{ format: 'skills-bench-results/1' }, /format is "skills-bench-results\/1"/],
    [{ id: '../up' }, /id "\.\.\/up" is not/],
    [{ n: 0 }, /n 0 is not/],
    [{ tasks: {} }, /tasks list/],
    [{ tasks: [{ skill: 'tdd', task: '../t1', difficulty: 'simple' }] }, /skill and task names/],
    [{ tasks: [{ skill: 'tdd', task: 't1', difficulty: 'hard' }] }, /difficulty "hard"/],
    [{ tasks: [good.tasks[0], good.tasks[0]] }, /twice/],
    [{ priceMicros: { simple: 1.5, medium: 1, complex: 1 } }, /priceMicros/],
    [{ spentMicros: -1 }, /spentMicros -1 is not/],
    [{ skills: { 'bad name': {} } }, /skills is not an object of skill names/],
  ];
  for (const [change, why] of cases) {
    const dir = join(tempDir('skills-bench-engine-'), 'exp');
    cpSync(PROBLEMS, dir, { recursive: true });
    writeFileSync(join(dir, 'experiment.json'), JSON.stringify({ ...good, ...change }));
    assert.throws(() => readExperiment(dir), why, JSON.stringify(change));
  }
  const empty = tempDir('skills-bench-engine-');
  assert.throws(() => readExperiment(empty), /does not exist/);
  mkdirSync(join(empty, 'x'));
  writeFileSync(join(empty, 'x', 'experiment.json'), '{ not json');
  assert.throws(() => readExperiment(join(empty, 'x')), /not readable JSON/);
});

test('a run is checked on its hard stop, seconds, pass and outcome score', () => {
  // tdd/slugify/with/1 of the main experiment, finished and graded, with a cost of 100000.
  const base = JSON.parse(readFileSync(join(MAIN, 'tdd', 'slugify', 'with', '1', 'result.json'), 'utf8'));
  const why = (change) => runProblem({ ...base, ...change }, { skill: 'tdd', task: 'slugify', arm: 'with', n: 1 }, { id: '2026-11-29' }, 'simple');
  const unfinished = { finished: false, costMicros: null, chargedMicros: 200000, grade: null };
  assert.equal(why({}), null);
  // A run with a cost needs no hard stop (E4); a run without one is charged its hard stop, so it must have one.
  assert.equal(why({ hardStopMicros: null }), null);
  assert.equal(why({ hardStopMicros: 1.5 }), 'hardStopMicros 1.5 is not a whole number of micro-dollars');
  assert.equal(why(unfinished), null);
  assert.equal(why({ ...unfinished, hardStopMicros: null }), 'hardStopMicros null is not a whole number of micro-dollars');
  // Seconds may be null only when the run did not finish.
  assert.equal(why({ ...unfinished, seconds: null }), null);
  assert.equal(why({ seconds: null }), 'seconds null is not a number of 0 or more');
  assert.equal(why({ grade: { ...base.grade, pass: 'yes' } }), 'grade is neither null nor an object with a pass true or false');
  assert.equal(why({ grade: { ...base.grade, outcomeScore: 1.5 } }), 'grade outcomeScore 1.5 is not from 0 to 1');
  assert.equal(why({ grade: { ...base.grade, outcomeScore: -0.1 } }), 'grade outcomeScore -0.1 is not from 0 to 1');
});

test('the plan never asks for fewer than 2 runs per arm', () => {
  // One task, every score 0.5 in both arms: sd 0, so the formula gives 0 runs per arm; the plan says 2, and why.
  const r = (arm, n) => ({ skill: 'tdd', task: 't1', arm, n, costMicros: 1, chargedMicros: 1, seconds: 1, denials: 0,
    skillStarted: arm === 'with', grade: { pass: false, score: 0.5, outcomeScore: 0.5, checks: [] } });
  const read = readExperiment(PROBLEMS);
  const flat = summarizeExperiment({ ...read, runs: [r('with', 1), r('with', 2), r('without', 1), r('without', 2)] });
  const p = flat.skills.tdd.plan;
  // 1 simple task, 2 x 2 runs at 100000.
  assert.deepEqual([p.pooledSd, p.runsPerArm, p.runs, p.budgetMicros], [0, 2, 4, 400000]);
  assert.equal(p.flag, 'no spread observed: 2 runs per arm is the least that gives an interval');
});
