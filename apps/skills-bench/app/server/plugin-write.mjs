// Skills Bench app: the one writer of every exporter plug-in. An exporter returns { files: [entries], skipped: [text] };
// this module checks the target folder, the folder the bench owns inside it, every entry and every path already on
// disk, and only then writes, each file through a temp file and a rename. It never deletes, never follows a link, and
// in the target folder reads no file content: only lstat, mkdir, the temp write, rename and one realpath of the target.
// apps/skills-bench/app/PLUGINS.md is the contract.
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { extname, isAbsolute, join, resolve } from 'node:path';
import { isInside, realOrPlanned } from '../../lib/run/common.mjs';
import { runFolder } from './files.mjs';
import { HttpError } from './security.mjs';
import { byCodeUnit } from './format.mjs';
import { isObject } from './plugins.mjs';
import { NAME } from '../../engine/registry.mjs';

/** One part of an entry's path. */
export const PART = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
/** The extensions the last part may have. */
export const EXTENSIONS = ['.md', '.json', '.jsonl', '.diff', '.txt'];
/** The files of a run an entry may copy. */
export const COPY_NAMES = ['result.json', 'transcript.jsonl', 'changes.diff'];
/** The marker file of the folder the bench owns. */
export const MARKER = '.skills-bench-export';
export const MARKER_TEXT = 'Skills Bench owns this folder: each export overwrites the files it writes here.\n';
const MB = 1024 * 1024;
export const LIMITS = { parts: 8, entries: 20_000, text: 16 * MB, total: 256 * MB, copy: 64 * MB, skipped: 1000, skippedText: 500 };
const CONTROL = /[\u0000-\u001f\u007f]/;
const lstatOrNull = (p) => { try { return lstatSync(p); } catch { return null; } };
const bad = (why) => new HttpError(500, why);
const onDisk = (why) => new HttpError(409, why);

/**
 * A folder setting checked: absolute, resolved, 1 to 4,096 characters, no NUL, an existing folder and no link, its
 * real path outside every root (the repository, the runs and the results folders), and no root inside
 * <target>/<owned> when `owned` is given. Returns the real path; throws an Error with the reason.
 */
export function checkTarget(v, roots, owned = null) {
  if (typeof v !== 'string' || v.length < 1 || v.length > 4096) throw new Error('must be a folder path of 1 to 4096 characters');
  if (v.includes('\0')) throw new Error('holds a NUL');
  if (!isAbsolute(v) || resolve(v) !== v) throw new Error('must be an absolute path with no . or .. part and no trailing /');
  const st = lstatOrNull(v);
  if (!st) throw new Error('does not exist');
  if (st.isSymbolicLink()) throw new Error('is a link, which is never followed');
  if (!st.isDirectory()) throw new Error('is not a folder');
  const real = realpathSync(v);
  for (const r of roots.map((x) => realOrPlanned(x))) {
    if (isInside(real, r)) throw new Error(`is inside ${r}, which the bench keeps its own files in`);
    if (owned !== null && isInside(r, join(real, owned))) throw new Error(`holds ${r} inside ${owned}`);
  }
  return real;
}

/** The skipped lines of an exporter, checked. */
function checkSkipped(v, limits) {
  if (!Array.isArray(v) || v.length > limits.skipped) throw bad(`skipped: must be a list of at most ${limits.skipped} lines`);
  // Array.from turns a hole into undefined, which the check below refuses, instead of skipping it.
  const lines = Array.from(v);
  lines.forEach((s, i) => {
    if (typeof s !== 'string' || s.length < 1 || s.length > limits.skippedText || CONTROL.test(s)) {
      throw bad(`skipped[${i}]: must be text of 1 to ${limits.skippedText} characters with no control character`);
    }
  });
  return lines;
}

