// Skills Bench engine: the adapter for the OpenAI Codex CLI (`codex exec --json`). It plans the API key login, checks
// that the binary starts, runs one headless run in a run folder and reads its JSONL transcript. codex reports tokens,
// never dollars, so the cost comes from the settings' token price. The rules: CODEX.md; the interface: ../ADAPTERS.md.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { childEnv, escapeRe } from '../../../../skills/verification/skill-eval/skill-eval-core.mjs';
import { firstLine } from '../../lib/run/common.mjs';
import { inScratch, refuseLimits, runProcess } from './process.mjs';

const KEY = 'CODEX_API_KEY';
const OPENAI = 'OPENAI_API_KEY';
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/**
 * The fixed flags of every run. No session files, no user config or rules, a sandbox that may write only the project
 * (and the temp folders), no approval prompts, no web search, and a shell for the agent's commands that does not
 * inherit codex's environment, so `env` in a command never shows CODEX_API_KEY.
 */
const FLAGS = ['exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'workspace-write', '-c', 'approval_policy="never"',
  '-c', 'web_search="disabled"', '-c', 'shell_environment_policy.inherit="core"'];
/** The transcript items that are tool calls. */
const TOOL_ITEMS = ['command_execution', 'file_change', 'mcp_tool_call', 'web_search'];
const TOKEN_KEYS = ['input_tokens', 'cached_input_tokens', 'output_tokens'];

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The command to start codex with argv: SKILL_BENCH_CODEX from process.env only (the tests point it at the fake), a
 * .mjs or .js path run with node, another path as it is; unset or empty, `codex` on PATH.
 */
export function codexCommand(argv) {
  const cmd = process.env.SKILL_BENCH_CODEX || 'codex';
  if (/\.(mjs|js)$/.test(cmd)) return { file: process.execPath, args: [cmd, ...argv] };
  return { file: cmd, args: argv };
}

/**
 * How a run is logged in: an API key only. keySource is the variable whose value a run gets as CODEX_API_KEY:
 * CODEX_API_KEY when set and not empty, else OPENAI_API_KEY. env is read, never stored or printed.
 */
function authPlan({ auth, env = process.env } = {}) {
  if (auth !== 'api-key') {
    return { auth, isolation: null, passEnv: [], realHome: false, keySource: null, problem: 'auth must be "api-key" (codex takes only an API key)' };
  }
  const keySource = env[KEY] ? KEY : OPENAI;
  const problem = env[keySource] ? null : `auth "api-key" needs ${KEY} or ${OPENAI} set and not empty`;
  return { auth, isolation: 'empty-home', passEnv: [KEY], realHome: false, keySource, problem };
}

/**
 * Why passEnv may not go with this plan, or null. Only the plan's own variable may be an OPENAI_ or CODEX_ one: another
 * would add a second key, change the endpoint or undo the empty CODEX_HOME. An ANTHROPIC_ or CLAUDE_ one would hand a
 * codex run another vendor's login. HOME is set by the plan.
 */
function passProblem(plan, passEnv) {
  const bad = passEnv.find((n) => (n === 'HOME' || /^(OPENAI|CODEX|ANTHROPIC|CLAUDE)_/.test(n)) && !plan.passEnv.includes(n));
  return bad ? `passEnv names ${bad}, which would change the key, the login, the endpoint or the home of a codex run; auth "api-key" passes on ${KEY} only` : null;
}

/**
 * The environment of a codex child: childEnv's list, passEnv, CODEX_API_KEY from keySource, and CODEX_HOME, made.
 * Exported for the tests, which check which variable's value the run gets; the engine reaches it only through run.
 */
export function codexEnv(plan, env, home, passEnv) {
  const out = childEnv(env, home, [...plan.passEnv, ...passEnv]);
  out[KEY] = env[plan.keySource];
  out.CODEX_HOME = join(home, '.codex');
  mkdirSync(out.CODEX_HOME, { recursive: true });
  return out;
}

