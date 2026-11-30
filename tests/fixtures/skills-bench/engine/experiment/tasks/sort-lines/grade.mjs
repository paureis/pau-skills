#!/usr/bin/env node
// A fixture grader for the engine run tests (tests/skills-bench-engine-run.test.mjs and -e2e.test.mjs), in contract 2
// (apps/skills-bench/FORMAT.md). The fake claude writes made.txt with its arm: a run that made it passes, with a
// score of 1 for "arm with" and 0.5 otherwise, so the two arms differ.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const run = process.argv[process.argv.indexOf('--run') + 1];
const file = join(run, 'made.txt');
const made = existsSync(file) ? readFileSync(file, 'utf8') : null;
const score = made === null ? 0 : made.trim() === 'arm with' ? 1 : 0.5;
console.log(JSON.stringify({
  pass: made !== null, score,
  checks: [{ name: 'made', kind: 'outcome', required: true, pass: made !== null, detail: made === null ? 'no made.txt' : 'made.txt is there' }],
}));
