// Skills Bench app: what the API reads. The registry's skills and tasks with each one's last result, the experiments
// of the runs folder and the pilot rounds of the results folder, one experiment's summary, and a task's runs. An
// experiment id is only ever looked up in a fresh listing, never joined raw, and its real path must stay inside its
// folder. Each skill's numbers come from summary.skills[<that skill>] alone: nothing ranks or pools two skills.
import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { REPO, isInside } from '../../lib/run/common.mjs';
import { loadSettings } from '../../engine/args.mjs';
import { loadRegistry, walk } from '../../engine/registry.mjs';
import { loadTasks } from '../../engine/tasks.mjs';
import { readExperiment, ARMS } from '../../engine/results.mjs';
import { summarizeExperiment } from '../../engine/summary.mjs';
import { readPilot, PILOT_NOTES } from './pilot.mjs';
import { finalTextOf, hasFiles, readDiff, runFolder } from './files.mjs';
import { ENGINE_ID, HttpError, bad, checkName } from './security.mjs';
import { byCodeUnit } from './format.mjs';

const PILOT = 'pilot-';
const ROUND = /^[A-Za-z0-9._-]+$/;
const lstatOrNull = (p) => { try { return lstatSync(p); } catch { return null; } };
/** A path for display: relative to the repository root when inside it. */
const shown = (p) => (isInside(resolve(p), REPO) ? relative(REPO, resolve(p)).split('\\').join('/') : resolve(p));

/** The one-line source of a registry entry, as the engine's list command prints it. */
export function sourceLine(from) {
  if (from.repo !== undefined) return `repo ${from.repo}`;
  if (from.folder !== undefined) return `folder ${from.folder}`;
  return `git ${from.git} at ${from.commit} path ${from.path}`;
}

/** The settings and their registry: { settings, registry }, or throws with the reason. */
export function registryOf(settingsFile) {
  const settings = loadSettings(settingsFile);
  return { settings, registry: loadRegistry(settings.registry) };
}

/** The ids of the experiments: engine folders of the runs folder, then pilot-<round> of the results folder. */
export function experimentIds(ctx) {
  const ids = existsSync(ctx.runs) ? readdirSync(ctx.runs).filter((n) => ENGINE_ID.test(n)) : [];
  // A round's name reaches a file name in a header: only a plain name of letters, digits, . _ and - is listed.
  const rounds = existsSync(ctx.results) ? readdirSync(ctx.results).filter((n) => {
    if (!ROUND.test(n) || n === '.' || n === '..') return false;
    const st = lstatOrNull(join(ctx.results, n));
    const round = lstatOrNull(join(ctx.results, n, 'round.json'));
    return st?.isDirectory() && round?.isFile();
  }) : [];
  return [...ids.sort(byCodeUnit), ...rounds.sort(byCodeUnit).map((n) => `${PILOT}${n}`)];
}

/** The folder of a listed id, its real path checked to be inside the real runs or results folder. */
function folderOf(ctx, id) {
  const pilot = id.startsWith(PILOT);
  const base = pilot ? ctx.results : ctx.runs;
  const dir = join(base, pilot ? id.slice(PILOT.length) : id);
  const real = realpathSync(dir);
  const realBase = realpathSync(base);
  if (real === realBase || !isInside(real, realBase) || !statSync(real).isDirectory()) {
    throw new Error(`the folder of ${id} leads out of the ${pilot ? 'results' : 'runs'} folder`);
  }
  return { kind: pilot ? 'pilot' : 'engine', dir: real };
}

/** One listed experiment read: { id, kind, dir, read, notes }. Throws an Error with the reason it cannot be read. */
function load(ctx, id) {
  const { kind, dir } = folderOf(ctx, id);
  const read = kind === 'pilot' ? readPilot(dir) : readExperiment(dir);
  return { id, kind, dir, read, notes: kind === 'pilot' ? [...PILOT_NOTES] : [] };
}