/**
 * Null when `codex --version` starts with the HOME, CODEX_HOME and variables the runs will get, else the reason, with
 * the exit code and never the output. It proves less than claude's check: only that the key variable is set and the
 * binary starts, since `codex login status` ignores a key passed by variable.
 */
function checkAuth(plan, { env = process.env, passEnv = [] } = {}) {
  if (plan.problem) return plan.problem;
  const bad = passProblem(plan, passEnv);
  if (bad) return bad;
  return inScratch((dir, home) => {
    const { file, args } = codexCommand(['--version']);
    const r = spawnSync(file, args, { cwd: dir, env: codexEnv(plan, env, home, passEnv), encoding: 'utf8', timeout: 120_000 });
    if (r.status === 0) return null;
    return `codex --version did not start under an empty HOME and CODEX_HOME with ${KEY} (exit ${r.status ?? r.error?.code ?? r.signal})`;
  });
}

/** The first line of `codex --version`, or "unknown". No key is passed. */
function version({ env = process.env } = {}) {
  return inScratch((dir, home) => {
    const { file, args } = codexCommand(['--version']);
    const childEnvironment = { ...childEnv(env, home), CODEX_HOME: join(home, '.codex') };
    mkdirSync(childEnvironment.CODEX_HOME);
    const r = spawnSync(file, args, { cwd: dir, env: childEnvironment, encoding: 'utf8', timeout: 60_000 });
    return (r.status === 0 && firstLine(r.stdout)) || 'unknown';
  });
}

/** Where a skill goes in a project, relative, with /: codex finds project skills under .agents/skills. */
const skillPath = (name) => `.agents/skills/${name}`;

/** Copies the skill folder (it holds a SKILL.md) into the project, under skillPath(name). */
function installSkill(project, skillDir, name) {
  if (!SKILL_NAME.test(String(name))) throw new Error(`the skill name ${name} may hold only letters, digits, dot, underscore and -`);
  if (!existsSync(join(skillDir, 'SKILL.md'))) throw new Error(`${skillDir} has no SKILL.md`);
  cpSync(skillDir, join(project, skillPath(name)), { recursive: true });
}

/**
 * One headless run in `project`, with the signature and refusals of claude's run. maxBudgetMicros is checked and not
 * sent: codex has no budget flag, so only the timeout stops a run. allowTools is ignored: codex has no tool rules.
 * skill is not sent either: codex finds the installed skill itself. Resolves as claude's run does, except that
 * stderrTail is always empty: codex's error text can quote the end of the key.
 */
async function run({
  project, home, prompt, model, skill = null, allowTools = [], timeoutMin, maxBudgetMicros = 0, plan, env = process.env,
  passEnv = [], transcriptFile, signal = null,
}) {
  if (!model) throw new Error('refused: a run needs a model');
  if (plan.problem) throw new Error(`refused: ${plan.problem}`);
  const bad = passProblem(plan, passEnv);
  if (bad) throw new Error(`refused: ${bad}`);
  refuseLimits({ timeoutMin, maxBudgetMicros });
  const childEnvironment = codexEnv(plan, env, home, passEnv);
  const { file, args } = codexCommand([...FLAGS, '-m', model, '-C', project, '--', prompt]);
  const res = await runProcess({ file, args, cwd: project, env: childEnvironment, transcriptFile, timeoutMin, signal });
  return { ...res, stderrTail: '' };
}

/** The JSON objects of a transcript, in order; any other line (text, null, a number, a list) is skipped. */
function events(text) {
  const out = [];
  for (const l of String(text ?? '').split(/\r?\n/)) {
    if (!l.trim()) continue;
    try {
      const e = JSON.parse(l);
      if (isObject(e)) out.push(e);
    } catch { /* not JSON */ }
  }
  return out;
}

/** The items of the item.completed events. */
const completedItems = (ev) => ev.filter((e) => e.type === 'item.completed' && isObject(e.item)).map((e) => e.item);

/** Codex prints no duration. */
const durationMs = () => null;

