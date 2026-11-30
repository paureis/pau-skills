#!/usr/bin/env node
// The sample data of the Q47 design prototypes, from the pilot round results/2026-11-28-5fd5/: the pilot's runs as
// engine run records, the engine summary of them (summarizeExperiment), one record per run, each task's prompt and
// file names, and for one task per skill the line diff of its reference fix. Controls (broken, empty) are left out.
//
//   node apps/skills-bench/design/build-data.mjs           writes design/data/*.js
//   node apps/skills-bench/design/build-data.mjs --check   exit 0 when the committed files match, 1 naming a stale one
//
// Each output file is a classic script that sets part of window.BENCH, under 20,000 bytes, with only
// repository-relative paths. The output is deterministic: no time, no random value, a fixed order.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, statSync, realpathSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REPO, parseUsdMicros } from '../lib/run/common.mjs';
import { loadRegistry } from '../engine/registry.mjs';
import { loadAllTasks } from '../engine/tasks.mjs';
import { ARMS } from '../engine/results.mjs';
import { summarizeExperiment } from '../engine/summary.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'data');
const ROUND_DIR = 'apps/skills-bench/results/2026-11-28-5fd5';
const CONTROLS = ['broken', 'empty'];
// One task per skill gets a sample diff: its reference fix, since the pilot kept no diffs.
const DIFF_TASKS = { tdd: 'page-slice', 'bug-fix': 'last-page-missing' };
const DIFF_CAPTION = "the task's reference fix; the pilot kept no diffs";
const MAX_BYTES = 20_000;

const rel = (p) => relative(REPO, p).split('\\').join('/');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const numeric = (dir) => readdirSync(dir).filter((n) => /^[1-9]\d*$/.test(n)).sort((a, b) => Number(a) - Number(b));

function filesUnder(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort(byCodeUnit)) {
    const p = join(dir, name);
    const r = prefix ? `${prefix}/${name}` : name;
    if (statSync(p).isDirectory()) out.push(...filesUnder(p, r));
    else out.push(r);
  }
  return out;
}

/** A unified line diff of a against b (lists of lines), from a small longest common subsequence, 2 lines of context. */
export function lineDiff(a, b, context = 2) {
  const n = a.length;
  const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { ops.push([' ', a[i], i, j]); i++; j++; }
    else if (i < n && (j === m || L[i + 1][j] >= L[i][j + 1])) { ops.push(['-', a[i], i, j]); i++; }
    else { ops.push(['+', b[j], i, j]); j++; }
  }
  const changed = ops.map((o, k) => (o[0] !== ' ' ? k : -1)).filter((k) => k >= 0);
  const lines = [];
  let k = 0;
  while (k < changed.length) {
    const from = Math.max(0, changed[k] - context);
    let to = changed[k];
    while (k < changed.length && changed[k] <= to + 2 * context) { to = changed[k]; k++; }
    const hunk = ops.slice(from, Math.min(ops.length, to + context + 1));
    const oldLen = hunk.filter((o) => o[0] !== '+').length;
    const newLen = hunk.filter((o) => o[0] !== '-').length;
    const oldStart = oldLen ? hunk.find((o) => o[0] !== '+')[2] + 1 : hunk[0][2];
    const newStart = newLen ? hunk.find((o) => o[0] !== '-')[3] + 1 : hunk[0][3];
    lines.push(`@@ -${oldStart},${oldLen} +${newStart},${newLen} @@`, ...hunk.map((o) => `${o[0]}${o[1]}`));
  }
  return lines;
}