/** A copy entry's source, checked against the scope and the experiment. */
function checkCopy(f, c, e, scope) {
  if (!isObject(c) || Object.keys(c).length !== 5 || !['skill', 'task', 'arm', 'n', 'name'].every((k) => Object.hasOwn(c, k))) {
    throw bad(`${f}.copy: must be { skill, task, arm, n, name }`);
  }
  if (!COPY_NAMES.includes(c.name)) throw bad(`${f}.copy.name: must be one of ${COPY_NAMES.join(', ')}`);
  if ((scope.skill !== null && c.skill !== scope.skill) || (scope.task !== null && c.task !== scope.task)) throw bad(`${f}.copy: is outside the export's scope`);
  if (!e.read.experiment.tasks.some((t) => t.skill === c.skill && t.task === c.task)) throw bad(`${f}.copy: is not a task of the experiment`);
  if (!NAME.test(c.skill) || !NAME.test(c.task)) throw bad(`${f}.copy: names a skill or task the input left out`);
  if (c.arm !== 'with' && c.arm !== 'without') throw bad(`${f}.copy.arm: must be with or without`);
  if (!Number.isInteger(c.n) || !e.read.runs.some((r) => r.skill === c.skill && r.task === c.task && r.arm === c.arm && r.n === c.n)) {
    throw bad(`${f}.copy.n: is not a run of that task and arm`);
  }
  return { skill: c.skill, task: c.task, arm: c.arm, n: c.n, name: c.name };
}

/**
 * An exporter's result checked whole: { entries: [{ parts, rel, text | copy }], skipped }. Any failure is a 500 that
 * names the entry. No two paths, and no path and folder, are equal once lower-cased.
 */
export function checkResult(result, e, scope, limits = LIMITS) {
  if (!isObject(result) || Object.keys(result).length !== 2 || !Array.isArray(result.files) || !Object.hasOwn(result, 'skipped')) {
    throw bad('the result must be { files: [entries], skipped: [text] }');
  }
  const skipped = checkSkipped(result.skipped, limits);
  if (result.files.length > limits.entries) throw bad(`files: at most ${limits.entries} entries`);
  const files = new Map();
  const folders = new Map();
  let total = 0;
  const entries = Array.from(result.files).map((x, i) => {
    const f = `files[${i}]`;
    if (!isObject(x) || Object.keys(x).length !== 2 || !Array.isArray(x.path) || (Object.hasOwn(x, 'text') === Object.hasOwn(x, 'copy'))) {
      throw bad(`${f}: must be { path, text } or { path, copy }`);
    }
    // Read once, here: every check and the write use this copy, never the plug-in's array again.
    const parts = [...x.path];
    if (parts.length < 1 || parts.length > limits.parts) throw bad(`${f}.path: must have 1 to ${limits.parts} parts`);
    parts.forEach((p, j) => { if (typeof p !== 'string' || !PART.test(p)) throw bad(`${f}.path[${j}]: must be a letter or digit, then letters, digits, . _ or -, up to 128`); });
    if (!EXTENSIONS.includes(extname(parts[parts.length - 1]))) throw bad(`${f}.path: the file name must end in ${EXTENSIONS.join(' ')}`);
    const rel = parts.join('/');
    const low = rel.toLowerCase();
    if (files.has(low) || folders.has(low)) throw bad(`${f}.path: ${rel} equals another path once lower-cased`);
    files.set(low, rel);
    for (let k = 1; k < parts.length; k++) {
      const pre = parts.slice(0, k).join('/');
      const lowPre = pre.toLowerCase();
      if (files.has(lowPre) || (folders.has(lowPre) && folders.get(lowPre) !== pre)) throw bad(`${f}.path: the folder ${pre} equals another path once lower-cased`);
      folders.set(lowPre, pre);
    }
    if (Object.hasOwn(x, 'text')) {
      if (typeof x.text !== 'string') throw bad(`${f}.text: must be text`);
      const size = Buffer.byteLength(x.text, 'utf8');
      if (size > limits.text) throw bad(`${f}.text: is over ${limits.text} bytes`);
      total += size;
      if (total > limits.total) throw bad(`files: the texts are over ${limits.total} bytes in all`);
      return { parts, rel, text: x.text };
    }
    return { parts, rel, copy: checkCopy(f, x.copy, e, scope) };
  });
  return { entries, skipped };
}

