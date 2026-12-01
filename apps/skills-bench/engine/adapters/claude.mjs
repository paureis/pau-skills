// Skills Bench engine: the adapter for the local `claude` command. It plans how a run is logged in (auth), checks
// that a login is there, runs one headless run in a run folder and reads its transcript. The interface every adapter
// implements, and what isolation each auth mode gives: ../ADAPTERS.md.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { candidateArgv, childEnv, claudeCommand, extractActions } from '../../../../skills/verification/skill-eval/skill-eval-core.mjs';
import { microsArg } from '../../../../skills/verification/skill-eval/skill-eval-files.mjs';
import { usdMicros, firstLine, lastLines } from '../../lib/run/common.mjs';
import { lastResult } from '../../lib/run/collect.mjs';

const KEY = 'ANTHROPIC_API_KEY';
const TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN';
/** How long a run has, after SIGTERM at its timeout, before its process group gets SIGKILL. */
const KILL_GRACE_MS = 2000;
/** How long, after SIGKILL, a process that left the group may hold standard output before the run stops waiting. */
const LAST_WAIT_MS = 2000;
/** The longest timeoutMin a run may have, the task rule's maximum. */
const MAX_TIMEOUT_MIN = 120;
const STDERR_KEEP = 4000;
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * How a run is logged in, from the `auth` setting and the environment (read only, never stored or printed):
 * { auth, isolation: "empty-home"|"real-home", passEnv: [names], realHome, problem }. problem is null or a sentence.
 */
function authPlan({ auth, env = process.env } = {}) {
  const plan = (isolation, passEnv, problem = null) => ({ auth, isolation, passEnv, realHome: isolation === 'real-home', problem });
  if (auth === 'api-key') return plan('empty-home', [KEY], env[KEY] ? null : `auth "api-key" needs ${KEY} set and not empty`);
  if (auth === 'login') {
    if (env[TOKEN]) return plan('empty-home', [TOKEN]);
    return plan('real-home', [], env.HOME ? null : `auth "login" without ${TOKEN} runs with your HOME, and HOME is not set`);
  }
  return plan(null, [], 'auth must be "login" or "api-key"');
}

/**
 * Why passEnv may not go with this plan, or null. Only the plan's own variable may be an ANTHROPIC_ or CLAUDE_ one:
 * another would add a second login (the other mode's variable, ANTHROPIC_AUTH_TOKEN) or undo the empty HOME
 * (CLAUDE_CONFIG_DIR). HOME is set by the plan.
 */
function passProblem(plan, passEnv) {
  const bad = passEnv.find((n) => (n === 'HOME' || /^(ANTHROPIC|CLAUDE)_/.test(n)) && !plan.passEnv.includes(n));
  return bad ? `passEnv names ${bad}, which would change the login or the HOME of a run; auth "${plan.auth}" passes on ${plan.passEnv.join(', ') || 'no auth variable'}` : null;
}

