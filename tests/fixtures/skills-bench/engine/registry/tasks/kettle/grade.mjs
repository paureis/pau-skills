#!/usr/bin/env node
// A fixture grader for the engine registry tests, in contract 2 (apps/skills-bench/FORMAT.md). The tests only check that
// it exists; it passes every run.
console.log(JSON.stringify({ pass: true, score: 1, checks: [{ name: 'ran', kind: 'outcome', required: true, pass: true, detail: 'the run ended' }] }));
