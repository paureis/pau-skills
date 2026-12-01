// Skills Bench app: what every request must carry and every value from a request must look like. The server binds to
// 127.0.0.1; this module refuses a foreign Host, a foreign Origin and a cross-site fetch, checks the per-start token of
// a request that changes state, and checks each field before it reaches a file, a child process or the engine.
// apps/skills-bench/app/API.md lists the rules.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { NAME } from '../../engine/registry.mjs';
import { parseUsdMicros } from '../../lib/run/common.mjs';

export const APP_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; "
  + "frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'";
/** The share report's own policy, sent instead of APP_CSP: inline style only, nothing loaded, and a sandbox. */
export const REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; sandbox";
export const MAX_BODY = 64 * 1024;
export const N_MIN = 1;
export const N_MAX = 20;
export const QUESTION_MAX = 2000;
export const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:@/[\]-]{0,199}$/;
export const ENGINE_ID = /^\d{4}-\d{2}-\d{2}(-\d{1,4})?$/;
export const RUN_N = /^[1-9]\d{0,3}$/;
export const JOB_ID = /^[0-9a-f]{16}$/;
export const ARMS = ['with', 'without'];
export const AUTHS = ['login', 'api-key'];
const API_KEY = /^[\x21-\x7e]{1,512}$/;

/** An answer with a status and { error }. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
/** A refused field: 400 with a message that names it. */
export const bad = (field, why) => new HttpError(400, `${field}: ${why}`);

/** True when the Host header is exactly 127.0.0.1:<port> or localhost:<port>. */
export const hostAllowed = (host, port) => host === `127.0.0.1:${port}` || host === `localhost:${port}`;
/** True when there is no Origin header, or it is this server's own origin. */
export const originAllowed = (origin, port) => origin === undefined || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;

/** Why a request is refused before routing (403), or null. */
export function refusal(req, port) {
  if (!hostAllowed(req.headers.host, port)) return 'the Host header is not this server';
  if (!originAllowed(req.headers.origin, port)) return 'the Origin header is not this server';
  if (String(req.headers['sec-fetch-site'] ?? '').toLowerCase() === 'cross-site') return 'a cross-site request is refused';
  return null;
}

/** A new per-start token: 32 random bytes in hex. */
export const newToken = () => randomBytes(32).toString('hex');

/** True when `given` is the token, compared in constant time. */
export function tokenMatches(given, token) {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** True for application/json, with or without parameters such as charset. */
export const isJsonType = (type) => typeof type === 'string' && type.split(';')[0].trim().toLowerCase() === 'application/json';

// Each check returns the value as the server uses it, or throws a 400 that names the field.

export function checkName(field, v) {
  if (typeof v !== 'string' || !NAME.test(v)) throw bad(field, 'must be lowercase letters and digits, words joined by single -');
  return v;
}

export function checkArm(v) {
  if (!ARMS.includes(v)) throw bad('arm', 'must be with or without');
  return v;
}

/** A run number from a path: 1 to 9999, no leading zero. */
export function checkRunN(v) {
  if (typeof v !== 'string' || !RUN_N.test(v)) throw bad('n', 'must be a run number such as 1');
  return Number(v);
}

/** Runs per task: a whole number from N_MIN to N_MAX. */
export function checkN(v) {
  if (!Number.isInteger(v) || v < N_MIN || v > N_MAX) throw bad('n', `must be a whole number from ${N_MIN} to ${N_MAX}`);
  return v;
}

/** The cap: a string of US dollars above 0 with at most 6 decimals, as whole micro-dollars. */
export function checkCap(v) {
  const m = typeof v === 'string' ? parseUsdMicros(v) : null;
  if (!m) throw bad('capUsd', 'must be a string of US dollars above 0 with at most 6 decimals, such as "2.5"');
  return m;
}

export function checkAuth(v) {
  if (!AUTHS.includes(v)) throw bad('auth', 'must be login or api-key');
  return v;
}

export function checkModel(v) {
  if (typeof v !== 'string' || !MODEL.test(v)) throw bad('model', 'must be a model id: letters, digits and . _ : @ / [ ] -, not starting with -');
  return v;
}

/** A list of task ids: 1 to 200 names, no repeats. */
export function checkTasks(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > 200) throw bad('tasks', 'must be a list of 1 to 200 task ids');
  v.forEach((t) => checkName('tasks', t));
  if (new Set(v).size !== v.length) throw bad('tasks', 'names a task twice');
  return v;
}

export function checkQuestion(v) {
  if (typeof v !== 'string' || v.trim().length < 1 || v.length > QUESTION_MAX) throw bad('question', `must be 1 to ${QUESTION_MAX} characters`);
  return v;
}

export function checkApiKey(v) {
  if (typeof v !== 'string' || !API_KEY.test(v)) throw bad('apiKey', 'must be 1 to 512 printable characters with no space');
  return v;
}

/** Path parts: each non-empty, not . or .., with no /, \ or NUL. */
export function checkParts(field, parts) {
  if (!parts.length) throw bad(field, 'is empty');
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..' || /[/\\\0]/.test(p)) throw bad(field, 'has an empty, . or .. part, or a \\ or NUL');
  }
  return parts;
}

/** The raw path of a request URL split on / and each part decoded; a part that does not decode is refused. */
export function splitPath(url) {
  const raw = String(url).split('?')[0].split('#')[0];
  if (!raw.startsWith('/')) throw new HttpError(400, 'path: must start with /');
  return raw.slice(1).split('/').map((p) => {
    try { return decodeURIComponent(p); } catch { throw new HttpError(400, 'path: a part does not decode'); }
  });
}
