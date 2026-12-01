// Skills Bench app: the plug-ins. Discovery of the plug-ins folder (once, at start), the manifest checks, the state
// file (on or off and the settings of each plug-in, written whole through a temp file and a rename, mode 0600) and the
// import of a plug-in's server module, only when it is on. apps/skills-bench/app/PLUGINS.md is the contract. Names
// and setting ids from a folder, a manifest or the state file are kept in Maps, never as keys of a plain object.
import { lstatSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NAME } from '../../engine/registry.mjs';
import { REPO, isInside, realOrPlanned } from '../../lib/run/common.mjs';
import { byCodeUnit } from './format.mjs';

export const CONTRACT = 'skills-bench-plugin/1';
export const STATE_FORMAT = 'skills-bench-plugins-state/1';
export const MANIFEST_MAX = 16 * 1024;
export const SETTING_ID = /^[a-z][a-zA-Z0-9]{0,31}$/;
export const SCOPES = ['experiment', 'task'];
const SERVER = /^[a-z0-9][a-z0-9-]*\.mjs$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const KEYS = ['format', 'name', 'title', 'version', 'description', 'server', 'settings', 'panel', 'export'];
const lstatOrNull = (p) => { try { return lstatSync(p); } catch { return null; } };
const statOrNull = (p) => { try { return statSync(p); } catch { return null; } };
export const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

class ManifestError extends Error {}
const no = (field, why) => new ManifestError(`manifest.json: ${field}: ${why}`);

/** An object with exactly the keys in `required`, and maybe those in `optional`. */
function shape(field, v, required, optional = []) {
  if (!isObject(v)) throw no(field || 'file', 'must be a JSON object');
  for (const k of Object.keys(v)) if (!required.includes(k) && !optional.includes(k)) throw no(field ? `${field}.${k}` : k, 'is not a manifest field');
  for (const k of required) if (!Object.hasOwn(v, k)) throw no(field ? `${field}.${k}` : k, 'is missing');
  return v;
}
/** Text of min to max characters with no control character. */
function text(field, v, min, max) {
  if (typeof v !== 'string' || v.length < min || v.length > max) throw no(field, `must be text of ${min} to ${max} characters`);
  if (CONTROL.test(v)) throw no(field, 'holds a control character');
  return v;
}

/** The manifest of the plug-in folder `folder` named `name`, checked: a clean copy, or a ManifestError. */
export function checkManifest(folder, name) {
  const file = join(folder, 'manifest.json');
  const st = lstatOrNull(file);
  if (!st || !st.isFile()) throw no('file', st ? 'must be a plain file, not a link' : 'is missing');
  if (st.size > MANIFEST_MAX) throw no('file', `is over ${MANIFEST_MAX} bytes`);
  let m;
  try { m = JSON.parse(readFileSync(file, 'utf8')); } catch { throw no('file', 'is not JSON'); }
  shape('', m, KEYS.filter((k) => k !== 'panel' && k !== 'export'), ['panel', 'export']);
  if (m.format !== CONTRACT) throw no('format', `must be "${CONTRACT}"`);
  if (m.name !== name) throw no('name', 'must equal the folder name');
  const out = { format: CONTRACT, name, title: text('title', m.title, 1, 60), version: m.version, description: text('description', m.description, 0, 400), server: m.server };
  if (typeof m.version !== 'string' || !VERSION.test(m.version)) throw no('version', 'must look like 1.0.0');
  if (typeof m.server !== 'string' || !SERVER.test(m.server)) throw no('server', 'must be a file name such as server.mjs');
  const sv = lstatOrNull(join(folder, m.server));
  if (!sv || !sv.isFile()) throw no('server', sv ? 'must be a plain file, not a link' : 'is missing');
  if (!Array.isArray(m.settings) || m.settings.length > 10) throw no('settings', 'must be a list of 0 to 10 settings');
  const ids = new Set();
  out.settings = m.settings.map((x, i) => {
    const f = `settings[${i}]`;
    shape(f, x, ['id', 'type', 'label', 'help']);
    if (typeof x.id !== 'string' || !SETTING_ID.test(x.id)) throw no(`${f}.id`, 'must be a letter then up to 31 letters or digits');
    if (ids.has(x.id)) throw no(`${f}.id`, 'is used twice');
    ids.add(x.id);
    if (x.type !== 'folder') throw no(`${f}.type`, 'must be folder');
    return { id: x.id, type: 'folder', label: text(`${f}.label`, x.label, 1, 60), help: text(`${f}.help`, x.help, 0, 300) };
  });
  out.panel = null;
  if (Object.hasOwn(m, 'panel')) {
    shape('panel', m.panel, ['title', 'text']);
    out.panel = { title: text('panel.title', m.panel.title, 1, 60), text: text('panel.text', m.panel.text, 0, 500) };
  }
  out.export = null;
  if (Object.hasOwn(m, 'export')) {
    const x = shape('export', m.export, ['label', 'scopes', 'target', 'folder']);
    const label = text('export.label', x.label, 1, 60);
    if (!Array.isArray(x.scopes) || !x.scopes.length || new Set(x.scopes).size !== x.scopes.length || !x.scopes.every((s) => SCOPES.includes(s))) {
      throw no('export.scopes', 'must list experiment and task at most once each, at least one');
    }
    if (!out.settings.some((s) => s.id === x.target && s.type === 'folder')) throw no('export.target', 'must be the id of a folder setting');
    if (typeof x.folder !== 'string' || !NAME.test(x.folder)) throw no('export.folder', 'must be lowercase letters and digits, words joined by single -');
    out.export = { label, scopes: [...x.scopes], target: x.target, folder: x.folder };
  }
  return out;
}

