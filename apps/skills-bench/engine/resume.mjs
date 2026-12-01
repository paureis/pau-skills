// Skills Bench engine: run --resume, split from experiment.mjs to keep each file small. It checks the experiment and
// what it is given, records the runs a stopped engine left without a result.json from their folders, and runs the
// rest under the start rule. ENGINE.md, Resume, says what it refuses and why.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { adapterOf } from './adapters/index.mjs';
import { keptCheckProblem, versionWarning } from './adapter-checks.mjs';
import { loadRegistry } from './registry.mjs';
import { loadAllTasks } from './tasks.mjs';
import { experimentProblem } from './results.mjs';
import { REPO } from '../lib/run/common.mjs';
import { Refused, refusing, parseCap, selectTasks, makePlan, taskHash, usd } from './plan.mjs';
import { writeResult, runDir, folderRecord } from './records.mjs';
import { makeContext, execute, outsideRepo, authOf } from './experiment.mjs';

const readExperimentJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Refused(`${file} is not readable JSON (${e.message})`); }
};

/** run --resume: goes on with a stopped experiment. Refusals are thrown as Refused. */
export async function resumeCommand(o, out, err) {
  const dir = resolve(o.resume);
  const runs = dirname(dir);
  outsideRepo(runs);
  const capMicros = parseCap(o.maxUsd);
  const file = join(dir, 'experiment.json');
  if (!existsSync(file)) throw new Refused(`${file} does not exist; give the folder of an experiment this engine started`);
  const x = readExperimentJson(file);
  const ours = Number.isSafeInteger(x.seed) && Array.isArray(x.runFolders) && typeof x.adapter === 'string' && typeof x.registry === 'string'
    && Array.isArray(x.allowTools) && Array.isArray(x.passEnv) && x.tasks.every((t) => typeof t.contentSha256 === 'string');
  const bad = experimentProblem(x) ?? (ours ? null : 'it was not written by this engine');
  if (bad) throw new Refused(`${file}: ${bad}`);
  const adapter = refusing(() => adapterOf(x.adapter));
  for (const k of ['adapter', 'model', 'auth', 'n', 'seed']) {
    if (o[k] !== undefined && o[k] !== x[k]) throw new Refused(`this experiment has ${k} ${x[k]}; resume it with the same --${k}, or none`);
  }
  // The experiment's own settings: its registry and tool rules (its prices and hard stop factor are in x as well).
  const settings = { registry: isAbsolute(x.registry) ? x.registry : join(REPO, x.registry), allowTools: x.allowTools };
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
    if (t.difficulty !== xt.difficulty || taskHash(t) !== xt.contentSha256) {
      throw new Refused(`${xt.skill}/${xt.task} changed since the experiment began (its prompt, tools, time limit, start folder or grader), so its runs would not be alike`);
    }
    return t;
  });
  // The runs get the names the experiment recorded, so every run of it got the same ones.
  const given = [...new Set(o.passEnv)].sort();
  if (given.length && given.join(',') !== x.passEnv.join(',')) {
    throw new Refused(`this experiment passes on ${x.passEnv.join(', ') || 'no variable'}; resume it with the same --pass-env, or none`);
  }
  const passEnv = x.passEnv;
  const plan = authOf(adapter, x.auth, passEnv);
  if (plan.isolation !== x.isolation) throw new Refused(`this experiment ran with isolation ${x.isolation}; auth ${x.auth} gives ${plan.isolation} now`);
  // The check record the experiment began with, never the records file again: it keeps the setup it started with.
  const kept = keptCheckProblem(adapter, x.model, x.adapterCheck);
  if (kept) throw new Refused(kept);
  const warning = adapter.needsCheck ? versionWarning(x.adapterCheck, adapter.version({ env: process.env })) : null;
  if (warning) err(`warning: ${warning}`);
  const snapshots = {};
  for (const name of new Set(x.tasks.map((t) => t.skill))) {
    if (!x.skills[name] || x.skills[name].source === null) continue;
    snapshots[name] = join(runs, '.cache', x.id, 'skills', name);
    if (!existsSync(snapshots[name])) throw new Refused(`the skill snapshot ${snapshots[name]} is gone, so the with runs cannot get the same skill`);
  }
  const p = makePlan(tasks, { n: x.n, seed: x.seed, prices: x.priceMicros });
  const ctx = makeContext({ dir, x, adapter, tasks, pairs: p.pairs, plan, passEnv, settings, snapshots, spent: 0, models: new Set(), out, err });
  const made = [];
  const interrupted = [];
  let left = 0;
  for (const pair of p.pairs) {
    pair.left = [];
    for (const r of pair.runs) {
      const d = runDir(ctx, r);
      if (existsSync(join(d, 'result.json'))) made.push([r, JSON.parse(readFileSync(join(d, 'result.json'), 'utf8'))]);
      else if (existsSync(d)) interrupted.push([r, folderRecord(ctx, r)]);
      else { pair.left.push(r); left += ctx.hardStop(r.task); }
    }
  }
  const spent = [...made, ...interrupted].reduce((a, [, rec]) => a + rec.chargedMicros, 0);
  // As the start rule does: each run left at its hard stop.
  if (spent + left > capMicros) throw new Refused(`spent ${usd(spent)} plus the hard stops ${usd(left)} of the runs left passes the cap ${usd(capMicros)}`);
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
  Object.assign(x, { capMicros, parallel: o.parallel ?? x.parallel });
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
