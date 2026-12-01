// Shared setup for the engine run tests (tests/skills-bench-engine-run.test.mjs and -e2e.test.mjs): a sandbox per test
// (its own temp folder, HOME, fake log and runs folder), the engine started as a command with the fake claude, and
// readers for what it wrote. Every engine child gets HOME and TMPDIR inside the sandbox, never the real ones.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from '../../../../helpers.mjs';

export const FIX = repo('tests', 'fixtures', 'skills-bench', 'engine', 'experiment');
export const ENGINE = repo('apps', 'skills-bench', 'engine.mjs');
export const FAKE = repo('tests', 'fixtures', 'skills-bench', 'engine', 'fake-claude.mjs');
export const SETTINGS = join(FIX, 'engine.json');
export const KEY = 'sk-placeholder-0000';
export const SLUGS = { 'name-list': 'order-names', 'notes-folder': 'clean-notes' };

/** A new sandbox: { dir, tmp, home, log, runs }; runs is not made, so a test can see that nothing was written. */
export function sandbox() {
  const dir = realpathSync(tempDir('q-'));
  const s = { dir, tmp: join(dir, 'tmp'), home: join(dir, 'home'), log: join(dir, 'log'), runs: join(dir, 'runs') };
  mkdirSync(s.tmp);
  mkdirSync(s.home);
  return s;
}

/** The engine child's environment: the fake, a placeholder key, the sandbox HOME and TMPDIR. undefined drops a name. */
export function envOf(s, extra = {}) {
  const env = { PATH: process.env.PATH, TMPDIR: s.tmp, HOME: s.home, SKILL_EVAL_CLAUDE: FAKE, FAKE_ENGINE_LOG: s.log, ANTHROPIC_API_KEY: KEY, ...extra };
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined));
}