/** The text of the last completed agent_message, else null. */
function finalText(text) {
  const last = completedItems(events(text)).filter((i) => i.type === 'agent_message').at(-1);
  return typeof last?.text === 'string' ? last.text : null;
}

/** What a tool call item acted on, as one string. */
function targetOf(i) {
  if (i.type === 'command_execution') return String(i.command ?? '');
  if (i.type === 'file_change') return Array.isArray(i.changes) ? i.changes.map((c) => String(c?.path ?? '')).join(', ') : '';
  if (i.type === 'mcp_tool_call') return `${i.server ?? ''}/${i.tool ?? ''}`;
  return String(i.query ?? '');
}

/** Why a tool call item failed (its status, or a command's non-zero exit code), or null. */
function failureOf(i) {
  if (i.status === 'failed') return 'status failed';
  if (i.type === 'command_execution' && typeof i.exit_code === 'number' && i.exit_code !== 0) return `exit ${i.exit_code}`;
  return null;
}

/**
 * The cost of a usage in whole micro-dollars: uncached input, cached input and output tokens, each at its price per
 * million tokens, rounded half up once, in BigInt. Cache writes and reasoning tokens are inside input_tokens and
 * output_tokens already. Null with no price, or a count that is not a whole number 0 or more, or cached above input.
 */
function costOf(usage, price) {
  if (!price || !isObject(usage)) return null;
  if (!TOKEN_KEYS.every((k) => Number.isSafeInteger(usage[k]) && usage[k] >= 0)) return null;
  if (!['input', 'cachedInput', 'output'].every((k) => Number.isSafeInteger(price[k]) && price[k] >= 0)) return null;
  const [input, cached, output] = TOKEN_KEYS.map((k) => BigInt(usage[k]));
  if (cached > input) return null;
  const millionths = (input - cached) * BigInt(price.input) + cached * BigInt(price.cachedInput) + output * BigInt(price.output);
  return Number((millionths + 500_000n) / 1_000_000n);
}

/**
 * The facts of one transcript. finished: a turn.completed with no turn.failed after it; error events and items are not
 * fatal. skillStarted: a completed command (status completed or failed: the exit code of a chained command is its last
 * one's) whose command names .agents/skills/<skill>/SKILL.md, relative or absolute, in any quoting. costMicros: the last
 * turn.completed usage at `price`. Codex reports no model and has no permission denials.
 */
function read(text, { skill = null, price = null } = {}) {
  const ev = events(text);
  const turns = ev.filter((e) => e.type === 'turn.completed');
  const lastTurn = ev.filter((e) => e.type === 'turn.completed' || e.type === 'turn.failed').at(-1);
  const finished = lastTurn?.type === 'turn.completed';
  const items = completedItems(ev);
  const steps = items.filter((i) => TOOL_ITEMS.includes(i.type)).map((i) => ({ tool: i.type, target: targetOf(i), failed: failureOf(i), bySubagent: false }));
  // Before the path: the start or a character no path name holds; after it: the end, a quote, a space or a shell mark.
  const path = skill ? new RegExp(`(?:^|[^A-Za-z0-9._-])\\.agents/skills/${escapeRe(skill)}/SKILL\\.md(?=$|["'\\s;&|)])`) : null;
  const skillStarted = !!path && items.some((i) => i.type === 'command_execution' && ['completed', 'failed'].includes(i.status)
    && typeof i.command === 'string' && path.test(i.command));
  return {
    finished, modelReported: null, costMicros: turns.length ? costOf(turns.at(-1).usage, price) : null, turns: turns.length,
    toolCalls: steps.length, failedToolCalls: steps.filter((s) => s.failed !== null).length, denials: 0, skillStarted,
    resultSubtype: finished ? 'completed' : lastTurn ? 'failed' : null, steps,
  };
}

export const codex = {
  id: 'codex', auths: ['api-key'], projectDirs: ['.agents', '.codex'], needsCheck: true, stopsOnCost: false,
  authPlan, checkAuth, version, skillPath, installSkill, run, read, durationMs, finalText,
};
