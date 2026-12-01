// Skills Bench app: safe reads under one run folder of an experiment. Every part of a path is checked with lstat, a
// link is refused, and the real path must stay inside the folder it was asked under. Reads are capped.
import { closeSync, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { isInside } from '../../lib/run/common.mjs';
import { ADAPTERS } from '../../engine/adapters/index.mjs';
import { HttpError, bad, checkParts } from './security.mjs';
import { byCodeUnit } from './format.mjs';

export const MAX_READ = 1024 * 1024;
export const MAX_FINAL_TEXT = 20_000;
const BINARY_PROBE = 8 * 1024;

const lstatOrNull = (p) => { try { return lstatSync(p); } catch { return null; } };

/**
 * The path of `parts` under `base`, checked part by part: each must exist and be no link, every part but the last a
 * folder, and the real path inside the real base. Throws 404 for a missing part and 400 for a link or a way out.
 */
export function under(base, parts, field) {
  checkParts(field, parts);
  let cur = base;
  for (const [i, p] of parts.entries()) {
    cur = join(cur, p);
    const st = lstatOrNull(cur);
    if (!st) throw new HttpError(404, `${field}: not found`);
    if (st.isSymbolicLink()) throw bad(field, 'is a link, which is never followed');
    if (i < parts.length - 1 && !st.isDirectory()) throw new HttpError(404, `${field}: not found`);
  }
  if (!isInside(realpathSync(cur), realpathSync(base))) throw bad(field, 'leads out of its folder');
  return cur;
}

/** The folder of one run: <experiment>/<skill>/<task>/<arm>/<n>. */
export const runFolder = (expDir, skill, task, arm, n) => under(expDir, [skill, task, arm, String(n)], 'run');

/** The first `max` bytes of a file: { buf, truncated }. */
function head(file, max) {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(max + 1);
    const got = readSync(fd, buf, 0, max + 1, 0);
    return { buf: buf.subarray(0, Math.min(got, max)), truncated: got > max };
  } finally {
    closeSync(fd);
  }
}

/** A plain file directly in the run folder, or null when there is none or it is not a plain file. */
function plainFile(runDir, name) {
  const p = join(runDir, name);
  const st = lstatOrNull(p);
  return st && st.isFile() ? p : null;
}

/** changes.diff as { text, truncated }, cut at MAX_READ bytes, or null when there is none. */
export function readDiff(runDir) {
  const file = plainFile(runDir, 'changes.diff');
  if (!file) return null;
  const { buf, truncated } = head(file, MAX_READ);
  return { text: buf.toString('utf8'), truncated };
}

/** True when the run folder has a files/ folder that is no link. */
export function hasFiles(runDir) {
  const st = lstatOrNull(join(runDir, 'files'));
  return !!st && st.isDirectory();
}

/** Every plain file under files/, as relative paths with /, in code-unit order. Links are never followed or listed. */
export function listFiles(runDir) {
  if (!hasFiles(runDir)) return [];
  const out = [];
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const r = prefix ? `${prefix}/${name}` : name;
      const st = lstatSync(p);
      if (st.isDirectory()) walk(p, r);
      else if (st.isFile()) out.push(r);
    }
  };
  walk(join(runDir, 'files'), '');
  return out.sort(byCodeUnit);
}

/** One file under files/ as UTF-8 text: { text, truncated }. A NUL in its first 8 KB refuses it as binary (415). */
export function readRunFile(runDir, parts) {
  if (!hasFiles(runDir)) throw new HttpError(404, 'path: this run kept no files');
  const file = under(join(runDir, 'files'), parts, 'path');
  if (!lstatSync(file).isFile()) throw new HttpError(404, 'path: not a file');
  const { buf, truncated } = head(file, MAX_READ);
  if (buf.subarray(0, BINARY_PROBE).includes(0)) throw new HttpError(415, 'path: the file is binary');
  return { text: buf.toString('utf8'), truncated };
}

/**
 * The transcript's final text as the run's own adapter reads it, cut at MAX_FINAL_TEXT characters; null when there is
 * none. A record with no adapter (older runs) is claude's; an id the registry does not hold gives null.
 */
export function finalTextOf(runDir, adapterId) {
  const adapter = ADAPTERS.get(adapterId ?? 'claude');
  const file = plainFile(runDir, 'transcript.jsonl');
  const text = adapter && file ? adapter.finalText(readFileSync(file, 'utf8')) : null;
  if (typeof text !== 'string') return { finalText: null, truncated: false };
  const truncated = text.length > MAX_FINAL_TEXT;
  return { finalText: truncated ? text.slice(0, MAX_FINAL_TEXT) : text, truncated };
}

/** True when the run folder holds `name` as a plain file, not a link. */
export const hasPlainFile = (runDir, name) => plainFile(runDir, name) !== null;

/**
 * One file under files/ (a relative path with /) for a plug-in's input: { text, binary, truncated }, cut at MAX_READ
 * bytes. A NUL in its first 8 KB gives text null and binary true. Checked part by part as readRunFile is.
 */
export function readRunFileText(runDir, rel) {
  const file = under(join(runDir, 'files'), rel.split('/'), 'path');
  const { buf, truncated } = head(file, MAX_READ);
  if (buf.subarray(0, BINARY_PROBE).includes(0)) return { text: null, binary: true, truncated };
  return { text: buf.toString('utf8'), binary: false, truncated };
}
