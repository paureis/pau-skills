// Skills Bench engine: one experiment. The checks before anything is written, the experiment folder and its skill
// snapshots, the runs in seeded pairs under the start rule, each run in a throwaway run folder through the adapter,
// graded and saved in the E4 layout, resume, and the kill of running runs on SIGINT and SIGTERM. The records and their
// checks are in records.mjs. ENGINE.md has the runbook; results.mjs reads what this writes.
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { randomInt } from 'node:crypto';
import { REPO, isInside, realOrPlanned } from '../lib/run/common.mjs';
import { gradeRun } from '../lib/run/collect.mjs';
import { claude } from './adapters/claude.mjs';
import { makeRunFolder, saveProduced, removeRunFolder } from './isolation.mjs';
import { loadRegistry, resolveSkill } from './registry.mjs';
import { loadAllTasks } from './tasks.mjs';
import { experimentProblem } from './results.mjs';
import { Refused, refusing, settingsOf, parseCap, selectTasks, mergePrices, hardStopOf, toolsOf, makePlan, usd } from './plan.mjs';
import { EXPERIMENT_FORMAT, NOT_FINISHED, writeResult, writeExperiment, claimExperimentDir, runDir, record, folderRecord } from './records.mjs';

/** A path for a record: relative to the repository root when inside it, else as it is. */
const shown = (p) => (isInside(resolve(p), REPO) ? relative(REPO, resolve(p)).split('\\').join('/') : resolve(p));

/** One run: its run folder, the adapter's run, the grade, what it made, its result.json, then the folder removed. */
async function runOne(ctx, r, signal) {
  const { task, arm, n } = r;
  const name = `${task.skill}/${task.id} ${arm} ${n}`;
  const dir = runDir(ctx, r);
  const withArm = arm === 'with';
  const startedAt = new Date().toISOString();
  let folder = null;
  try {
    let res;
    try {
      folder = makeRunFolder({
        startDir: task.startDir, slug: task.slug,
        install: withArm ? (p) => claude.installSkill(p, ctx.snapshots[task.skill], task.skill) : null,
        forceAdd: withArm ? [claude.skillPath(task.skill)] : [],
      });
      ctx.x.runFolders.push(folder.root);
      ctx.save();
      res = await claude.run({
        project: folder.project, home: folder.home, prompt: task.prompt, model: ctx.x.model, skill: withArm ? task.skill : null,
        allowTools: ctx.tools(task), timeoutMin: task.timeoutMin, maxBudgetMicros: ctx.hardStop(task), plan: ctx.plan,
        env: process.env, passEnv: ctx.passEnv, transcriptFile: join(dir, 'transcript.jsonl'), signal,
      });
    } catch (e) {
      ctx.fail(task, `${name} could not start: ${e.message}`);
      return;
    }
    let rec;
    try {
      const facts = claude.read(readFileSync(join(dir, 'transcript.jsonl'), 'utf8'), { skill: task.skill });
      // A run that was stopped is recorded as not finished, even when its last line made it in.
      const finished = facts.finished && !res.aborted;
      const { grade, gradeError } = finished ? gradeRun(task.grader, task.dir, folder.project) : { grade: null, gradeError: NOT_FINISHED };
      // Without .claude in both arms: an empty .claude/skills/ in the with arm's files would show the arm.
      saveProduced({ project: folder.project, base: folder.base, dest: dir, exclude: ['.claude'] });
      rec = record(ctx, r, {
        facts, finished, startedAt, seconds: res.seconds, exit: res.exit, signal: res.signal, timedOut: res.timedOut,
        aborted: res.aborted, costMicros: facts.costMicros ?? (finished ? ctx.hardStop(task) : null), grade, gradeError,
      });
    } catch (e) {
      ctx.fail(task, `${name} could not be graded or saved: ${e.message}`);
      rec = folderRecord(ctx, r, `the engine could not grade or save this run: ${e.message}`);
    }
    writeResult(join(dir, 'result.json'), rec);
    ctx.add(r, rec);
  } catch (e) {
    ctx.fail(task, `${name}: ${e.message}`);
  } finally {
    if (folder) {
      ctx.x.runFolders = ctx.x.runFolders.filter((f) => f !== folder.root);
      try { ctx.save(); } catch (e) { ctx.err(`could not save experiment.json: ${e.message}`); }
      try { removeRunFolder(folder.root); } catch (e) { ctx.err(`could not remove the run folder ${folder.root}: ${e.message}`); }
    }
  }
}

