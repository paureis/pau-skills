// Skills Bench engine: the command line of engine.mjs and its settings file, engine.json. ENGINE.md has every command.
import { readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { REPO, DIFFICULTIES, parseUsdMicros } from '../lib/run/common.mjs';
import { ADAPTERS, adapterOf } from './adapters/index.mjs';

export const SETTINGS_FORMAT = 'skills-bench-engine/1';
export const DEFAULT_SETTINGS = join(REPO, 'apps', 'skills-bench', 'engine.json');
export const AUTHS = ['login', 'api-key'];
const DEFAULT_CHECKS = join(REPO, 'apps', 'skills-bench', 'engine', 'adapter-checks.json');
/** A model id, as a check record and a token price name it. */
export const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:@\/\[\]-]{0,199}$/;
/** The token prices of one model, each US dollars per million tokens. */
const TOKEN_PRICES = ['input', 'cachedInput', 'output'];

export const USAGE = `usage:
  node apps/skills-bench/engine.mjs list [--settings <file>]
  node apps/skills-bench/engine.mjs plan --model <id> [--skill <name>]... [--task <id>]... [--n <n>] [--max-usd <x>]
      [--price <difficulty>=<usd>]... [--settings <file>]
  node apps/skills-bench/engine.mjs run --model <id> --runs <dir> --max-usd <x> [--adapter <id>] [--auth login|api-key]
      [--skill <name>]... [--task <id>]... [--n <n>] [--parallel <k>] [--seed <s>] [--price <difficulty>=<usd>]...
      [--pass-env <NAME>...] [--settings <file>]
  node apps/skills-bench/engine.mjs run --resume <experiment folder> --max-usd <x> [--adapter <id>] [--pass-env <NAME>...]
  node apps/skills-bench/engine.mjs report <experiment folder> [--write] [--settings <file>]
  node apps/skills-bench/engine.mjs adapter-check --adapter <id> --model <id> --max-usd <x> --runs <dir> [--timeout-min <m>]
      [--pass-env <NAME>...] [--settings <file>]
Exit codes: 0 done; 1 refused or failed; 2 usage.`;

/** A mistake on the command line: exit 2 with the usage. */
export class UsageError extends Error {}

