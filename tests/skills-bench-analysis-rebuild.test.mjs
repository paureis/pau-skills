// The Skills Bench analysis against what is committed: REPORT.md of the pilot export rebuilds byte for byte from its
// files, and a result.json whose difficulty is not its task's difficulty in round.json is left out and listed under
// Problems, as a bad run file is (ANALYSIS.md). The mismatch is made in a copy of the hand-written round.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, repo, runNode, tempDir } from './helpers.mjs';
import { readResults, runProblem } from '../apps/skills-bench/lib/analysis/read.mjs';
import { summarize } from '../apps/skills-bench/lib/analysis/summary.mjs';

const ANALYSE = repo('apps', 'skills-bench', 'analyse.mjs');
const EXPORT = join('apps', 'skills-bench', 'results', '2026-11-28-5fd5');
const FIXTURE = repo('tests', 'fixtures', 'skills-bench', 'analysis', '2026-11-28-pilot');
const SEPARATOR = '\n----- summary.json -----\n';
// A medium task of the hand-written round, and one of its runs.
const RUN = join('bug-fix', 'timezone', 'without', '2', 'result.json');
const REL = 'bug-fix/timezone/without/2/result.json';

/** A copy of the hand-written round with `change(result)` applied to RUN; returns its folder. */
function copyRound(change = (r) => r) {
  const dir = join(tempDir('kettle-'), 'round');
  cpSync(FIXTURE, dir, { recursive: true });
  const f = join(dir, RUN);
  writeFileSync(f, JSON.stringify(change(JSON.parse(readFileSync(f, 'utf8'))), null, 2) + '\n');
  return dir;
}

const cell = (s, variant) => s.cells.find((c) => c.skill === 'bug-fix' && c.task === 'timezone' && c.variant === variant);

describe('the committed pilot export', () => {
  test('REPORT.md rebuilds byte for byte, and summary.json follows the separator', () => {
    const r = spawnSync(process.execPath, [join('apps', 'skills-bench', 'analyse.mjs'), EXPORT], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 << 20 });
    assert.equal(r.status, 0, r.stderr);
    const at = r.stdout.indexOf(SEPARATOR);
    assert.ok(at > 0, 'the output has the separator');
    assert.equal(r.stdout.indexOf(SEPARATOR, at + 1), -1, 'one separator only');
    const committed = readFileSync(join(ROOT, EXPORT, 'REPORT.md'), 'utf8');
    assert.equal(r.stdout.slice(0, at), committed, 'the rebuilt REPORT.md differs from the committed one');
    const json = r.stdout.slice(at + SEPARATOR.length);
    // JSON.parse skips leading blank lines, so check the separator ends right where summary.json starts.
    assert.equal(json[0], '{', 'summary.json starts right after the separator');
    const summary = JSON.parse(json);
    assert.deepEqual(summary.problems, []);
  });
});

describe('a result.json with another difficulty than round.json', () => {
  test('the round copy holds a medium task, and every unchanged file is kept', () => {
    const round = JSON.parse(readFileSync(join(FIXTURE, 'round.json'), 'utf8'));
    assert.equal(round.tasks.find((t) => t.skill === 'bug-fix' && t.task === 'timezone').difficulty, 'medium');
    const kept = readResults(copyRound());
    assert.deepEqual(kept.problems, []);
    assert.equal(kept.runs.length, readResults(FIXTURE).runs.length);
    assert.equal(cell(summarize(kept), 'without').runs, 3);
  });

  test('is left out of the counts and listed under Problems', () => {
    const dir = copyRound((r) => ({ ...r, difficulty: 'complex' }));
    const read = readResults(dir);
    assert.deepEqual(read.problems, [`${REL}: difficulty is "complex" but round.json says "medium"; left out`]);
    assert.equal(read.runs.length, readResults(FIXTURE).runs.length - 1);
    const s = summarize(read);
    assert.equal(cell(s, 'without').runs, 2);
    assert.equal(cell(s, 'with').runs, 3);
    const r = runNode(ANALYSE, { args: [dir] });
    assert.equal(r.code, 0, r.stderr);
    const problems = r.stdout.split('## Problems')[1].split('\n## ')[0];
    assert.ok(problems.includes(REL), problems);
    assert.ok(problems.includes('difficulty is'), problems);
  });

  test('a result with no difficulty field is kept', () => {
    const dir = copyRound((r) => { const { difficulty, ...rest } = r; assert.equal(difficulty, 'medium'); return rest; });
    const read = readResults(dir);
    assert.deepEqual(read.problems, []);
    assert.equal(cell(summarize(read), 'without').runs, 3);
  });

  test('runProblem compares the difficulty only when both sides give one', () => {
    const r = JSON.parse(readFileSync(join(FIXTURE, RUN), 'utf8'));
    const where = { skill: 'bug-fix', task: 'timezone', variant: 'without', n: 2 };
    assert.equal(runProblem(r, { ...where, difficulty: 'medium' }), null);
    assert.equal(runProblem(r, where), null, 'no difficulty from the folder: treated as matching');
    assert.equal(runProblem(r, { ...where, difficulty: 'simple' }), 'difficulty is "medium" but round.json says "simple"');
  });
});