/** The shared state of one experiment while it runs. */
function makeContext({ dir, x, tasks, pairs, plan, passEnv, settings, snapshots, spent, models, out, err }) {
  const states = new Map(x.tasks.map((t) => [`${t.skill}/${t.task}`, t]));
  const ctx = {
    dir, x, tasks, pairs, plan, passEnv, snapshots, spent, models, out, err,
    capMicros: x.capMicros, parallel: x.parallel,
    state: (task) => states.get(`${task.skill}/${task.id}`),
    hardStop: (task) => hardStopOf(task.difficulty, x.priceMicros, x.hardStopFactor),
    tools: (task) => toolsOf(task, settings),
    save() {
      x.spentMicros = ctx.spent;
      x.modelsReported = [...ctx.models].sort();
      x.endedAt = new Date().toISOString();
      writeExperiment(dir, x);
    },
    fail(task, reason) {
      const t = ctx.state(task);
      if (!t.reason) err(`${task.skill}/${task.id}: failed: ${reason}`);
      t.reason ??= reason;
      t.status = 'failed';
      ctx.save();
    },
    add(r, rec) {
      ctx.spent += rec.chargedMicros;
      if (rec.modelReported) ctx.models.add(rec.modelReported);
      ctx.state(r.task).runsMade += 1;
      r.pair.left = r.pair.left.filter((y) => y !== r);
      ctx.save();
      const grade = rec.grade ? `grade ${rec.grade.pass ? 'pass' : 'fail'}, score ${rec.grade.score}` : `no grade (${rec.gradeError})`;
      out(`${r.task.skill}/${r.task.id} ${r.arm} ${r.n}: ${rec.finished ? 'finished' : 'did not finish'}, charged ${usd(rec.chargedMicros)}, ${grade}`);
      // claude checks --max-budget-usd after a call, so one run can pass its hard stop: say so, never hide it.
      if (rec.costMicros !== null && rec.costMicros > rec.hardStopMicros) out(`  note: it cost ${usd(rec.costMicros)}, above its hard stop ${usd(rec.hardStopMicros)}`);
    },
  };
  return ctx;
}

function finalStatus(ctx, t) {
  if (t.reason) return 'failed';
  if (t.runsMade === t.runsPlanned) return 'done';
  const mine = ctx.pairs.filter((p) => p.task.skill === t.skill && p.task.id === t.task);
  if (mine.some((p) => p.left.length && !p.cap)) return t.runsMade ? 'partial' : 'planned';
  return t.runsMade ? 'partial' : 'not run (cap)';
}

/**
 * Runs the pairs in plan order, at most `parallel` runs at once. A pair starts only when spent + the hard stops of
 * runs in flight + its runs at their hard stop (2 x for a new pair) <= the cap; a pair that does not fit while
 * nothing runs is not run. SIGINT and SIGTERM abort every running run (the adapter kills its process group), record
 * it, and start nothing new.
 */