const RUN = {
  '--model': 'one', '--runs': 'one', '--max-usd': 'one', '--adapter': 'one', '--auth': 'one', '--skill': 'many', '--task': 'many',
  '--n': 'one', '--parallel': 'one', '--seed': 'one', '--price': 'many', '--pass-env': 'list', '--resume': 'one',
};
const FLAGS = {
  list: {},
  plan: { '--model': 'one', '--skill': 'many', '--task': 'many', '--n': 'one', '--max-usd': 'one', '--price': 'many' },
  run: RUN,
  report: { '--write': 'bool' },
  'adapter-check': { '--adapter': 'one', '--model': 'one', '--max-usd': 'one', '--runs': 'one', '--timeout-min': 'one', '--pass-env': 'list' },
};
/** The time limit of each canary run, in minutes, when adapter-check has no --timeout-min. */
const CHECK_TIMEOUT_MIN = 5;
// What a resume may not be given: the runs folder is the experiment's parent, and the settings and prices are the
// experiment's own.
const NOT_ON_RESUME = ['--runs', '--price', '--settings'];
const fail = (msg) => { throw new UsageError(msg); };
const camel = (flag) => flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/** The command line as { cmd, settings, ... }; throws a UsageError on anything it does not understand. */
export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd) fail('');
  if (!Object.hasOwn(FLAGS, cmd)) fail(`unknown command ${cmd}`);
  const flags = { ...FLAGS[cmd], '--settings': 'one' };
  const raw = {};
  const free = [];
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (!flag.startsWith('-')) { free.push(flag); continue; }
    const kind = Object.hasOwn(flags, flag) ? flags[flag] : null;
    if (!kind) fail(`unknown option ${flag}`);
    if (kind === 'bool') { raw[flag] = true; continue; }
    if (kind === 'list') {
      const start = i + 1;
      while (rest[i + 1] !== undefined && !rest[i + 1].startsWith('-')) i++;
      if (i < start) fail(`${flag} needs a value`);
      (raw[flag] ||= []).push(...rest.slice(start, i + 1));
      continue;
    }
    const val = rest[++i];
    if (val === undefined || val.startsWith('--')) fail(`${flag} needs a value`);
    if (kind === 'many') (raw[flag] ||= []).push(val);
    else if (flag in raw) fail(`${flag} is given twice`);
    else raw[flag] = val;
  }
  const o = { cmd, settings: raw['--settings'] ?? DEFAULT_SETTINGS };
  for (const [flag, v] of Object.entries(raw)) if (flag !== '--settings') o[camel(flag)] = v;
  o.skills = raw['--skill'] || [];
  o.tasks = raw['--task'] || [];
  o.prices = raw['--price'] || [];
  o.passEnv = raw['--pass-env'] || [];
  for (const n of o.passEnv) if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) fail(`--pass-env takes variable names: ${n}`);
  const int = (flag, min, max) => {
    if (raw[flag] === undefined) return undefined;
    if (!/^\d+$/.test(raw[flag]) || Number(raw[flag]) < min || Number(raw[flag]) > max) fail(`${flag} must be a whole number from ${min} to ${max}`);
    return Number(raw[flag]);
  };
  o.n = int('--n', 1, 20);
  o.parallel = int('--parallel', 1, 100);
  o.seed = int('--seed', 0, 2 ** 31);
  if (o.auth !== undefined && !AUTHS.includes(o.auth)) fail(`--auth takes ${AUTHS.join(' or ')}`);
  if (cmd === 'report') {
    if (free.length !== 1) fail('report takes one experiment folder');
    o.dir = free[0];
  } else if (free.length) fail(`unexpected argument ${free[0]}`);
  if (cmd === 'plan' && o.model === undefined) fail('plan needs --model');
  if (cmd === 'adapter-check') {
    for (const f of ['--adapter', '--model', '--max-usd', '--runs']) if (raw[f] === undefined) fail(`adapter-check needs ${f}`);
    o.timeoutMin = int('--timeout-min', 1, 30) ?? CHECK_TIMEOUT_MIN;
  }
  if (cmd === 'run' && o.resume !== undefined) {
    for (const f of NOT_ON_RESUME) if (raw[f] !== undefined) fail(`run --resume takes no ${f}: the experiment has its own`);
  } else if (cmd === 'run') {
    for (const f of ['--model', '--runs']) if (raw[f] === undefined) fail(`run needs ${f}`);
  }
  return o;
}

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const KEYS = ['format', 'registry', 'adapter', 'auth', 'n', 'usdPerRun', 'hardStopFactor', 'parallel', 'allowTools', 'adapterChecks',
  'usdPerMillionTokens'];
const quoted = (list) => list.map((a) => `"${a}"`).join(' or ');

/** usdPerMillionTokens as a Map from model id to { input, cachedInput, output } in micro-dollars; problems are added. */
function tokenPricesOf(table, problems) {
  const prices = new Map();
  if (table === undefined) return prices;
  if (!isObject(table)) { problems.push('usdPerMillionTokens must be an object from model id to prices'); return prices; }
  for (const [model, p] of Object.entries(table)) {
    if (!MODEL_ID.test(model)) { problems.push(`usdPerMillionTokens: ${JSON.stringify(model)} is not a model id`); continue; }
    if (!isObject(p)) { problems.push(`usdPerMillionTokens.${model} must be an object of input, cachedInput and output`); continue; }
    const micros = {};
    for (const k of TOKEN_PRICES) {
      micros[k] = typeof p[k] === 'string' ? parseUsdMicros(p[k]) : null;
      const rule = 'US dollars above 0 with at most 6 decimals, as a string such as "1.25"';
      if (p[k] === undefined) problems.push(`usdPerMillionTokens.${model}.${k} is missing: give ${rule}`);
      else if (!micros[k]) problems.push(`usdPerMillionTokens.${model}.${k} must be ${rule}: ${JSON.stringify(p[k])}`);
    }
    for (const k of Object.keys(p)) if (!TOKEN_PRICES.includes(k)) problems.push(`usdPerMillionTokens.${model}.${k} is not a price (${TOKEN_PRICES.join(', ')})`);
    prices.set(model, micros);
  }
  return prices;
}

