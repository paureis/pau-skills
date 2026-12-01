#!/usr/bin/env node
// A stand-in for the engine in the Skills Bench app's jobs tests (tests/skills-bench-app-jobs.test.mjs): it ignores
// its arguments, prints the engine's Experiment line, then the lines "line 1" to "line 6000" on standard output, and
// exits 0. The app keeps at most 5,000 lines of a job, so the oldest, the Experiment line included, are dropped.
const out = ['Experiment 2026-11-30 in /runs/2026-11-30: 2 runs in 1 pairs'];
for (let i = 1; i <= 6000; i++) out.push(`line ${i}`);
process.stdout.write(`${out.join('\n')}\n`);