async function execute(ctx) {
  const { x, out, err } = ctx;
  const ac = new AbortController();
  let stopped = null;
  let waiters = [];
  const wake = () => { const w = waiters; waiters = []; for (const f of w) f(); };
  const next = () => new Promise((r) => waiters.push(r));
  const onSignal = (sig) => {
    if (stopped) return;
    stopped = sig;
    err(`${sig}: stopping; every running run is killed and recorded, and no new run starts`);
    ac.abort();
    wake();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  const queue = [];
  let running = 0;
  let reserved = 0;
  const pump = () => {
    while (running < ctx.parallel && queue.length) {
      const r = queue.shift();
      const hs = ctx.hardStop(r.task);
      if (stopped || ctx.state(r.task).reason) { reserved -= hs; continue; }
      running += 1;
      const done = () => { running -= 1; reserved -= hs; pump(); wake(); };
      runOne(ctx, r, ac.signal).then(done, done);
    }
  };
  try {
    for (const pair of ctx.pairs) {
      const t = ctx.state(pair.task);
      const hs = ctx.hardStop(pair.task);
      while (pair.left.length && !stopped && !t.reason) {
        const free = queue.length === 0 && running < ctx.parallel;
        if (free && ctx.spent + reserved + pair.left.length * hs <= ctx.capMicros) {
          t.status = 'running';
          ctx.save();
          for (const r of pair.left) { queue.push(r); reserved += hs; }
          pump();
          break;
        }
        if (running > 0) { await next(); continue; }
        pair.cap = true;
        break;
      }
      if (stopped) break;
    }
    while (running > 0) await next();
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
  for (const t of x.tasks) t.status = finalStatus(ctx, t);
  ctx.save();
  out(`Spent ${usd(ctx.spent)} of the ${usd(ctx.capMicros)} cap${ctx.spent > ctx.capMicros ? ' (over the cap: claude checks the hard stop after a call)' : ''}.`);
  for (const t of x.tasks) out(`${t.skill}/${t.task}: ${t.status}, ${t.runsMade} of ${t.runsPlanned} runs${t.reason ? ` (${t.reason})` : ''}`);
  if (stopped) out(`Stopped by ${stopped}. To go on: node apps/skills-bench/engine.mjs run --resume ${ctx.dir} --max-usd <x>`);
  out(`Next: node apps/skills-bench/engine.mjs report ${ctx.dir}`);
  return stopped || x.tasks.some((t) => t.status === 'failed') ? 1 : 0;
}

/** Refuses a runs folder inside the repository. */
function outsideRepo(runs) {
  if (isInside(realOrPlanned(runs), realOrPlanned(REPO))) {
    throw new Refused(`the runs folder ${runs} is inside the repository; keep it outside (for example in mktemp -d), so no run file is ever committed by mistake`);
  }
}

/** The login plan, or a refusal: checkAuth runs `claude auth status` with what the runs will get. */
function authOf(auth, passEnv) {
  const plan = claude.authPlan({ auth, env: process.env });
  const why = claude.checkAuth(plan, { passEnv });
  if (why) throw new Refused(why);
  return plan;
}

/** Resolves each skill and copies it once to <runs>/.cache/<id>/skills/<name>/; every with run installs from that copy. */
function snapshotSkills(entries, runs, x, fail) {
  const snapshots = {};
  for (const entry of entries) {
    const tasksDir = shown(entry.tasksDir);
    try {
      const r = resolveSkill(entry, { cacheDir: join(runs, '.cache', 'git') });
      const snap = join(runs, '.cache', x.id, 'skills', entry.name);
      cpSync(r.dir, snap, { recursive: true, filter: (src) => basename(src) !== '.git' });
      snapshots[entry.name] = snap;
      x.skills[entry.name] = { source: r.source, tasksDir };
    } catch (e) {
      x.skills[entry.name] = { source: null, tasksDir };
      fail(entry.name, `the skill could not be resolved: ${e.message}`);
    }
  }
  return snapshots;
}

async function start(o, out, err) {
  const runs = resolve(o.runs);
  outsideRepo(runs);
  const capMicros = parseCap(o.maxUsd);
  const settings = settingsOf(o.settings);
  const { registry, entries, tasks, warnings } = selectTasks(settings, o);
  for (const w of warnings) err(`warning: ${w}`);
  const auth = o.auth ?? settings.auth;
  const plan = authOf(auth, o.passEnv);
  const n = o.n ?? settings.n;
  const prices = mergePrices(settings.priceMicros, o.prices);
  const seed = o.seed ?? randomInt(0, 2 ** 31);
  const p = makePlan(tasks, { n, seed, prices });
  if (p.estimate > capMicros) throw new Refused(`the estimate ${usd(p.estimate)} passes the cap ${usd(capMicros)}; the plan command shows it`);
  const adapterVersion = claude.version({ env: process.env });
  // Nothing is written before this line.
  mkdirSync(runs, { recursive: true });
  const { id, dir } = claimExperimentDir(runs);
  const now = new Date().toISOString();
  const x = {
    format: EXPERIMENT_FORMAT, id, startedAt: now, endedAt: now, adapter: claude.id, adapterVersion, auth, isolation: plan.isolation,
    model: o.model, modelsReported: [], n, seed, parallel: o.parallel ?? settings.parallel, capMicros, estimateMicros: p.estimate,
    spentMicros: 0, hardStopFactor: settings.hardStopFactor, priceMicros: prices, settings: shown(settings.file),
    registry: shown(registry.file), passEnv: [...new Set(o.passEnv)].sort(), runFolders: [], skills: {},
    tasks: tasks.map((t) => ({
      skill: t.skill, task: t.id, difficulty: t.difficulty, status: 'planned', runsPlanned: 2 * n, runsMade: 0,
      hardStopMicros: hardStopOf(t.difficulty, prices, settings.hardStopFactor),
    })),
  };
  const failed = [];
  const snapshots = snapshotSkills(entries, runs, x, (name, reason) => failed.push([name, reason]));
  for (const [name, reason] of failed) {
    for (const t of x.tasks.filter((y) => y.skill === name)) Object.assign(t, { status: 'failed', reason });
    err(`${name}: failed: ${reason}`);
  }
  for (const pair of p.pairs) pair.left = [...pair.runs];
  const ctx = makeContext({ dir, x, tasks, pairs: p.pairs, plan, passEnv: o.passEnv, settings, snapshots, spent: 0, models: new Set(), out, err });
  ctx.save();
  out(`Experiment ${id} in ${dir}: ${p.runs} runs in ${p.pairs.length} pairs, estimate ${usd(p.estimate)}, cap ${usd(capMicros)}, seed ${seed}, ${x.parallel} at a time, auth ${auth} (${plan.isolation}), adapter ${adapterVersion}`);
  return execute(ctx);
}

const readExperimentJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Refused(`${file} is not readable JSON (${e.message})`); }
};

