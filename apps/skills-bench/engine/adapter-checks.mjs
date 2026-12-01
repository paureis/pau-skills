// Skills Bench engine: the check record gate. An adapter whose `needsCheck` is true may run only when the newest check
// record for it and the model passed. The records live in a tracked file (settings `adapterChecks`, by default
// adapter-checks.json next to this module). A record holds the facts of one conformance check and nothing else, so no
// account data can ride in. ENGINE.md, The check record gate, has the rules.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { NAME } from './registry.mjs';
import { MODEL_ID } from './args.mjs';
import { writeJsonAtomic } from './records.mjs';

export const CHECKS_FORMAT = 'skills-bench-adapter-checks/1';
const RECORD_KEYS = ['adapter', 'agentVersion', 'model', 'date', 'pass', 'chargedMicros', 'with', 'without'];
const ARM_KEYS = ['finished', 'skillStarted', 'followed'];
const FILE_KEYS = ['format', 'checks'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const extraKeys = (o, keys) => Object.keys(o).filter((k) => !keys.includes(k));
/** True for a time exactly as toISOString writes it: UTC, with milliseconds, and a day that exists. */
const isIsoTime = (d) => typeof d === 'string' && ISO.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString() === d;

/** Why one arm of a record is not { finished, skillStarted, followed } of booleans, or null. */
function armProblem(arm, name) {
  if (!isObject(arm)) return `${name} must be an object of ${ARM_KEYS.join(', ')}`;
  const extra = extraKeys(arm, ARM_KEYS);
  if (extra.length) return `${name}.${extra[0]} is not a field of an arm (${ARM_KEYS.join(', ')})`;
  const bad = ARM_KEYS.find((k) => typeof arm[k] !== 'boolean');
  return bad ? `${name}.${bad} must be true or false` : null;
}

/**
 * Why a check record is not usable, or null. It names the field, never its value. Any key outside the record's
 * fields is refused.
 */
export function checkProblem(r) {
  if (!isObject(r)) return 'a check record must be a JSON object';
  const extra = extraKeys(r, RECORD_KEYS);
  if (extra.length) return `${extra.join(', ')} is not a field of a check record (${RECORD_KEYS.join(', ')})`;
  if (typeof r.adapter !== 'string' || !NAME.test(r.adapter)) return 'adapter must be a plain name of lowercase letters, digits and -';
  if (typeof r.agentVersion !== 'string' || !r.agentVersion.trim()) return 'agentVersion must be a non-empty string';
  if (typeof r.model !== 'string' || !MODEL_ID.test(r.model)) return 'model must be a model id';
  if (!isIsoTime(r.date)) return 'date must be a UTC time as toISOString writes it, such as 2026-12-01T09:30:00.000Z';
  if (typeof r.pass !== 'boolean') return 'pass must be true or false';
  if (!Number.isSafeInteger(r.chargedMicros) || r.chargedMicros < 0) return 'chargedMicros must be a whole number of micro-dollars, 0 or more';
  return armProblem(r.with, 'with') ?? armProblem(r.without, 'without');
}

/** The check records of a file: [] when it does not exist. Throws one Error listing every problem. */
export function loadChecks(file) {
  if (!existsSync(file)) return [];
  let d;
  try { d = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${file} is not readable JSON (${e.message})`); }
  if (!isObject(d)) throw new Error(`${file}: the check records file is a JSON object`);
  const problems = extraKeys(d, FILE_KEYS).map((k) => `${k} is not a key of the file (${FILE_KEYS.join(', ')})`);
  if (d.format !== CHECKS_FORMAT) problems.push(`format must be "${CHECKS_FORMAT}"`);
  if (!Array.isArray(d.checks)) problems.push('checks must be a list of check records');
  else d.checks.forEach((r, i) => { const why = checkProblem(r); if (why) problems.push(`check ${i + 1}: ${why}`); });
  if (problems.length) {
    throw new Error(`${file} has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  }
  return d.checks;
}

/**
 * Adds a record at the end of a check records file, made when missing: checked with checkProblem first, then written
 * through a temp file and a rename. Throws, writing nothing, on a bad record or a file loadChecks refuses.
 */
export function appendCheck(file, record) {
  const why = checkProblem(record);
  if (why) throw new Error(`the engine will not add a check record to ${file}: ${why}`);
  const checks = loadChecks(file);
  mkdirSync(dirname(file), { recursive: true });
  writeJsonAtomic(file, { format: CHECKS_FORMAT, checks: [...checks, record] });
}

/** A warning when the installed agent is not the version the record was made with, else null. */
export function versionWarning(record, installedVersion) {
  if (installedVersion === record.agentVersion) return null;
  return `${record.adapter} here is ${installedVersion}, but its check of ${record.date} with ${record.model} ran ${record.agentVersion}; the check may not hold for this version`;
}

/**
 * The gate for a new run: { problem, warning, record }, each null or set. For an adapter with needsCheck false all
 * three are null. Otherwise the newest record (by date; on a tie the later in the list) for this adapter and model
 * decides: none, or one that failed, is a problem; one that passed is the record, with a warning when the installed
 * version differs from its agentVersion.
 */
export function gateOf({ adapter, model, checks, file, installedVersion }) {
  if (!adapter.needsCheck) return { problem: null, warning: null, record: null };
  let newest = null;
  for (const r of checks) {
    if (r.adapter === adapter.id && r.model === model && (!newest || Date.parse(r.date) >= Date.parse(newest.date))) newest = r;
  }
  const command = `node apps/skills-bench/engine.mjs adapter-check --adapter ${adapter.id} --model ${model} --max-usd <x> --runs <dir>`;
  if (!newest) {
    return { problem: `adapter ${adapter.id} has no check record for model ${model} in ${file}; run ${command} first`, warning: null, record: null };
  }
  if (!newest.pass) {
    return { problem: `the newest check of adapter ${adapter.id} with model ${model} in ${file}, of ${newest.date}, failed; fix the adapter, then run ${command}`, warning: null, record: null };
  }
  return { problem: null, warning: versionWarning(newest, installedVersion), record: newest };
}

/**
 * Why a resumed experiment may not go on, or null: an adapter with needsCheck must have kept a valid passing record
 * for itself and the experiment's model. The records file is not read again: an experiment keeps the setup it began with.
 */
export function keptCheckProblem(adapter, model, record) {
  if (!adapter.needsCheck) return null;
  const ok = checkProblem(record) === null && record.pass === true && record.adapter === adapter.id && record.model === model;
  return ok ? null : `this experiment has no passing check record for adapter ${adapter.id} with model ${model}, so it cannot be resumed; start a new experiment`;
}
