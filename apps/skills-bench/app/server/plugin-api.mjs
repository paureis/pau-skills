// Skills Bench app: the fixed routes of the plug-ins, GET /api/plugins and POST /api/plugins/<name>/<enabled|settings|
// export>. http.mjs has already checked Host, Origin, Sec-Fetch-Site, the token, the content type, the body size and
// the JSON. No plug-in adds a route: a plug-in is reached only here, after the field checks, and only when it is on.
// apps/skills-bench/app/PLUGINS.md is the contract, with the order of the export checks.
import { REPO } from '../../lib/run/common.mjs';
import { HttpError, bad } from './security.mjs';
import { NAME } from '../../engine/registry.mjs';
import { findExperiment, taskOf } from './data.mjs';
import { entryOf, importPlugin, isObject, isOn, listing, saveState, stateOf } from './plugins.mjs';
import { exportInput } from './plugin-data.mjs';
import { checkTarget, writeExport } from './plugin-write.mjs';

const ACTIONS = ['enabled', 'settings', 'export'];
const ok = (json) => ({ status: 200, json });

/** Refuses a body that is not an object or has a key outside `keys`. */
function only(body, keys) {
  if (!isObject(body)) throw bad('body', 'must be a JSON object');
  for (const k of Object.keys(body)) if (!keys.includes(k)) throw bad(`body.${k}`, 'is not a field of this route');
  return body;
}
/** The roots no target folder may be in: the repository, the runs folder and the results folder. */
const rootsOf = (app) => [REPO, app.ctx.runs, app.ctx.results];

async function enabled(app, reg, p, body) {
  only(body, ['enabled']);
  if (typeof body.enabled !== 'boolean') throw bad('enabled', 'must be true or false');
  if (body.enabled) {
    if (!p.manifest) throw new HttpError(409, `plugin: ${p.problem}`);
    if (!(await importPlugin(p))) throw new HttpError(409, `plugin: ${p.problem}`);
  }
  saveState(reg, p.name, (st) => ({ ...st, enabled: body.enabled }));
  return ok(entryOf(reg, p));
}

function settings(app, reg, p, body) {
  only(body, ['settings']);
  if (!isObject(body.settings)) throw bad('settings', 'must be a JSON object of setting ids');
  if (!isOn(reg, p)) throw new HttpError(409, 'plugin: is off; turn it on first');
  const declared = new Map(p.manifest.settings.map((s) => [s.id, s]));
  const changes = new Map();
  for (const [id, v] of Object.entries(body.settings)) {
    if (!declared.has(id)) throw bad(`settings.${id}`, 'is not a setting of this plug-in');
    if (v === null) { changes.set(id, null); continue; }
    const owned = p.manifest.export?.target === id ? p.manifest.export.folder : null;
    try { checkTarget(v, rootsOf(app), owned); } catch (e) { throw bad(`settings.${id}`, e.message); }
    changes.set(id, v);
  }
  saveState(reg, p.name, (st) => {
    for (const [id, v] of changes) if (v === null) st.settings.delete(id); else st.settings.set(id, v);
    return st;
  });
  return ok(entryOf(reg, p));
}

async function runExport(app, reg, p, body) {
  only(body, ['experiment', 'skill', 'task']);
  const x = p.manifest?.export;
  if (!x) throw new HttpError(404, 'plugin: has no exporter');
  if (stateOf(reg, p.name)?.enabled !== true) throw new HttpError(409, 'plugin: is off; turn it on first');
  if (!p.loaded || p.problem) throw new HttpError(409, `plugin: is not loaded${p.problem ? `: ${p.problem}` : ''}`);
  if (typeof body.experiment !== 'string') throw bad('experiment', 'is missing');
  const e = findExperiment(app.ctx, body.experiment);
  if (Object.hasOwn(body, 'skill') !== Object.hasOwn(body, 'task')) throw bad('task', 'skill and task come together, or neither');
  const task = Object.hasOwn(body, 'task');
  if (task) taskOf(e, body.skill, body.task);
  if (!x.scopes.includes(task ? 'task' : 'experiment')) throw bad('scope', `this exporter takes ${x.scopes.join(' or ')} scope only`);
  if (app.ctx.running(e.id)) throw new HttpError(409, 'experiment: a job of this app is still writing it');
  if (reg.busy) throw new HttpError(409, 'export: another export is running');
  const target = stateOf(reg, p.name).settings.get(x.target) ?? null;
  if (target === null) throw new HttpError(409, `settings.${x.target}: is not set`);
  let realTarget;
  try { realTarget = checkTarget(target, rootsOf(app), x.folder); } catch (err) { throw bad(`settings.${x.target}`, err.message); }
  const scope = { experiment: e.id, skill: task ? body.skill : null, task: task ? body.task : null };
  reg.busy = true;
  try {
    const input = exportInput(app.ctx, scope);
    let result;
    try { result = await p.module.exportFiles(input); } catch (err) {
      const msg = `plugin ${p.name}: ${String(err?.message ?? err).slice(0, 300)}`;
      app.log(`${msg}\n${err?.stack ?? ''}`);
      throw new HttpError(500, msg);
    }
    try {
      const out = writeExport({ realTarget, folder: x.folder, result, e, scope });
      // What the input left out comes first in skipped, then the core's copy lines, then the plug-in's own.
      return ok({ ...out, skipped: [...input.omitted, ...out.skipped] });
    } catch (err) {
      if (err instanceof HttpError && err.status === 500) throw new HttpError(500, `plugin ${p.name}: ${err.message}`);
      throw err;
    }
  } finally {
    reg.busy = false;
  }
}

/** /api/plugins[/<name>/<action>]: seg are the decoded path parts after "api". */
export async function pluginRoute(app, method, seg, body) {
  const reg = app.plugins;
  if (seg.length === 1) {
    if (method !== 'GET') throw new HttpError(405, `method: ${method} is not allowed here`);
    return ok(listing(reg));
  }
  const [, name, action] = seg;
  if (seg.length !== 3 || !ACTIONS.includes(action)) throw new HttpError(404, 'not found');
  if (method !== 'POST') throw new HttpError(405, `method: ${method} is not allowed here`);
  if (!NAME.test(name)) throw bad('plugin', 'must be lowercase letters and digits, words joined by single -');
  const p = reg.byName.get(name);
  if (!p) throw new HttpError(404, 'plugin: not found');
  if (action === 'enabled') return enabled(app, reg, p, body);
  if (action === 'settings') return settings(app, reg, p, body);
  return runExport(app, reg, p, body);
}