/** Runs the engine to the end: { code, stdout, stderr }. */
export function engine(s, args, env = {}) {
  const r = spawnSync(process.execPath, [ENGINE, ...args], { cwd: s.dir, env: envOf(s, env), encoding: 'utf8', timeout: 50_000 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Starts the engine: { child, done } where done resolves { code, signal, stdout, stderr }. */
export function startEngine(s, args, env = {}) {
  const child = spawn(process.execPath, [ENGINE, ...args], { cwd: s.dir, env: envOf(s, env), stdio: ['ignore', 'pipe', 'pipe'] });
  const buf = { stdout: '', stderr: '' };
  child.stdout.setEncoding('utf8').on('data', (d) => { buf.stdout += d; });
  child.stderr.setEncoding('utf8').on('data', (d) => { buf.stderr += d; });
  const done = new Promise((r) => child.on('close', (code, signal) => r({ code, signal, ...buf })));
  return { child, done };
}

/** The arguments of a run on the fixture registry, with the fake's log passed on. */
export const runArgs = (s, ...extra) => ['run', '--settings', SETTINGS, '--model', 'fake-model', '--auth', 'api-key', '--runs', s.runs,
  '--max-usd', '5', ...extra, '--pass-env', 'FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE'];

/** The fake's log, oldest first, each record with its pid (from the file name). */
export function logs(s) {
  if (!existsSync(s.log)) return [];
  return readdirSync(s.log).filter((n) => n.endsWith('.json'))
    .map((n) => ({ pid: Number(n.split('-')[0]), ...JSON.parse(readFileSync(join(s.log, n), 'utf8')) }))
    .sort((a, b) => a.at - b.at);
}
export const runLogs = (s) => logs(s).filter((l) => l.kind === 'run');
/** A run in the log as "<task> <arm>". */
export const runName = (l) => `${SLUGS[l.cwd.split(/[\\/]/).pop()]} ${l.skill ? 'with' : 'without'}`;

/** The experiment folders under the runs folder, by name. */
export const experiments = (s) => (existsSync(s.runs) ? readdirSync(s.runs).filter((n) => /^\d{4}-\d{2}-\d{2}/.test(n)).sort() : []);
/** The one experiment folder of a sandbox. */
export function experimentDir(s) {
  const ids = experiments(s);
  assert.equal(ids.length, 1, `experiments: ${ids.join(', ')}`);
  return join(s.runs, ids[0]);
}
export const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));

/** Every run folder of an experiment: [{ skill, task, arm, n, dir }]. */
export function runDirs(dir) {
  const out = [];
  const subs = (d) => readdirSync(d).filter((n) => statSync(join(d, n)).isDirectory()).sort();
  for (const skill of subs(dir)) {
    for (const task of subs(join(dir, skill))) {
      for (const arm of subs(join(dir, skill, task))) {
        for (const n of subs(join(dir, skill, task, arm))) out.push({ skill, task, arm, n: Number(n), dir: join(dir, skill, task, arm, n) });
      }
    }
  }
  return out;
}
/** Every result.json of an experiment, with its folder. */
export const results = (dir) => runDirs(dir).filter((r) => existsSync(join(r.dir, 'result.json'))).map((r) => ({ ...r, rec: readJson(join(r.dir, 'result.json')) }));

/** Every file under a folder, as absolute paths. */
export function filesUnder(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

/** Waits for cond() to be true, checking every 25 ms, for up to ms. */
export async function until(cond, ms = 20_000, what = 'the condition') {
  const end = Date.now() + ms;
  // A probe that throws (a folder not made yet) counts as not yet.
  const probe = () => { try { return cond(); } catch { return false; } };
  while (!probe()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** True while a process with this pid exists. */
export function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** The run folders (r-*) left in the sandbox's temp folder. */
export const leftRoots = (s) => readdirSync(s.tmp).filter((n) => n.startsWith('r-'));

/** A settings file in the sandbox: the fixture's engine.json with `patch` over it. */
export function writeSettings(s, patch = {}) {
  const file = join(s.dir, `engine-${readdirSync(s.dir).length}.json`);
  writeFileSync(file, JSON.stringify({ ...readJson(SETTINGS), ...patch }, null, 2));
  return file;
}

/** A copy of the fixture tasks in the sandbox, with a registry and settings that use it: { settings, tasksDir }. */
export function fixtureCopy(s, patch = {}) {
  const tasksDir = join(s.dir, 'tasks');
  cpSync(join(FIX, 'tasks'), tasksDir, { recursive: true });
  const registry = join(s.dir, 'registry.json');
  writeFileSync(registry, JSON.stringify({ format: 'skills-bench-registry/1', skills: ['sort-lines', 'tidy-notes'].map((name) => (
    { name, from: { folder: join(FIX, 'skills', name) }, tasks: join(tasksDir, name) })) }));
  return { settings: writeSettings(s, { registry, ...patch }), tasksDir, registry };
}

/** The tools a run in the log was allowed, without its Skill(...) entry. */
export const toolsOf = (l) => l.argv.slice(l.argv.indexOf('--allowedTools') + 1).filter((a) => !a.startsWith('Skill('));

// ---------------------------------------------------------------------------------------------------------------
// codex: the fake codex, check records and settings for the codex engine tests (tests/skills-bench-engine-codex and
// -adapter-check). Each test file also sets SKILL_BENCH_CODEX in its own process.env before anything runs.
// ---------------------------------------------------------------------------------------------------------------

export const FAKE_CODEX = repo('tests', 'fixtures', 'skills-bench', 'engine', 'fake-codex.mjs');
/** What the engine child gets for codex: the fake and a placeholder key. */
export const CODEX_ENV = { SKILL_BENCH_CODEX: FAKE_CODEX, CODEX_API_KEY: KEY };
/** 1.25, 0.125 and 10 US dollars per million tokens: the fake's 1200 input (200 cached) and 300 output cost $0.004275. */
export const TOKEN_PRICE = { input: '1.25', cachedInput: '0.125', output: '10' };
export const FAKE_RUN_MICROS = 4275;

/** A passing check record of codex with fake-model and the fake's version, with `patch` over it. */
export const codexRecord = (patch = {}) => ({
  adapter: 'codex', agentVersion: 'codex-cli 9.9.9', model: 'fake-model', date: '2026-11-01T10:00:00.000Z', pass: true, chargedMicros: 8550,
  with: { finished: true, skillStarted: true, followed: true }, without: { finished: true, skillStarted: false, followed: false }, ...patch,
});

/** A check records file in the sandbox holding `checks`. */
export function checksFile(s, checks = []) {
  const file = join(s.dir, `checks-${readdirSync(s.dir).length}.json`);
  writeFileSync(file, JSON.stringify({ format: 'skills-bench-adapter-checks/1', checks }, null, 2));
  return file;
}

/** Settings for codex: the fixture's with a sandbox records file and, unless price is null, the fake-model's price. */
export function codexSettings(s, { checks = [codexRecord()], price = TOKEN_PRICE, ...patch } = {}) {
  return writeSettings(s, { adapterChecks: checksFile(s, checks), ...(price ? { usdPerMillionTokens: { 'fake-model': price } } : {}), ...patch });
}

/** The arguments of a codex run of one task, n 1, with the fake's log and mode passed on. */
export const codexArgs = (s, settings, ...extra) => ['run', '--settings', settings, '--model', 'fake-model', '--adapter', 'codex', '--auth', 'api-key',
  '--runs', s.runs, '--max-usd', '5', '--task', 'order-names', '--n', '1', '--seed', '7', ...extra, '--pass-env', 'FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE'];

/** The engine to the end with the fake codex: { code, stdout, stderr }. */
export const codexEngine = (s, args, env = {}) => engine(s, args, { ...CODEX_ENV, ...env });

/** git in a test repository, with the sandbox HOME and no system config, no signing and no upkeep. */
export function git(s, cwd, ...args) {
  const r = spawnSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'commit.gpgsign=false', '-c', 'user.name=Sam Rivera',
    '-c', 'user.email=sam@example.com', ...args], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: s.home, GIT_CONFIG_NOSYSTEM: '1' } });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
