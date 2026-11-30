// Skills Bench engine: which skills and tasks an experiment runs, the prices, the plan of runs in seeded pairs, and the
// list and plan commands, which call no claude. ENGINE.md has the start rule and the commands.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DIFFICULTIES, microsArg, parseUsdMicros } from '../lib/run/common.mjs';
import { parsePrices } from '../lib/run/config.mjs';
import { loadRegistry, folderHash } from './registry.mjs';
import { loadTasks, loadAllTasks } from './tasks.mjs';
import { loadSettings } from './args.mjs';

/** A refusal: every line is printed after "refused: ", and the command exits 1. */
export class Refused extends Error {
  constructor(...lines) {
    super(lines.join('\n'));
    this.lines = lines;
  }
}

/** fn(), with any Error it throws turned into a refusal. */
export function refusing(fn) {
  try { return fn(); } catch (e) { throw e instanceof Refused ? e : new Refused(e.message); }
}

/** The settings file, or a refusal that lists its problems. */
export const settingsOf = (file) => refusing(() => loadSettings(file));

/** --max-usd as whole micro-dollars above 0, or a refusal. */
export function parseCap(text) {
  const m = text === undefined ? null : parseUsdMicros(text);
  if (!m) throw new Refused(text === undefined ? 'run needs --max-usd <cap in US dollars>: an experiment never starts without a cap' : `--max-usd takes US dollars above 0 with at most 6 decimals: ${text}`);
  return m;
}

/** Whole micro-dollars as exact US dollars, such as $0.15. */
export const usd = (micros) => `$${microsArg(micros)}`;

/**
 * The price of each difficulty: the engine.json default, or the --price given for it when that is higher. parsePrices
 * returns only the difficulties given, so the others keep their default.
 */
export function mergePrices(defaults, priceArgs = []) {
  const cli = refusing(() => parsePrices(priceArgs));
  return Object.fromEntries(DIFFICULTIES.map((d) => [d, Math.max(defaults[d], cli[d] ?? 0)]));
}

/** The hard stop of one run: hardStopFactor x the price of its difficulty, a whole number of at least 1. */
export const hardStopOf = (difficulty, prices, factor) => Math.max(1, factor * prices[difficulty]);

/**
 * sha256 in hex over what a run of a task gets: its prompt, tool rules, allowed words, time limit, slug and difficulty,
 * every file of its start folder (folderHash) and its grader. Resume refuses a task whose hash changed.
 */
export function taskHash(t) {
  const h = createHash('sha256');
  const facts = { prompt: t.prompt, allowTools: t.allowTools, allowWords: t.allowWords, timeoutMin: t.timeoutMin, slug: t.slug, difficulty: t.difficulty };
  h.update(`${JSON.stringify(facts)}\0${folderHash(t.startDir)}\0`);
  h.update(readFileSync(t.grader));
  return h.digest('hex');
}

/** The tools a run of a task may use: its own list, then the settings' list, without duplicates. */
export const toolsOf = (task, settings) => [...new Set([...task.allowTools, ...settings.allowTools])];

/**
 * The registry, the selected skills (entries) and their selected tasks, from --skill and --task. Refuses a registry or
 * task problem, a name that selects nothing, and an empty selection.
 */
export function selectTasks(settings, { skills = [], tasks: ids = [] } = {}) {
  let registry;
  try { registry = loadRegistry(settings.registry); } catch (e) { throw new Refused(e.message); }
  const unknown = skills.filter((s) => !registry.skills.some((e) => e.name === s));
  if (unknown.length) throw new Refused(`--skill names no skill in ${registry.file}: ${unknown.join(', ')}`);
  const picked = skills.length ? registry.skills.filter((e) => skills.includes(e.name)) : registry.skills;
  const loaded = loadAllTasks({ ...registry, skills: picked });
  if (loaded.problems.length) throw new Refused('these tasks have problems (engine/REGISTRY.md):', ...loaded.problems);
  const missing = ids.filter((id) => !loaded.tasks.some((t) => t.id === id));
  if (missing.length) throw new Refused(`--task names no task of the selected skills: ${missing.join(', ')}`);
  const tasks = ids.length ? loaded.tasks.filter((t) => ids.includes(t.id)) : loaded.tasks;
  if (!tasks.length) throw new Refused('no task is selected, so there is nothing to run');
  return { registry, entries: picked.filter((e) => tasks.some((t) => t.skill === e.name)), tasks, warnings: loaded.warnings };
}

