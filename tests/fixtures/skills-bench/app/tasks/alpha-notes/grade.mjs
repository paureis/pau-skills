#!/usr/bin/env node
// A fixture grader for the Skills Bench app tests (tests/skills-bench-app-*.test.mjs). The app never runs it.
console.log(JSON.stringify({ pass: true, score: 1, checks: [{ name: 'made', kind: 'outcome', required: true, pass: true, detail: 'fixture' }] }));