/**
 * The plug-ins folder read: { problems, found: [{ name, folder, manifest, problem }] } in name order. A missing folder
 * has none. Dot entries and plain files are skipped; a link or a folder name that fails NAME goes to problems.
 */
export function discover(dir) {
  const problems = [];
  const found = [];
  let names;
  try { names = readdirSync(dir); } catch (e) {
    if (e.code !== 'ENOENT') problems.push(`plug-ins folder: cannot be read: ${e.message}`);
    return { problems, found };
  }
  for (const name of names.sort(byCodeUnit)) {
    if (name.startsWith('.')) continue;
    const folder = join(dir, name);
    const st = lstatOrNull(folder);
    if (!st) continue;
    if (st.isSymbolicLink()) { problems.push(`${JSON.stringify(name)}: is a link, which is never followed`); continue; }
    if (!st.isDirectory()) continue;
    if (!NAME.test(name)) { problems.push(`${JSON.stringify(name)}: a plug-in folder name must be lowercase letters and digits, words joined by single -`); continue; }
    try { found.push({ name, folder, manifest: checkManifest(folder, name), problem: null }); } catch (e) {
      if (!(e instanceof ManifestError)) throw e;
      found.push({ name, folder, manifest: null, problem: e.message });
    }
  }
  return { problems, found };
}

/**
 * Refuses a state file inside the repository, as the runs folder is refused, and one whose folder is not an existing
 * folder: the app never makes a folder for it (the default folder, the runs folder, is made before this check).
 */
export function checkStateFile(file) {
  if (isInside(realOrPlanned(file), realOrPlanned(REPO))) {
    throw new Error(`the plug-ins state file ${file} is inside the repository; keep it outside, so no setting is ever committed by mistake`);
  }
  if (!statOrNull(dirname(file))?.isDirectory()) {
    throw new Error(`the folder of the plug-ins state file ${file} does not exist; make it first, or pick another file`);
  }
}

/** The state file read: { plugins: Map<name, { enabled, settings: Map<id, value> }>, problem }. Missing: all off. */
export function readState(file) {
  const plugins = new Map();
  let raw;
  try { raw = readFileSync(file, 'utf8'); } catch (e) {
    return { plugins, problem: e.code === 'ENOENT' ? null : `state file: cannot be read, so every plug-in is off: ${e.message}` };
  }
  const why = (w) => ({ plugins: new Map(), problem: `state file: ${w}, so every plug-in is off until the next change rewrites it` });
  let x;
  try { x = JSON.parse(raw); } catch { return why('is not JSON'); }
  if (!isObject(x) || x.format !== STATE_FORMAT || !isObject(x.plugins) || Object.keys(x).length !== 2) return why(`is not a ${STATE_FORMAT} object`);
  for (const [name, v] of Object.entries(x.plugins)) {
    if (!NAME.test(name) || !isObject(v) || typeof v.enabled !== 'boolean' || !isObject(v.settings) || Object.keys(v).length !== 2) return why(`the entry ${JSON.stringify(name)} is not { enabled, settings }`);
    const settings = new Map();
    for (const [id, val] of Object.entries(v.settings)) {
      if (!SETTING_ID.test(id) || typeof val !== 'string') return why(`the setting ${JSON.stringify(id)} of ${JSON.stringify(name)} is not text`);
      settings.set(id, val);
    }
    plugins.set(name, { enabled: v.enabled, settings });
  }
  return { plugins, problem: null };
}

