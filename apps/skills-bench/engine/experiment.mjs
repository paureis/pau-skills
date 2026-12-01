// Skills Bench engine: one experiment. The checks before anything is written (the check record gate is in
// adapter-checks.mjs), the experiment folder and its skill snapshots, the runs in seeded pairs under the start rule,
// each run in a throwaway run folder through the adapter from the registry,
// graded and saved in the E4 layout, and the kill of running runs on SIGINT and SIGTERM. Resume is in resume.mjs, the
// records and their checks in records.mjs. ENGINE.md has the runbook; results.mjs reads what this writes.
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { randomInt } from 'node:crypto';
import { REPO, isInside, realOrPlanned } from '../lib/run/common.mjs';
import { gradeRun } from '../lib/run/collect.mjs';
import { adapterOf, defaultAuth } from './adapters/index.mjs';
import { loadChecks, gateOf } from './adapter-checks.mjs';
import { makeRunFolder, saveProduced, removeRunFolder } from './isolation.mjs';
import { resolveSkill, walk } from './registry.mjs';
import { Refused, refusing, settingsOf, parseCap, selectTasks, mergePrices, hardStopOf, toolsOf, makePlan, taskHash, usd } from './plan.mjs';
import { EXPERIMENT_FORMAT, NOT_FINISHED, writeResult, writeExperiment, claimExperimentDir, runDir, record, folderRecord, readFacts } from './records.mjs';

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
        install: withArm ? (p) => ctx.adapter.installSkill(p, ctx.snapshots[task.skill], task.skill) : null,
        forceAdd: withArm ? [ctx.adapter.skillPath(task.skill)] : [],
      });
      ctx.x.runFolders.push(folder.root);
      ctx.save();
      res = await ctx.adapter.run({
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
      const facts = readFacts(ctx.adapter, readFileSync(join(dir, 'transcript.jsonl'), 'utf8'), task.skill, ctx.price);
      // A run that was stopped is recorded as not finished, even when its last line made it in.
      const finished = facts.finished && !res.aborted;
      const { grade, gradeError } = finished ? gradeRun(task.grader, task.dir, folder.project)
        : { grade: null, gradeError: facts.unreadable ? 'the transcript could not be read' : NOT_FINISHED };
      // Without the adapter's project folders in both arms: an empty skills folder in them (claude's .claude/skills/)
      // in the with arm's files would show the arm.
      saveProduced({ project: folder.project, base: folder.base, dest: dir, exclude: ctx.adapter.projectDirs });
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

/** What the end line adds when the spend passed the cap: whether the adapter's agent stops itself on cost. */
export const overCap = (adapter) => `(over the cap: ${adapter.id} ${adapter.stopsOnCost
  ? 'checks the hard stop after a call' : 'runs are not stopped on cost; only the timeout stops them'})`;

/** The shared state of one experiment while it runs. */
export function makeContext({ dir, x, adapter, tasks, pairs, plan, passEnv, settings, snapshots, spent, models, out, err }) {
  const states = new Map(x.tasks.map((t) => [`${t.skill}/${t.task}`, t]));
  const ctx = {
    dir, x, adapter, tasks, pairs, plan, passEnv, snapshots, spent, models, out, err, price: x.tokenPriceMicros ?? null,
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
      // An agent that stops on cost checks its hard stop after a call, and one that does not is stopped only by the
      // timeout, so one run can pass its hard stop: say so, never hide it.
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
export async function execute(ctx) {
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
  const capped = new Set();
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
        if (!capped.has(t)) out(`${t.skill}/${t.task}: not run: the cap does not fit the next pair (it needs ${usd(ctx.spent + pair.left.length * hs)} of the ${usd(ctx.capMicros)} cap)`);
        capped.add(t);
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
  out(`Spent ${usd(ctx.spent)} of the ${usd(ctx.capMicros)} cap${ctx.spent > ctx.capMicros ? ` ${overCap(ctx.adapter)}` : ''}.`);
  for (const t of x.tasks) out(`${t.skill}/${t.task}: ${t.status}, ${t.runsMade} of ${t.runsPlanned} runs${t.reason ? ` (${t.reason})` : ''}`);
  if (stopped) out(`Stopped by ${stopped}. To go on: node apps/skills-bench/engine.mjs run --resume ${ctx.dir} --max-usd <x>`);
  out(`Next: node apps/skills-bench/engine.mjs report ${ctx.dir}`);
  return stopped || x.tasks.some((t) => t.status === 'failed') ? 1 : 0;
}

/** Refuses a runs folder inside the repository. */
export function outsideRepo(runs) {
  if (isInside(realOrPlanned(runs), realOrPlanned(REPO))) {
    throw new Refused(`the runs folder ${runs} is inside the repository; keep it outside (for example in mktemp -d), so no run file is ever committed by mistake`);
  }
}

/** The login plan, or a refusal: the adapter's checkAuth runs its agent's login check with what the runs will get. */
export function authOf(adapter, auth, passEnv) {
  const plan = adapter.authPlan({ auth, env: process.env });
  const why = adapter.checkAuth(plan, { passEnv });
  if (why) throw new Refused(why);
  return plan;
}

/** A resolved skill, or a refusal when its folder holds a link: copied, a link could lead out of the snapshot. */
function noLinks(r) {
  const link = walk(r.dir, { skip: ['.git'] }).find((e) => e.kind === 'link');
  if (link) throw new Refused(`${r.name}: the skill folder ${r.dir} holds a link (${link.rel}); a copy of it would not hold the skill`);
  return r;
}

/** Each repository and folder source resolved and checked, before anything is written; git sources need the cache. */
function resolveLocal(entries) {
  const out = new Map();
  for (const e of entries) {
    if (e.from.git === undefined) out.set(e.name, noLinks(refusing(() => resolveSkill(e))));
  }
  return out;
}

/** Resolves each skill and copies it once to <runs>/.cache/<id>/skills/<name>/; every with run installs from that copy. */
function snapshotSkills(entries, runs, x, local, fail) {
  const snapshots = {};
  for (const entry of entries) {
    const tasksDir = shown(entry.tasksDir);
    try {
      const r = local.get(entry.name) ?? noLinks(resolveSkill(entry, { cacheDir: join(runs, '.cache', 'git') }));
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
  const adapter = refusing(() => adapterOf(o.adapter ?? settings.adapter));
  const { registry, entries, tasks, warnings } = selectTasks(settings, o);
  for (const w of warnings) err(`warning: ${w}`);
  const auth = o.auth ?? defaultAuth(adapter, settings);
  const plan = authOf(adapter, auth, o.passEnv);
  const adapterVersion = adapter.version({ env: process.env });
  // Only an adapter that needs a check reads the records file.
  const checks = adapter.needsCheck ? refusing(() => loadChecks(settings.adapterChecks)) : [];
  const gate = gateOf({ adapter, model: o.model, checks, file: settings.adapterChecks, installedVersion: adapterVersion });
  if (gate.problem) throw new Refused(gate.problem);
  if (gate.warning) err(`warning: ${gate.warning}`);
  const n = o.n ?? settings.n;
  const prices = mergePrices(settings.priceMicros, o.prices);
  const seed = o.seed ?? randomInt(0, 2 ** 31);
  const p = makePlan(tasks, { n, seed, prices });
  if (p.estimate > capMicros) throw new Refused(`the estimate ${usd(p.estimate)} passes the cap ${usd(capMicros)}; the plan command shows it`);
  const local = resolveLocal(entries);
  // Nothing is written before this line.
  mkdirSync(runs, { recursive: true });
  const { id, dir } = claimExperimentDir(runs);
  const now = new Date().toISOString();
  const x = {
    format: EXPERIMENT_FORMAT, id, startedAt: now, endedAt: now, adapter: adapter.id, adapterVersion, adapterCheck: gate.record,
    tokenPriceMicros: settings.tokenPrices.get(o.model) ?? null, auth, isolation: plan.isolation,
    model: o.model, modelsReported: [], n, seed, parallel: o.parallel ?? settings.parallel, capMicros, estimateMicros: p.estimate,
    spentMicros: 0, hardStopFactor: settings.hardStopFactor, priceMicros: prices, settings: shown(settings.file),
    registry: shown(registry.file), allowTools: settings.allowTools, passEnv: [...new Set(o.passEnv)].sort(), runFolders: [], skills: {},
    tasks: tasks.map((t) => ({
      skill: t.skill, task: t.id, difficulty: t.difficulty, status: 'planned', runsPlanned: 2 * n, runsMade: 0,
      hardStopMicros: hardStopOf(t.difficulty, prices, settings.hardStopFactor), contentSha256: taskHash(t),
    })),
  };
  const failed = [];
  const snapshots = snapshotSkills(entries, runs, x, local, (name, reason) => failed.push([name, reason]));
  for (const [name, reason] of failed) {
    for (const t of x.tasks.filter((y) => y.skill === name)) Object.assign(t, { status: 'failed', reason });
    err(`${name}: failed: ${reason}`);
  }
  if (failed.length) {
    // A git source fails only once the folder exists: stop before any run starts, so no skill runs without the others.
    writeExperiment(dir, x);
    throw new Refused(`no run started: ${failed.map(([name]) => name).join(', ')} could not be resolved; fix the registry and start a new experiment`);
  }
  for (const pair of p.pairs) pair.left = [...pair.runs];
  const ctx = makeContext({ dir, x, adapter, tasks, pairs: p.pairs, plan, passEnv: o.passEnv, settings, snapshots, spent: 0, models: new Set(), out, err });
  ctx.save();
  out(`Experiment ${id} in ${dir}: ${p.runs} runs in ${p.pairs.length} pairs, estimate ${usd(p.estimate)}, cap ${usd(capMicros)}, seed ${seed}, ${x.parallel} at a time, auth ${auth} (${plan.isolation}), adapter ${adapterVersion}`);
  return execute(ctx);
}

/** run: a new experiment. Refusals are thrown as Refused. */
export const runCommand = start;
