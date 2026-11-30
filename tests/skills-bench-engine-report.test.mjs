// The Skills Bench engine's report (apps/skills-bench/engine/report.mjs) and the rule that results never compare one
// skill with another (decision 39), on the hand-written experiments in tests/fixtures/skills-bench/engine/runs. The
// numbers are the ones worked by hand in tests/skills-bench-engine-stats.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';
import { renderExperimentReport, intervalText } from '../apps/skills-bench/engine/report.mjs';

const RUNS = repo('tests', 'fixtures', 'skills-bench', 'engine', 'runs');
const read = readExperiment(join(RUNS, '2026-11-29'));
const summary = summarizeExperiment(read);
const report = renderExperimentReport(summary);
const lines = report.split('\n');
const headings = (md) => md.split('\n').filter((l) => /^## /.test(l));
const LOW_START = "the with arm started the skill in fewer than half its runs, so the difference says little about the skill's method";

/** The lines of one skill's section, from its heading to the next "## ". */
function section(md, name) {
  const all = md.split('\n');
  const start = all.indexOf(`## Skill \`${name}\``);
  assert.notEqual(start, -1, `no section for ${name}`);
  const end = all.findIndex((l, i) => i > start && /^## /.test(l));
  return all.slice(start, end === -1 ? undefined : end);
}

test('an interval is the signed point, then [lo, hi] to 3 places, or n/a with its flag', () => {
  assert.equal(intervalText(0.056, { lo: -0.013, hi: 0.125, flag: null }), '+0.056 [-0.013, 0.125]');
  assert.equal(intervalText(-0.2, { lo: -0.5, hi: 0.1, flag: null }), '-0.200 [-0.500, 0.100]');
  // Zero, and values that round to zero, carry no sign: never "+0.000" or "-0.000".
  assert.equal(intervalText(0, { lo: -0.00001, hi: 0.0004, flag: null }), '0.000 [0.000, 0.000]');
  assert.equal(intervalText(0.0004, { lo: 0, hi: 1, flag: null }), '0.000 [0.000, 1.000]');
  assert.equal(intervalText(0.0005, { lo: 0, hi: 1, flag: null }), '+0.001 [0.000, 1.000]');
  assert.equal(intervalText(0.3, { lo: 0.3, hi: 0.3, flag: 'no spread' }), '+0.300 [0.300, 0.300] (no spread)');
  assert.equal(intervalText(0.2, { lo: null, hi: null, flag: 'fewer than 2 graded runs' }), '+0.200 n/a (fewer than 2 graded runs)');
  assert.equal(intervalText(null, { lo: null, hi: null, flag: 'no task with both arms' }), 'n/a (no task with both arms)');
});

test('the report holds every number of the fixture, in its own section per skill', () => {
  assert.equal(lines[0], '# Skills Bench experiment `2026-11-29`');
  const tdd = section(report, 'tdd');
  // Runs per task and arm: parse-dates with costs a mean of 100001 (rounded up once), charged 300001 in all.
  assert.ok(tdd.includes('| `parse-dates` | simple | with | 3 | 3 | 0 | 0.667 | 0.800 | 0.400 | 0.667 | 1.000 | $0.100001, $0.100001 | $0.300001 | 60.0, 70 |'), tdd.join('\n'));
  assert.ok(tdd.includes('| `rate-limit` | medium | without | 3 | 2 | 1 | 0.000 | 0.600 | 0.300 | 0.000 | 0.000 | $0.200000, $0.200000 | $0.800000 | 150.0, 200 |'));
  assert.ok(tdd.includes('| `lru-cache` | complex | without | 3 | 0 | 3 | n/a | n/a | n/a | 0.000 | 0.000 | $0.300000, $0.300000 | $0.900000 | 60.0, 60 |'));
  // With minus without per task: Welch on score and outcome, Newcombe on pass rate (no df).
  assert.ok(tdd.includes('| `parse-dates` | simple | +0.400 [-0.053, 0.853] | 4.00 | +0.200 [-0.027, 0.427] | 4.00 | +0.667 [-0.059, 0.939] |'));
  assert.ok(tdd.includes('| `lru-cache` | complex | n/a (fewer than 2 graded runs) | n/a | n/a (fewer than 2 graded runs) | n/a | n/a (fewer than 2 graded runs) |'));
  // Over tasks: all tasks on df 2, simple on df 1, medium is one task with its Welch interval, complex has none.
  assert.ok(tdd.includes('| all tasks | score | 3 | +0.300 [0.052, 0.548] | 2 |  |'));
  assert.ok(tdd.includes('| simple | outcome score | 2 | +0.150 [-0.485, 0.785] | 1 |  |'));
  assert.ok(tdd.includes('| medium | score | 1 | +0.300 [0.052, 0.548] | 2.00 | one task: no paired interval, its Welch interval is shown |'));
  assert.ok(tdd.includes('| complex | score | 0 | n/a (no task with both arms) | n/a |  |'));
  assert.ok(tdd.includes('With arm: 5 of the 10 runs that say started the skill (0.500).'));
  assert.ok(tdd.some((l) => l.includes('Runs per arm to detect a difference of 0.15') && l.includes(': 17.')), tdd.join('\n'));
  assert.ok(tdd.some((l) => l.includes('136 runs') && l.includes('$23.800000')));
  const bug = section(report, 'bug-fix');
  assert.ok(bug.includes('| all tasks | outcome score | 2 | +0.300 [0.300, 0.300] (no spread) | 1 |  |'), bug.join('\n'));
  assert.ok(bug.includes('| all tasks | score | 2 | +0.450 [-0.185, 1.085] | 1 |  |'));
  assert.ok(bug.includes(`With arm: 2 of the 6 runs that say started the skill (0.333). Flag: ${LOW_START}.`));
  // The start-rate flag is in bug-fix only: tdd's rate is exactly one half.
  assert.equal(report.split(LOW_START).length - 1, 1);
  assert.doesNotMatch(report, /[\u2013\u2014]/);
});

test('the problems are listed, and "None." when there are none', () => {
  const p = renderExperimentReport(summarizeExperiment(readExperiment(join(RUNS, '2026-11-29-2'))));
  assert.ok(p.includes('- `tdd/t1/with/6/result.json: difficulty is "medium" but experiment.json says "simple"; left out`'), p);
  assert.ok(p.includes('- `tdd/t1/broken is not an arm (with, without); left out`'));
  assert.ok(p.includes('| all tasks | score | 1 | +0.500 n/a (fewer than 2 tasks) | n/a |  |'));
  assert.ok(p.includes('| simple | score | 1 | +0.500 n/a (fewer than 2 graded runs) | n/a | one task: no paired interval, its Welch interval is shown |'));
  const at = lines.indexOf('## Problems');
  assert.deepEqual(lines.slice(at, at + 3), ['## Problems', '', 'None.']);
});

test('text from the experiment loses its en and em dashes, backticks and pipes', () => {
  // The dashes are written as escapes, so this file holds none itself.
  const odd = renderExperimentReport({ ...summary, problems: ['a \u2013 b \u2014 c `d` e | f'] });
  assert.ok(odd.includes('- `a - b - c  d  e / f`'), odd);
  assert.doesNotMatch(odd, /[\u2013\u2014]/);
});

// The same experiment with the results of the two skills swapped: every run and task of tdd now says bug-fix, and the
// other way round. experiment.json's own order of skills stays.
const SWAP = { tdd: 'bug-fix', 'bug-fix': 'tdd' };
const swapped = {
  experiment: { ...read.experiment, tasks: read.experiment.tasks.map((t) => ({ ...t, skill: SWAP[t.skill] })) },
  runs: read.runs.map((r) => ({ ...r, skill: SWAP[r.skill] })),
  problems: read.problems,
};

test('no comparison: sections in name order, whatever the results say', () => {
  const other = renderExperimentReport(summarizeExperiment(swapped));
  // experiment.json lists tdd first and tdd's mean difference (0.3) is below bug-fix's (0.45): neither decides.
  assert.deepEqual(Object.keys(summary.skills), ['tdd', 'bug-fix']);
  const expected = ['## Problems', '## Skill `bug-fix`', '## Skill `tdd`'];
  assert.deepEqual(headings(report), expected);
  assert.deepEqual(headings(other), expected);
  assert.notEqual(other, report, 'the swap moved the results');
  assert.ok(section(other, 'tdd').includes('| all tasks | score | 2 | +0.450 [-0.185, 1.085] | 1 |  |'));
});

test('no comparison: no table row names two skills', () => {
  for (const md of [report, renderExperimentReport(summarizeExperiment(swapped))]) {
    const rows = md.split('\n').filter((l) => l.startsWith('|'));
    assert.ok(rows.length > 20);
    for (const row of rows) {
      const named = ['`tdd`', '`bug-fix`'].filter((name) => row.includes(name));
      assert.ok(named.length < 2, row);
    }
  }
});

test('no comparison: nothing in the summary outside skills.<name> depends on more than one skill', () => {
  assert.deepEqual(Object.keys(summary), ['format', 'experiment', 'level', 'problems', 'skills']);
  for (const k of Object.values(summary.skills)) {
    assert.deepEqual(Object.keys(k), ['skill', 'source', 'tasksDir', 'tasks', 'paired', 'byDifficulty', 'startRate', 'plan']);
  }
  // Change every bug-fix result: what sits outside skills, and all of tdd, stays the same.
  const changed = summarizeExperiment({
    ...read,
    runs: read.runs.map((r) => (r.skill === 'bug-fix' && r.grade ? { ...r, skillStarted: true, costMicros: 1, chargedMicros: 1, grade: { ...r.grade, score: 0, outcomeScore: 0, pass: false } } : r)),
  });
  const { skills: a, ...restA } = summary;
  const { skills: b, ...restB } = changed;
  assert.deepEqual(restB, restA);
  assert.deepEqual(b.tdd, a.tdd);
  assert.notDeepEqual(b['bug-fix'], a['bug-fix']);
  // And the same for tdd's results against bug-fix.
  const dropped = summarizeExperiment({ ...read, runs: read.runs.filter((r) => r.skill !== 'tdd') });
  assert.deepEqual(dropped.skills['bug-fix'], summary.skills['bug-fix']);
});