/**
 * engine.json, checked: { file, registry (absolute), adapter (the id), auth, n, priceMicros, hardStopFactor, parallel,
 * allowTools, adapterChecks (absolute), tokenPrices (a Map) }. Paths in it are relative to the repository root, or
 * absolute. Throws one Error listing every problem.
 */
export function loadSettings(file = DEFAULT_SETTINGS) {
  const where = resolve(file);
  let s;
  try { s = JSON.parse(readFileSync(where, 'utf8')); } catch (e) { throw new Error(`${where} is not readable JSON (${e.message})`); }
  if (!isObject(s)) throw new Error(`${where}: the settings are a JSON object`);
  const problems = [];
  const whole = (k, min, max) => {
    if (!Number.isInteger(s[k]) || s[k] < min || s[k] > max) problems.push(`${k} must be a whole number from ${min} to ${max}: ${JSON.stringify(s[k])}`);
  };
  for (const k of Object.keys(s)) if (!KEYS.includes(k)) problems.push(`${k} is not a setting (${KEYS.join(', ')})`);
  if (s.format !== SETTINGS_FORMAT) problems.push(`format must be "${SETTINGS_FORMAT}"`);
  if (typeof s.registry !== 'string' || !s.registry.trim()) problems.push('registry must be a path to registry.json');
  // An adapter that is not registered: the auth is checked against the auths of every registered adapter.
  let auths = [...new Set([...ADAPTERS.values()].flatMap((a) => a.auths))];
  try { auths = adapterOf(s.adapter).auths; } catch (e) { problems.push(e.message); }
  if (!auths.includes(s.auth)) problems.push(`auth must be ${quoted(auths)}`);
  whole('n', 1, 20);
  whole('hardStopFactor', 1, 10);
  whole('parallel', 1, 100);
  const priceMicros = {};
  for (const d of DIFFICULTIES) {
    const v = isObject(s.usdPerRun) ? s.usdPerRun[d] : undefined;
    const m = typeof v === 'string' ? parseUsdMicros(v) : null;
    if (!m) problems.push(`usdPerRun.${d} must be US dollars above 0 with at most 6 decimals, as a string such as "0.15": ${JSON.stringify(v)}`);
    priceMicros[d] = m;
  }
  if (isObject(s.usdPerRun)) for (const k of Object.keys(s.usdPerRun)) if (!DIFFICULTIES.includes(k)) problems.push(`usdPerRun.${k} is not a difficulty`);
  if (!Array.isArray(s.allowTools) || !s.allowTools.every((t) => typeof t === 'string' && t.trim())) {
    problems.push('allowTools must be a list of tool rules, each a non-empty string');
  }
  const checks = s.adapterChecks ?? DEFAULT_CHECKS;
  if (typeof checks !== 'string' || !checks.trim()) problems.push('adapterChecks must be a path to the check records file');
  const tokenPrices = tokenPricesOf(s.usdPerMillionTokens, problems);
  if (problems.length) {
    throw new Error(`${where} has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  }
  return {
    file: where, registry: isAbsolute(s.registry) ? s.registry : join(REPO, s.registry), adapter: s.adapter, auth: s.auth, n: s.n,
    priceMicros, hardStopFactor: s.hardStopFactor, parallel: s.parallel, allowTools: s.allowTools,
    adapterChecks: isAbsolute(checks) ? checks : join(REPO, checks), tokenPrices,
  };
}
