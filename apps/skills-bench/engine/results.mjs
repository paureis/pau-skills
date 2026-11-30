// Reads one Skills Bench engine experiment (experiment.json and one result.json per run, the E4 layout) and checks
// every value the engine's statistics use. A bad experiment.json stops the read; a bad run file is left out and
// listed as a problem. apps/skills-bench/engine/STATS.md says what is checked.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const ARMS = ['with', 'without'];
export const DIFFICULTIES = ['simple', 'medium', 'complex'];
const MAX_BYTES = 2_000_000;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const ID = /^\d{4}-\d{2}-\d{2}(-[1-9]\d{0,3})?$/;

const isUnit = (x) => typeof x === 'number' && x >= 0 && x <= 1;
const isMicros = (x) => Number.isSafeInteger(x) && x >= 0;
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const show = (x) => JSON.stringify(x) ?? String(x);

// `label` names the file in a message, so a problem never holds a machine path.
function readJson(file, label) {
  const size = statSync(file).size;
  if (size > MAX_BYTES) throw new Error(`${label} is ${size} bytes; the limit is ${MAX_BYTES}`);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${label} is not readable JSON: ${e.message}`);
  }
}

/** Why an experiment.json cannot be read, or null. */
export function experimentProblem(x) {
  if (!isObject(x)) return 'experiment.json is not an object';
  if (x.format !== 'skills-bench-experiment/1') return `experiment.json format is ${show(x.format)}, not "skills-bench-experiment/1"`;
  if (typeof x.id !== 'string' || !ID.test(x.id)) return `experiment.json id ${show(x.id)} is not <yyyy-mm-dd> or <yyyy-mm-dd>-<n>`;
  if (!Number.isSafeInteger(x.n) || x.n < 1) return `experiment.json n ${show(x.n)} is not a whole number of 1 or more`;
  for (const k of ['capMicros', 'estimateMicros', 'spentMicros']) {
    if (!isMicros(x[k])) return `experiment.json ${k} ${show(x[k])} is not a whole number of micro-dollars`;
  }
  if (!isObject(x.priceMicros) || !DIFFICULTIES.every((d) => isMicros(x.priceMicros[d]))) {
    return `experiment.json priceMicros ${show(x.priceMicros)} has no whole micro-dollars for each of ${DIFFICULTIES.join(', ')}`;
  }
  if (!isObject(x.skills) || !Object.keys(x.skills).every((k) => NAME.test(k) && isObject(x.skills[k]))) {
    return 'experiment.json skills is not an object of skill names';
  }
  if (!Array.isArray(x.tasks)) return 'experiment.json has no tasks list';
  const seen = new Set();
  for (const [i, t] of x.tasks.entries()) {
    if (!isObject(t) || !NAME.test(t.skill ?? '') || !NAME.test(t.task ?? '')) return `experiment.json task ${i + 1} has no usable skill and task names`;
    if (!DIFFICULTIES.includes(t.difficulty)) return `experiment.json task ${t.skill}/${t.task} has difficulty ${show(t.difficulty)}`;
    const key = `${t.skill}/${t.task}`;
    if (seen.has(key)) return `experiment.json lists ${key} twice`;
    seen.add(key);
  }
  return null;
}

function moneyProblem(r) {
  // costMicros is null only when the run did not finish; chargedMicros is costMicros, or the hard stop without one.
  // A run with a cost may have no hard stop (the adapter sets none below one dollar); a run without one needs it.
  if (!isMicros(r.costMicros) && !(r.finished === false && r.costMicros === null)) return `costMicros ${show(r.costMicros)} is not a whole number of micro-dollars`;
  if (!isMicros(r.chargedMicros)) return `chargedMicros ${show(r.chargedMicros)} is not a whole number of micro-dollars`;
  if (!isMicros(r.hardStopMicros) && !(r.costMicros !== null && r.hardStopMicros === null)) return `hardStopMicros ${show(r.hardStopMicros)} is not a whole number of micro-dollars`;
  if (r.chargedMicros !== (r.costMicros ?? r.hardStopMicros)) return `chargedMicros ${show(r.chargedMicros)} is not costMicros, or hardStopMicros when there is no cost`;
  return null;
}

function gradeProblem(g) {
  if (g === null) return null;
  if (!isObject(g) || typeof g.pass !== 'boolean') return 'grade is neither null nor an object with a pass true or false';
  if (!isUnit(g.score)) return `grade score ${show(g.score)} is not from 0 to 1`;
  if (!isUnit(g.outcomeScore)) return `grade outcomeScore ${show(g.outcomeScore)} is not from 0 to 1`;
  const isCheck = (c) => isObject(c) && typeof c.name === 'string' && typeof c.kind === 'string' && typeof c.required === 'boolean' && typeof c.pass === 'boolean';
  if (!Array.isArray(g.checks) || !g.checks.every(isCheck)) return 'grade checks is not a list of checks';
  return null;
}

/** Why a result.json cannot be used, or null. `where` is { skill, task, arm, n } from its folder. */
export function runProblem(r, where, experiment, difficulty) {
  if (!isObject(r)) return 'it is not an object';
  if (r.format !== 'skills-bench-engine-run/1') return `format is ${show(r.format)}, not "skills-bench-engine-run/1"`;
  if (r.experiment !== experiment.id) return `experiment is ${show(r.experiment)} but experiment.json says ${show(experiment.id)}`;
  for (const k of ['skill', 'task', 'arm', 'n']) {
    if (r[k] !== where[k]) return `${k} is ${show(r[k])} but the folder says ${show(where[k])}`;
  }
  if (r.difficulty !== difficulty) return `difficulty is ${show(r.difficulty)} but experiment.json says ${show(difficulty)}`;
  const money = moneyProblem(r);
  if (money) return money;
  if (!(typeof r.seconds === 'number' && r.seconds >= 0) && !(r.finished === false && r.seconds === null)) return `seconds ${show(r.seconds)} is not a number of 0 or more`;
  return gradeProblem(r.grade);
}

const listDirs = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : []);

/** { experiment, runs: [result.json], problems: [text] } from one experiment folder. */
export function readExperiment(dir) {
  const file = join(dir, 'experiment.json');
  if (!existsSync(file)) throw new Error(`${file} does not exist`);
  const experiment = readJson(file, file);
  const bad = experimentProblem(experiment);
  if (bad) throw new Error(bad);
  const problems = [];
  const runs = [];
  const listed = new Set(experiment.tasks.map((t) => `${t.skill}/${t.task}`));
  for (const skill of [...new Set(experiment.tasks.map((t) => t.skill))]) {
    for (const task of listDirs(join(dir, skill))) {
      if (!listed.has(`${skill}/${task}`)) problems.push(`${skill}/${task} is not a task in experiment.json; left out`);
    }
  }
  for (const t of experiment.tasks) {
    const key = `${t.skill}/${t.task}`;
    for (const arm of listDirs(join(dir, t.skill, t.task))) {
      if (!ARMS.includes(arm)) { problems.push(`${key}/${arm} is not an arm (${ARMS.join(', ')}); left out`); continue; }
      const names = listDirs(join(dir, t.skill, t.task, arm)).sort((a, b) => (Number(a) || 0) - (Number(b) || 0));
      for (const nName of names) {
        const rel = `${key}/${arm}/${nName}/result.json`;
        const runFile = join(dir, t.skill, t.task, arm, nName, 'result.json');
        if (!/^[1-9]\d{0,3}$/.test(nName) || !existsSync(runFile)) { problems.push(`${rel} is missing or its folder is not a run number; left out`); continue; }
        let r;
        try { r = readJson(runFile, rel); } catch (e) { problems.push(`${e.message}; left out`); continue; }
        const why = runProblem(r, { skill: t.skill, task: t.task, arm, n: Number(nName) }, experiment, t.difficulty);
        if (why) { problems.push(`${rel}: ${why}; left out`); continue; }
        runs.push(r);
      }
    }
  }
  return { experiment, runs, problems };
}