/** mulberry32: a small seeded generator of numbers from 0 to below 1. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The runs of an experiment in seeded pairs. Each pair is one with run and one without, of the same task and the same
 * n; the pair order and, within each pair, the arm order are shuffled. A task's n counts its pairs in that order.
 * Returns { pairs: [{ task, runs: [{ task, arm, n }] }], runs, estimate }.
 */
export function makePlan(tasks, { n, seed, prices }) {
  const rand = seeded(seed);
  const pairs = tasks.flatMap((task) => Array.from({ length: n }, () => ({ task })));
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  const count = new Map();
  for (const p of pairs) {
    const k = (count.get(p.task.id) ?? 0) + 1;
    count.set(p.task.id, k);
    const arms = rand() < 0.5 ? ['with', 'without'] : ['without', 'with'];
    p.runs = arms.map((arm) => ({ task: p.task, arm, n: k, pair: p }));
  }
  const estimate = tasks.reduce((a, t) => a + 2 * n * prices[t.difficulty], 0);
  return { pairs, runs: 2 * pairs.length, estimate };
}

/** The one-line source of a registry entry, without resolving it. */
function sourceLine(from) {
  if (from.repo !== undefined) return `repo ${from.repo}`;
  if (from.folder !== undefined) return `folder ${from.folder}`;
  return `git ${from.git} at ${from.commit} path ${from.path}`;
}

/** list: each registry skill, its source and its task ids. Resolves no source. */
export function listCommand(o, out, err) {
  const settings = settingsOf(o.settings);
  const registry = refusing(() => loadRegistry(settings.registry));
  let problems = 0;
  for (const entry of registry.skills) {
    const r = loadTasks(entry);
    out(`${entry.name}  ${sourceLine(entry.from)}`);
    out(`  tasks: ${r.tasks.map((t) => t.id).join(', ') || 'none'}`);
    for (const w of r.warnings) err(`warning: ${w}`);
    for (const p of r.problems) err(`problem: ${p}`);
    problems += r.problems.length;
  }
  return problems ? 1 : 0;
}

/** The lines of a plan: one per task, the prices and hard stops, and the totals. */
export function planLines({ tasks, n, prices, factor, estimate, capMicros }) {
  const lines = ['Task  Difficulty  Runs  Pairs  Price per run  Hard stop per run  Estimate'];
  for (const t of tasks) {
    lines.push(`${t.skill}/${t.id}  ${t.difficulty}  ${2 * n}  ${n}  ${usd(prices[t.difficulty])}  ${usd(hardStopOf(t.difficulty, prices, factor))}  ${usd(2 * n * prices[t.difficulty])}`);
  }
  for (const d of DIFFICULTIES) lines.push(`${d}: price ${usd(prices[d])} per run, hard stop ${usd(hardStopOf(d, prices, factor))} per run`);
  lines.push(`Runs: ${2 * n * tasks.length}`, `Pairs: ${n * tasks.length}`, `Estimate: ${usd(estimate)}`);
  lines.push(capMicros ? `Cap: ${usd(capMicros)}` : 'Cap: none given');
  lines.push("Start rule: a pair starts only when spent + the hard stops of runs in flight + 2 x the pair's hard stop <= the cap.");
  return lines;
}

/** plan: the runs, pairs, estimate and hard stops; refuses an estimate over the cap. Calls no claude. */
export function planCommand(o, out, err) {
  const settings = settingsOf(o.settings);
  const { tasks, warnings } = selectTasks(settings, o);
  for (const w of warnings) err(`warning: ${w}`);
  const capMicros = o.maxUsd === undefined ? null : parseCap(o.maxUsd);
  const n = o.n ?? settings.n;
  const prices = mergePrices(settings.priceMicros, o.prices);
  const estimate = tasks.reduce((a, t) => a + 2 * n * prices[t.difficulty], 0);
  out(`Model: ${o.model}`);
  for (const l of planLines({ tasks, n, prices, factor: settings.hardStopFactor, estimate, capMicros })) out(l);
  if (capMicros && estimate > capMicros) throw new Refused(`the estimate ${usd(estimate)} passes the cap ${usd(capMicros)}`);
  return 0;
}