/** Writes the whole state file: a temp file in the same folder (mode 0600, flag wx), then a rename over it. */
export function writeState(file, plugins) {
  const out = { format: STATE_FORMAT, plugins: Object.fromEntries([...plugins].map(([n, v]) => [n, { enabled: v.enabled, settings: Object.fromEntries(v.settings) }])) };
  const tmp = join(dirname(file), `.${basename(file)}.${randomBytes(8).toString('hex')}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(out, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Imports a plug-in's server module and checks it: true when loaded, else false with p.problem set. */
export async function importPlugin(p) {
  if (p.loaded) return true;
  try {
    const mod = await import(pathToFileURL(join(p.folder, p.manifest.server)).href);
    if (mod.contract !== CONTRACT) throw new Error(`contract: the module must export contract = '${CONTRACT}'`);
    if (p.manifest.export && typeof mod.exportFiles !== 'function') throw new Error('exportFiles: the module must export a function exportFiles(input)');
    p.module = mod;
    p.loaded = true;
    p.problem = null;
    return true;
  } catch (e) {
    p.problem = `server module: ${String(e?.message ?? e).slice(0, 300)}`;
    return false;
  }
}

/**
 * The plug-ins of an app: discovery, the state, and an import of each one that is on, in name order. Never throws for
 * a plug-in: a problem is listed and the app runs on.
 */
export async function loadPlugins({ dir, stateFile }) {
  const { problems, found } = discover(dir);
  const st = readState(stateFile);
  const reg = { dir, stateFile, problems, stateProblem: st.problem, state: st.plugins, byName: new Map(), busy: false };
  for (const f of found) reg.byName.set(f.name, { ...f, module: null, loaded: false });
  for (const p of reg.byName.values()) if (isOn(reg, p)) await importPlugin(p);
  return reg;
}

/** The state entry of a plug-in, or null. */
export const stateOf = (reg, name) => reg.state.get(name) ?? null;
/** True when the state says on and the manifest is good. */
export const isOn = (reg, p) => !!p.manifest && stateOf(reg, p.name)?.enabled === true;

/** One plug-in as GET /api/plugins lists it. */
export function entryOf(reg, p) {
  const m = p.manifest;
  const st = stateOf(reg, p.name);
  return {
    name: p.name, title: m?.title ?? null, version: m?.version ?? null, description: m?.description ?? null,
    enabled: st?.enabled === true, loaded: p.loaded, problem: p.problem,
    settings: m ? m.settings.map((s) => ({ ...s, value: st?.settings.get(s.id) ?? null })) : [],
    panel: m?.panel ? { ...m.panel } : null, export: m?.export ? { label: m.export.label, scopes: [...m.export.scopes] } : null,
  };
}

/** GET /api/plugins. */
export const listing = (reg) => ({
  dir: reg.dir, stateFile: reg.stateFile, problems: [...reg.problems, ...(reg.stateProblem ? [reg.stateProblem] : [])],
  plugins: [...reg.byName.values()].map((p) => entryOf(reg, p)),
});

/** Changes the state of one plug-in and writes the file; the in-memory state changes only when the write worked. */
export function saveState(reg, name, change) {
  const next = new Map(reg.state);
  const cur = next.get(name) ?? { enabled: false, settings: new Map() };
  next.set(name, change({ enabled: cur.enabled, settings: new Map(cur.settings) }));
  writeState(reg.stateFile, next);
  reg.state = next;
  reg.stateProblem = null;
}
