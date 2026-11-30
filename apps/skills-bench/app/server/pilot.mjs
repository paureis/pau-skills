// Skills Bench app: a pilot round (a folder of the results folder with a round.json) read as engine records, the way
// apps/skills-bench/design/build-data.mjs makes the design data, so summarizeExperiment gives the same numbers. It
// always uses this repository's registry.json and pilot.json, whatever --settings names. Controls are left out.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPO, parseUsdMicros } from '../../lib/run/common.mjs';
import { loadRegistry } from '../../engine/registry.mjs';
import { loadAllTasks } from '../../engine/tasks.mjs';
import { ARMS } from '../../engine/results.mjs';

const CONTROLS = ['broken', 'empty'];
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const rel = (p) => relative(REPO, p).split('\\').join('/');
const numeric = (dir) => readdirSync(dir).filter((n) => /^[1-9]\d*$/.test(n)).sort((a, b) => Number(a) - Number(b));

/** What a pilot round is not, as build-data.mjs meta says it, plus what it did not keep. */
export const PILOT_NOTES = [
  'The id is a pilot round id, not an engine experiment id.',
  'Isolation and seed are not recorded: the pilot did not record them.',
  'The control arms (broken, empty) are left out: the engine has the arms with and without only.',
  'Spent is the whole pilot round, the control runs and the judge included.',
  'The pilot kept no output, diffs or files of its runs.',
];

/** { experiment, runs, problems } of one pilot round folder. Throws when the round does not match the registry. */
export function readPilot(roundDir) {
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
  return { experiment, runs, problems: [] };
}