/** The source file of a copy, or the reason it is skipped. */
function sourceOf(c, e, limits) {
  const what = `${c.skill}/${c.task}/${c.arm}/${c.n}/${c.name}`;
  if (e.kind === 'pilot') return { why: `${what}: the pilot round kept no transcripts, diffs or files` };
  let dir;
  try { dir = runFolder(e.dir, c.skill, c.task, c.arm, c.n); } catch { return { why: `${what}: the run folder is missing or a link` }; }
  const file = join(dir, c.name);
  const st = lstatOrNull(file);
  if (!st) return { why: `${what}: is missing` };
  if (!st.isFile()) return { why: `${what}: is ${st.isSymbolicLink() ? 'a link, which is never followed' : 'not a plain file'}` };
  if (st.size > limits.copy) return { why: `${what}: is over ${limits.copy} bytes` };
  return { file };
}

/** Every existing part of an entry under the owned folder: folders real folders, the file absent or a plain file. */
function checkOnDisk(owned, folder, parts) {
  let cur = owned;
  for (const [i, p] of parts.entries()) {
    cur = join(cur, p);
    const st = lstatOrNull(cur);
    if (!st) return;
    const rel = `${folder}/${parts.slice(0, i + 1).join('/')}`;
    if (st.isSymbolicLink()) throw onDisk(`${rel}: is a link, which is never followed or written through`);
    if (i < parts.length - 1 && !st.isDirectory()) throw onDisk(`${rel}: is in the way: it must be a folder`);
    if (i === parts.length - 1 && !st.isFile()) throw onDisk(`${rel}: is in the way: it must be a plain file`);
  }
}

/** Writes one file through `.<name>.<16 hex>.tmp` (flag wx) and a rename; a failed temp file is removed. */
function writeOne(dir, name, data) {
  const tmp = join(dir, `.${name}.${randomBytes(8).toString('hex')}.tmp`);
  try {
    writeFileSync(tmp, data, { flag: 'wx' });
    renameSync(tmp, join(dir, name));
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

/** Makes a folder unless it is there; one that is there must be a real folder. */
function folderAt(p) {
  try { mkdirSync(p); } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const st = lstatSync(p);
    if (st.isSymbolicLink() || !st.isDirectory()) throw onDisk(`${p}: is no longer a folder`);
  }
}

/**
 * Checks everything, then writes: { folder, files, skipped }. realTarget comes from checkTarget; folder is the
 * export's folder name; result is what exportFiles returned; e the experiment and scope { experiment, skill, task }.
 * A bad result is a 500 and something in the way on disk a 409, each with nothing written.
 */
export function writeExport({ realTarget, folder, result, e, scope, limits = LIMITS }) {
  const { entries, skipped: theirs } = checkResult(result, e, scope, limits);
  const owned = join(realTarget, folder);
  const ost = lstatOrNull(owned);
  if (ost && (ost.isSymbolicLink() || !ost.isDirectory() || !lstatOrNull(join(owned, MARKER))?.isFile())) {
    throw onDisk(`${folder}: exists and is not the bench's export folder`);
  }
  const skipped = [];
  const plan = [];
  for (const x of entries) {
    if (x.copy) {
      const src = sourceOf(x.copy, e, limits);
      if (src.why) { skipped.push(`${x.rel}: skipped: ${src.why}`); continue; }
      plan.push({ ...x, file: src.file });
    } else plan.push(x);
  }
  if (ost) for (const x of plan) checkOnDisk(owned, folder, x.parts);
  // Every check passed: only now is anything made or written.
  if (!ost) {
    mkdirSync(owned);
    writeOne(owned, MARKER, MARKER_TEXT);
  }
  for (const x of plan) {
    let dir = owned;
    for (const p of x.parts.slice(0, -1)) { dir = join(dir, p); folderAt(dir); }
    writeOne(dir, x.parts[x.parts.length - 1], x.copy ? readFileSync(x.file) : x.text);
  }
  return { folder: owned, files: plan.map((x) => x.rel).sort(byCodeUnit), skipped: [...skipped, ...theirs] };
}