/** fn(dir, home) in a new temp folder with an empty home folder in it, removed afterwards. */
function inScratch(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'a-'));
  try {
    mkdirSync(join(dir, 'home'));
    return fn(dir, join(dir, 'home'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Null when `claude auth status` reports a login with the HOME and variables the runs will get, else the reason. It
 * proves a login is present, not that it works.
 */
function checkAuth(plan, { env = process.env, passEnv = [] } = {}) {
  if (plan.problem) return plan.problem;
  const bad = passProblem(plan, passEnv);
  if (bad) return bad;
  return inScratch((dir, emptyHome) => {
    const { file, args } = claudeCommand(['auth', 'status']);
    const r = spawnSync(file, args, {
      cwd: dir, env: childEnv(env, plan.realHome ? env.HOME : emptyHome, [...plan.passEnv, ...passEnv]), encoding: 'utf8', timeout: 120_000,
    });
    let loggedIn = false;
    try { loggedIn = JSON.parse(r.stdout).loggedIn === true; } catch { /* not JSON */ }
    if (r.status === 0 && loggedIn) return null;
    const how = plan.realHome ? 'with your HOME' : `under an empty HOME with ${plan.passEnv.join(', ')}`;
    return `claude auth status found no login ${how} (exit ${r.status ?? r.error?.code ?? r.signal})`;
  });
}

/** The first line of `claude --version`, or "unknown". */
function version({ env = process.env } = {}) {
  return inScratch((dir, home) => {
    const { file, args } = claudeCommand(['--version']);
    const r = spawnSync(file, args, { cwd: dir, env: childEnv(env, home), encoding: 'utf8', timeout: 60_000 });
    return (r.status === 0 && firstLine(r.stdout)) || 'unknown';
  });
}

/** Where a skill goes in a project, relative, with /. */
const skillPath = (name) => `.claude/skills/${name}`;

/** Copies the skill folder (it holds a SKILL.md) into the project, under skillPath(name). */
function installSkill(project, skillDir, name) {
  if (!SKILL_NAME.test(String(name))) throw new Error(`the skill name ${name} may hold only letters, digits, dot, underscore and -`);
  if (!existsSync(join(skillDir, 'SKILL.md'))) throw new Error(`${skillDir} has no SKILL.md`);
  cpSync(skillDir, join(project, skillPath(name)), { recursive: true });
}

/**
 * One headless run in `project`. `skill` is the skill's name for the with arm and null for the without arm. Standard
 * output goes to transcriptFile as it arrives. At timeoutMin the run's process group gets SIGTERM, then SIGKILL, and
 * LAST_WAIT_MS after that the run resolves even if a process that left the group still holds standard output. When
 * `signal` (an AbortSignal) aborts, the group is killed the same way. Resolves { exit, signal, seconds, timedOut,
 * aborted, stderrTail }; rejects, before claude starts, on a bad setting.
 */
async function run({
  project, home, prompt, model, skill = null, allowTools = [], timeoutMin, maxBudgetMicros = 0, plan, env = process.env,
  passEnv = [], transcriptFile, signal = null,
}) {
  if (!model) throw new Error('refused: a run needs a model');
  if (plan.problem) throw new Error(`refused: ${plan.problem}`);
  const bad = passProblem(plan, passEnv);
  if (bad) throw new Error(`refused: ${bad}`);
  if (!(typeof timeoutMin === 'number' && timeoutMin > 0 && timeoutMin <= MAX_TIMEOUT_MIN)) {
    throw new Error(`refused: timeoutMin must be a number above 0 and at most ${MAX_TIMEOUT_MIN}`);
  }
  if (!Number.isSafeInteger(maxBudgetMicros) || maxBudgetMicros < 0) throw new Error('refused: maxBudgetMicros must be a whole number of micro-dollars, 0 or more');
  const argv = candidateArgv({ prompt, model, skill, allowTools, maxBudgetUsd: maxBudgetMicros >= 1 ? microsArg(maxBudgetMicros) : null });
  const childEnvironment = childEnv(env, plan.realHome ? env.HOME : home, [...plan.passEnv, ...passEnv]);
  mkdirSync(dirname(transcriptFile), { recursive: true });
  const out = createWriteStream(transcriptFile);
  const { file, args } = claudeCommand(argv);
  const started = Date.now();
  return new Promise((done) => {
    let stderr = '';
    let timedOut = false;
    let aborted = false;
    let stopping = false;
    let killer = null;
    let last = null;
    let exited = { code: null, signal: null };
    let settled = false;
    // Detached, so the run leads its own process group and a timeout reaches every process it started.
    const child = spawn(file, args, { cwd: project, env: childEnvironment, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const group = (sig) => { try { process.kill(-child.pid, sig); } catch { /* the group is gone */ } };
    const stop = () => {
      if (stopping || settled) return;
      stopping = true;
      group('SIGTERM');
      killer = setTimeout(() => {
        group('SIGKILL');
        // A process that left the group can still hold standard output open: stop waiting for it.
        last = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
          finish(exited.code, exited.signal);
        }, LAST_WAIT_MS);
      }, KILL_GRACE_MS);
    };
    const timer = setTimeout(() => { if (!stopping) timedOut = true; stop(); }, timeoutMin * 60_000);
    const onAbort = () => { if (!stopping && !settled) aborted = true; stop(); };
    const finish = (exit, sig, error = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killer);
      clearTimeout(last);
      signal?.removeEventListener('abort', onAbort);
      const seconds = Math.round((Date.now() - started) / 1000);
      out.end(() => done({ exit, signal: sig, seconds, timedOut, aborted, stderrTail: lastLines(`${stderr}\n${error}`, 5) }));
    };
    child.stdout.pipe(out, { end: false });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr = (stderr + d).slice(-STDERR_KEEP); });
    child.on('exit', (code, sig) => { exited = { code, signal: sig }; });
    child.on('error', (e) => finish(null, null, e.message));
    child.on('close', (code, sig) => finish(code, sig));
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** The last result line's duration_ms when it is a number, else null. */
function durationMs(text) {
  const ms = lastResult(text)?.duration_ms;
  return typeof ms === 'number' ? ms : null;
}

/** The last result line's result (the agent's final answer) when it is a string, else null. */
function finalText(text) {
  const r = lastResult(text)?.result;
  return typeof r === 'string' ? r : null;
}

/**
 * The facts of one transcript a result needs. skillStarted counts a Skill step of the main agent only, named <skill>
 * or <plugin>:<skill>; a subagent's call does not count. costMicros is the reported cost in whole micro-dollars,
 * rounded half up once, here; null when there is none. claude reports dollars, so a token price is not used.
 */
function read(text, { skill = null } = {}) {
  const x = extractActions(text);
  const named = (s) => { const n = s.target.split(/\s/)[0]; return n === skill || n.endsWith(`:${skill}`); };
  return {
    finished: x.finished, modelReported: x.model, costMicros: usdMicros(x.costUsd), turns: x.turns,
    toolCalls: x.steps.length, failedToolCalls: x.steps.filter((s) => s.failed !== null).length, denials: x.denials.length,
    skillStarted: !!skill && x.steps.some((s) => s.tool === 'Skill' && !s.bySubagent && named(s)),
    resultSubtype: lastResult(text)?.subtype ?? null, steps: x.steps,
  };
}

export const claude = {
  id: 'claude', auths: ['login', 'api-key'], projectDirs: ['.claude'], needsCheck: false, stopsOnCost: true,
  authPlan, checkAuth, version, skillPath, installSkill, run, read, durationMs, finalText,
};