async function resume(o, out, err) {
  const dir = resolve(o.resume);
  const runs = dirname(dir);
  outsideRepo(runs);
  const capMicros = parseCap(o.maxUsd);
  const file = join(dir, 'experiment.json');
  if (!existsSync(file)) throw new Refused(`${file} does not exist; give the folder of an experiment this engine started`);
  const x = readExperimentJson(file);
  const bad = experimentProblem(x) ?? (Number.isSafeInteger(x.seed) && Array.isArray(x.runFolders) && x.adapter === claude.id ? null : 'it was not written by this engine');
  if (bad) throw new Refused(`${file}: ${bad}`);
  for (const k of ['model', 'auth', 'n', 'seed']) {
    if (o[k] !== undefined && o[k] !== x[k]) throw new Refused(`this experiment has ${k} ${x[k]}; resume it with the same --${k}, or none`);
  }
  const settings = settingsOf(o.settings);
  const keys = (list) => list.map((t) => `${t.skill}/${t.task ?? t.id}`).join(', ');
  if (o.skills.length || o.tasks.length) {
    const picked = selectTasks(settings, o).tasks;
    if (keys(picked) !== keys(x.tasks)) throw new Refused(`this experiment runs ${keys(x.tasks)}; resume it with the same --skill and --task, or none`);
  }
  const registry = refusing(() => loadRegistry(settings.registry));
  const loaded = loadAllTasks({ ...registry, skills: registry.skills.filter((e) => x.tasks.some((t) => t.skill === e.name)) });
  if (loaded.problems.length) throw new Refused('these tasks have problems (engine/REGISTRY.md):', ...loaded.problems);
  const tasks = x.tasks.map((xt) => {
    const t = loaded.tasks.find((y) => y.skill === xt.skill && y.id === xt.task);
    if (!t) throw new Refused(`${xt.skill}/${xt.task} is not in the registry's tasks any more`);
    if (t.difficulty !== xt.difficulty) throw new Refused(`${xt.skill}/${xt.task} is ${t.difficulty} now, ${xt.difficulty} in the experiment`);
    return t;
  });
  const plan = authOf(x.auth, o.passEnv);
  if (plan.isolation !== x.isolation) throw new Refused(`this experiment ran with isolation ${x.isolation}; auth ${x.auth} gives ${plan.isolation} now`);
  const snapshots = {};
  for (const name of new Set(x.tasks.map((t) => t.skill))) {
    if (!x.skills[name] || x.skills[name].source === null) continue;
    snapshots[name] = join(runs, '.cache', x.id, 'skills', name);
    if (!existsSync(snapshots[name])) throw new Refused(`the skill snapshot ${snapshots[name]} is gone, so the with runs cannot get the same skill`);
  }
  const p = makePlan(tasks, { n: x.n, seed: x.seed, prices: x.priceMicros });
  const ctx = makeContext({ dir, x, tasks, pairs: p.pairs, plan, passEnv: o.passEnv, settings, snapshots, spent: 0, models: new Set(), out, err });
  const made = [];
  const interrupted = [];
  let left = 0;
  for (const pair of p.pairs) {
    pair.left = [];
    for (const r of pair.runs) {
      const d = runDir(ctx, r);
      if (existsSync(join(d, 'result.json'))) made.push([r, JSON.parse(readFileSync(join(d, 'result.json'), 'utf8'))]);
      else if (existsSync(d)) interrupted.push([r, folderRecord(ctx, r)]);
      else { pair.left.push(r); left += x.priceMicros[r.task.difficulty]; }
    }
  }
  const spent = [...made, ...interrupted].reduce((a, [, rec]) => a + rec.chargedMicros, 0);
  if (spent + left > capMicros) throw new Refused(`spent ${usd(spent)} plus the estimate ${usd(left)} of the runs left passes the cap ${usd(capMicros)}`);
  // Nothing is written before this line.
  for (const [r, rec] of interrupted) writeResult(join(runDir(ctx, r), 'result.json'), rec);
  ctx.spent = spent;
  for (const t of x.tasks) {
    t.runsMade = 0;
    if (x.skills[t.skill]?.source !== null) delete t.reason;
  }
  for (const [r, rec] of [...made, ...interrupted]) {
    if (rec.modelReported) ctx.models.add(rec.modelReported);
    ctx.state(r.task).runsMade += 1;
  }
  Object.assign(x, { capMicros, passEnv: [...new Set([...(x.passEnv || []), ...o.passEnv])].sort(), parallel: o.parallel ?? x.parallel });
  ctx.capMicros = capMicros;
  ctx.parallel = x.parallel;
  // A stopped engine could not remove its run folders, and this one may not (removeRunFolder deletes only its own).
  x.runFolders = x.runFolders.filter((root) => existsSync(root));
  ctx.save();
  out(`Resuming ${x.id}: ${made.length} runs recorded before, ${interrupted.length} recorded now from their folders, ${p.pairs.reduce((a, q) => a + q.left.length, 0)} to run; spent ${usd(spent)}`);
  for (const [r] of interrupted) out(`${r.task.skill}/${r.task.id} ${r.arm} ${r.n}: stopped during its run; recorded from its folder, not graded`);
  for (const root of x.runFolders) out(`Left from the stopped engine, remove it by hand: rm -rf ${root}`);
  return execute(ctx);
}

/** run, or run --resume. Refusals are thrown as Refused. */
export function runCommand(o, out, err) {
  return o.resume === undefined ? start(o, out, err) : resume(o, out, err);
}