/** An experiment by id, or a 400 (bad id) or 404 (not listed). A folder that cannot be read is a 400 with its reason. */
export function findExperiment(ctx, id) {
  if (typeof id !== 'string' || !experimentIds(ctx).includes(id)) {
    const looks = typeof id === 'string' && (ENGINE_ID.test(id) || /^pilot-[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(id));
    throw looks ? new HttpError(404, 'experiment: not found') : bad('experiment', 'is not an experiment id');
  }
  try { return load(ctx, id); } catch (e) { throw bad('experiment', `cannot be read: ${e.message}`); }
}

const newestFirst = (a, b) => (a.startedAt === b.startedAt ? byCodeUnit(a.id, b.id) : a.startedAt === null ? 1 : b.startedAt === null ? -1 : a.startedAt < b.startedAt ? 1 : -1);

/** Every experiment read, newest first by start time: [{ id, kind, loaded | null, error | null, startedAt }]. */
export function readAll(ctx) {
  return experimentIds(ctx).map((id) => {
    try {
      const loaded = load(ctx, id);
      return { id, loaded, error: null, startedAt: loaded.read.experiment.startedAt ?? null };
    } catch (e) {
      return { id, loaded: null, error: e.message, startedAt: null };
    }
  }).sort(newestFirst);
}

/** True when a run of the experiment was aborted (the engine stopped by SIGINT or SIGTERM): it can be resumed. */
const stoppedOf = (read) => read.runs.some((r) => r.aborted === true);

/** GET /api/experiments: each experiment, newest first; one that cannot be read is listed with readError. */
export function listExperiments(ctx) {
  return readAll(ctx).map(({ id, loaded, error }) => {
    const x = loaded?.read.experiment ?? {};
    const skills = loaded ? [...new Set([...Object.keys(x.skills), ...x.tasks.map((t) => t.skill)])].sort(byCodeUnit) : [];
    return {
      id, kind: id.startsWith(PILOT) ? 'pilot' : 'engine', startedAt: x.startedAt ?? null, endedAt: x.endedAt ?? null, model: x.model ?? null, adapter: x.adapter ?? null,
      auth: x.auth ?? null, isolation: x.isolation ?? null, spentMicros: x.spentMicros ?? null, capMicros: x.capMicros ?? null,
      runs: loaded ? loaded.read.runs.length : null, skills, problems: loaded ? loaded.read.problems : [], running: ctx.running(id), stopped: loaded ? stoppedOf(loaded.read) : false, readError: error,
    };
  });
}

/** GET /api/experiments/<id>: { id, kind, notes, running, stopped, summary, problems }. */
export function experimentDetail(ctx, id) {
  const e = findExperiment(ctx, id);
  const summary = summarizeExperiment(e.read);
  return { id, kind: e.kind, notes: e.notes, running: ctx.running(id), stopped: stoppedOf(e.read), summary, problems: summary.problems };
}

/** The model of the newest claude experiment by start time, or null: the app's jobs run claude. No adapter is claude. */
const isClaude = (x) => (x.adapter ?? 'claude') === 'claude';
export const recordedModel = (ctx) => readAll(ctx).find((r) => r.loaded && isClaude(r.loaded.read.experiment))?.loaded.read.experiment.model ?? null;

/** A skill and task of an experiment, checked: both must be one of its tasks. */
export function taskOf(e, skill, task) {
  checkName('skill', skill);
  checkName('task', task);
  if (!e.read.experiment.tasks.some((t) => t.skill === skill && t.task === task)) throw new HttpError(404, 'task: not a task of this experiment');
}

/**
 * The runs of one task: result.json records with finalText (read by the run's own adapter), truncated, hasDiff and
 * hasFiles; with then without, by n. A pilot run takes the round's adapter.
 */
export function taskRuns(e, skill, task) {
  taskOf(e, skill, task);
  const mine = e.read.runs.filter((r) => r.skill === skill && r.task === task);
  return ARMS.flatMap((arm) => mine.filter((r) => r.arm === arm).sort((a, b) => a.n - b.n)).map((r) => {
    if (e.kind === 'pilot') return { ...r, adapter: e.read.experiment.adapter, finalText: null, truncated: false, hasDiff: false, hasFiles: false };
    const dir = runFolder(e.dir, skill, task, r.arm, r.n);
    return { ...r, ...finalTextOf(dir, r.adapter), hasDiff: readDiff(dir) !== null, hasFiles: hasFiles(dir) };
  });
}

/** The folder of one run of an engine experiment that has a result. */
export function runDirOf(e, skill, task, arm, n) {
  taskOf(e, skill, task);
  if (e.kind === 'pilot') throw new HttpError(404, 'run: the pilot kept no output, diffs or files');
  if (!e.read.runs.some((r) => r.skill === skill && r.task === task && r.arm === arm && r.n === n)) throw new HttpError(404, 'run: not found');
  return runFolder(e.dir, skill, task, arm, n);
}

/**
 * The last result of each skill and its tasks, from the newest experiment by start time that holds the skill, whatever
 * its adapter, with that adapter named. Nothing compares it with another adapter's result (decision 39).
 */
function lastOf(all, name) {
  for (const { loaded } of all) {
    if (!loaded) continue;
    const x = loaded.read.experiment;
    if (!Object.hasOwn(x.skills, name) && !x.tasks.some((t) => t.skill === name)) continue;
    const k = summarizeExperiment(loaded.read).skills[name];
    return { id: loaded.id, startedAt: x.startedAt ?? null, adapter: x.adapter ?? null, k };
  }
  return null;
}

/** GET /api/skills: { skills, problems }, skills in name order by code unit. */
export function listSkills(ctx) {
  let found;
  try { found = registryOf(ctx.settings); } catch (e) { return { skills: [], problems: [e.message] }; }
  const { settings, registry } = found;
  const all = readAll(ctx);
  const problems = [];
  const entries = [...registry.skills].sort((a, b) => byCodeUnit(a.name, b.name));
  const skills = entries.map((entry) => {
    const loaded = loadTasks(entry);
    problems.push(...loaded.problems);
    const last = lastOf(all, entry.name);
    const tasks = loaded.tasks.map((t) => {
      const s = last?.k.tasks.find((y) => y.task === t.id);
      return {
        id: t.id, difficulty: t.difficulty, summary: t.summary, priceMicros: settings.priceMicros[t.difficulty],
        last: s ? { experiment: last.id, score: s.score, pass: s.pass, withMeanScore: s.arms.with.meanScore, withoutMeanScore: s.arms.without.meanScore } : null,
      };
    });
    return {
      name: entry.name, source: sourceLine(entry.from), tasksDir: shown(entry.tasksDir), tasks,
      last: last ? { experiment: last.id, startedAt: last.startedAt, adapter: last.adapter, paired: last.k.paired.score, startRate: last.k.startRate } : null,
    };
  });
  return { skills, problems };
}

/** A registry task: the registry entry's task, or a 404. */
export function registryTask(ctx, skill, task) {
  checkName('skill', skill);
  checkName('task', task);
  const { registry } = registryOf(ctx.settings);
  const entry = registry.skills.find((s) => s.name === skill);
  if (!entry) throw new HttpError(404, 'skill: not in the registry');
  const t = loadTasks(entry).tasks.find((y) => y.id === task);
  if (!t) throw new HttpError(404, 'task: not a task of this skill');
  return t;
}

/** GET /api/tasks/<skill>/<task>: { skill, task, difficulty, summary, prompt, startFiles }. */
export function taskDetail(ctx, skill, task) {
  const t = registryTask(ctx, skill, task);
  const startFiles = walk(t.startDir).filter((x) => x.kind === 'file').map((x) => x.rel).sort(byCodeUnit);
  return { skill, task, difficulty: t.difficulty, summary: t.summary, prompt: t.prompt, startFiles };
}

/**
 * The prompt of a task an experiment ran, for the side chat: from the registry the experiment recorded (this
 * repository's for a pilot), or null when it is gone.
 */
export function promptOf(e, skill, task) {
  try {
    const file = e.kind === 'pilot' ? join(REPO, 'apps', 'skills-bench', 'registry.json')
      : isAbsolute(e.read.experiment.registry ?? '') ? e.read.experiment.registry : join(REPO, String(e.read.experiment.registry));
    const entry = loadRegistry(file).skills.find((s) => s.name === skill);
    return entry ? loadTasks(entry).tasks.find((t) => t.id === task)?.prompt ?? null : null;
  } catch {
    return null;
  }
}