const splitLines = (text) => (text === '' ? [] : text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'));

function sampleDiff(taskDir) {
  const files = filesUnder(join(taskDir, 'reference')).map((path) => {
    const start = join(taskDir, 'start', path);
    const before = existsSync(start) ? readFileSync(start, 'utf8') : '';
    const after = readFileSync(join(taskDir, 'reference', path), 'utf8');
    const head = existsSync(start) ? [`--- a/${path}`, `+++ b/${path}`] : ['--- /dev/null', `+++ b/${path}`];
    return { path, status: existsSync(start) ? 'changed' : 'added', lines: [...head, ...lineDiff(splitLines(before), splitLines(after))] };
  });
  return { sample: true, caption: DIFF_CAPTION, files };
}

/** Every output file name and its text. */
export function build() {
  const roundDir = join(REPO, ROUND_DIR);
  const round = readJson(join(roundDir, 'round.json'));
  const pilot = readJson(join(REPO, 'apps', 'skills-bench', 'pilot.json'));
  const registry = loadRegistry(join(REPO, 'apps', 'skills-bench', 'registry.json'));
  const loaded = loadAllTasks(registry);
  if (loaded.problems.length) throw new Error(`the registry tasks have problems:\n${loaded.problems.join('\n')}`);
  const registryTask = new Map(loaded.tasks.map((t) => [`${t.skill}/${t.id}`, t]));

  const priceMicros = {};
  for (const [d, usd] of Object.entries(pilot.usdPerRun)) {
    const micros = parseUsdMicros(usd);
    if (micros === null) throw new Error(`pilot.json usdPerRun.${d} ${JSON.stringify(usd)} is not US dollars`);
    priceMicros[d] = micros;
  }

  const runs = [];
  const tasks = round.tasks.map((t) => {
    const reg = registryTask.get(`${t.skill}/${t.task}`);
    if (!reg) throw new Error(`${t.skill}/${t.task} is in round.json but not in the registry`);
    if (reg.difficulty !== t.difficulty) throw new Error(`${t.skill}/${t.task}: round.json says ${t.difficulty}, the registry ${reg.difficulty}`);
    const taskDir = join(roundDir, t.skill, t.task);
    for (const arm of readdirSync(taskDir)) {
      if (!ARMS.includes(arm) && !CONTROLS.includes(arm)) throw new Error(`${t.skill}/${t.task}/${arm} is neither an arm nor a control`);
    }
    let made = 0;
    for (const arm of ARMS) {
      for (const n of numeric(join(taskDir, arm))) {
        const r = readJson(join(taskDir, arm, n, 'result.json'));
        if (r.variant !== arm || r.n !== Number(n) || r.skill !== t.skill || r.task !== t.task) throw new Error(`${t.skill}/${t.task}/${arm}/${n} does not match its folder`);
        runs.push({
          skill: r.skill, task: r.task, arm: r.variant, n: r.n, difficulty: r.difficulty, runId: r.runId, finished: r.finished,
          seconds: r.seconds, costMicros: r.costMicros, chargedMicros: r.costMicros ?? t.hardStopMicros, hardStopMicros: t.hardStopMicros,
          turns: r.turns, toolCalls: r.toolCalls, denials: r.denials, skillStarted: r.skillStarted, grade: r.grade, gradeError: r.gradeError,
        });
        made += 1;
      }
    }
    const arms = t.variants.filter((v) => ARMS.includes(v)).length;
    return { skill: t.skill, task: t.task, difficulty: t.difficulty, status: t.status, runsPlanned: arms * round.n, runsMade: made, hardStopMicros: t.hardStopMicros };
  });

  const names = [...new Set(registry.skills.map((s) => s.name))].sort(byCodeUnit);
  const skills = {};
  for (const name of names) {
    const entry = registry.skills.find((s) => s.name === name);
    skills[name] = { source: round.variantSources[`${name}/with`] ?? null, tasksDir: rel(entry.tasksDir) };
  }
  const experiment = {
    id: round.roundId, startedAt: round.startedAt, endedAt: round.endedAt, adapter: 'claude', adapterVersion: round.claudeVersion,
    auth: round.auth, isolation: null, model: round.model, modelsReported: round.modelsReported, n: round.n, seed: null,
    parallel: pilot.parallel, capMicros: round.capMicros, estimateMicros: round.estimateMicros, spentMicros: round.spentMicros,
    hardStopFactor: pilot.hardStopFactor, priceMicros, skills, tasks,
  };
  const summary = summarizeExperiment({ experiment, runs, problems: [] });

  const meta = {
    round: round.roundId,
    source: ROUND_DIR,
    idKind: 'a pilot round id, not an engine experiment id',
    notRecorded: { isolation: 'the pilot did not record it', seed: 'the pilot did not record it' },
    controls: 'the control arms (broken, empty) are left out: the engine has the arms with and without only',
    spent: 'spent is the whole pilot round, the control runs and the judge included',
    measured: 'every number, score, cost, time and check detail is measured in the pilot round',
  };

  const taskInfo = {};
  for (const t of [...tasks].sort((a, b) => byCodeUnit(`${a.skill}/${a.task}`, `${b.skill}/${b.task}`))) {
    const reg = registryTask.get(`${t.skill}/${t.task}`);
    taskInfo[`${t.skill}/${t.task}`] = {
      skill: t.skill, task: t.task, difficulty: t.difficulty, summary: reg.summary, prompt: reg.prompt,
      startFiles: filesUnder(reg.startDir), referenceFiles: filesUnder(join(dirname(reg.startDir), 'reference')),
    };
  }
  const diffs = {};
  for (const [skill, task] of Object.entries(DIFF_TASKS).sort((a, b) => byCodeUnit(a[0], b[0]))) {
    diffs[`${skill}/${task}`] = sampleDiff(dirname(registryTask.get(`${skill}/${task}`).startDir));
  }

  const files = new Map();
  const head = (what) => `// Written by build-data.mjs from ${ROUND_DIR}: ${what}. Run it again after a change; never edit by hand.\nwindow.BENCH = window.BENCH || {};\n`;
  const entries = (obj) => Object.entries(obj).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  const { skills: perSkill, ...top } = summary;
  files.set('meta.js', `${head('what the data is')}window.BENCH.meta = {\n${entries(meta)}\n};\nwindow.BENCH.experiment = {\n${entries(experiment)}\n};\n`);
  files.set('summary.js', `${head('the engine summary, all but its skills')}window.BENCH.summary = Object.assign(window.BENCH.summary || {}, {\n${entries(top)}\n});\nwindow.BENCH.summary.skills = window.BENCH.summary.skills || {};\n`);
  for (const name of names) {
    files.set(`summary-${name}.js`, `${head(`the engine summary of ${name}`)}window.BENCH.summary = window.BENCH.summary || {};\nwindow.BENCH.summary.skills = window.BENCH.summary.skills || {};\nwindow.BENCH.summary.skills[${JSON.stringify(name)}] = {\n${entries(perSkill[name])}\n};\n`);
  }
  // One file of runs per task: a skill's runs with their check details pass 20,000 bytes.
  for (const key of Object.keys(taskInfo)) {
    const runsOf = runs.filter((r) => `${r.skill}/${r.task}` === key).sort((a, b) => byCodeUnit(a.arm, b.arm) || a.n - b.n);
    files.set(`runs-${key.replace('/', '-')}.js`, `${head(`one record per run of ${key}`)}window.BENCH.runs = window.BENCH.runs || {};\nwindow.BENCH.runs[${JSON.stringify(key)}] = [\n${runsOf.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n];\n`);
  }
  files.set('tasks.js', `${head('each task, its prompt and file names')}window.BENCH.tasks = {\n${entries(taskInfo)}\n};\n`);
  files.set('diffs.js', `${head(`sample diffs, ${DIFF_CAPTION}`)}window.BENCH.diffs = {\n${entries(diffs)}\n};\n`);

  for (const [name, text] of files) {
    const size = Buffer.byteLength(text);
    if (size > MAX_BYTES) throw new Error(`data/${name} would be ${size} bytes, over ${MAX_BYTES}`);
    if (text.includes(REPO) || /\/(home|Users)\/[^/\s"]+\//.test(text)) throw new Error(`data/${name} would hold an absolute path`);
  }
  return files;
}

function main(argv) {
  const check = argv.includes('--check');
  const unknown = argv.filter((a) => a !== '--check');
  if (unknown.length) { console.error(`unknown argument ${unknown[0]}; use --check or nothing`); return 2; }
  const files = build();
  if (!check) {
    mkdirSync(OUT, { recursive: true });
    for (const [name, text] of files) writeFileSync(join(OUT, name), text);
    console.log(`wrote ${files.size} files in ${rel(OUT)}`);
    return 0;
  }
  const stale = [];
  for (const [name, text] of files) {
    const p = join(OUT, name);
    if (!existsSync(p) || readFileSync(p, 'utf8') !== text) stale.push(`${rel(p)} is stale or missing`);
  }
  const extra = existsSync(OUT) ? readdirSync(OUT).filter((n) => !files.has(n)) : [];
  for (const n of extra) stale.push(`${rel(join(OUT, n))} is not written by build-data.mjs`);
  if (stale.length) {
    console.error(`${stale.join('\n')}\nRun node apps/skills-bench/design/build-data.mjs to write them again.`);
    return 1;
  }
  console.log(`data is up to date: ${files.size} files in ${rel(OUT)}`);
  return 0;
}

// The real path, so a run through a symbolic link still runs (scripts/build-marketplace.mjs does the same).
const isMain = (() => { try { return import.meta.url === pathToFileURL(realpathSync.native(process.argv[1])).href; } catch { return false; } })();
if (isMain) process.exitCode = main(process.argv.slice(2));
