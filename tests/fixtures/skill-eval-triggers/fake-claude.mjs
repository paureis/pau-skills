#!/usr/bin/env node
// A stand-in for the `claude` command, for the tests/skill-eval-triggers-*.test.mjs files, so no test calls a model.
//
// Every call writes <FAKE_TRIGGERS_LOG>/<time>-<pid>.json at start: { kind, argv, prompt, cwd, home, names, skills,
// files, links, homeList, rootList, at }, where names lists every environment variable that reached it, skills lists
// the project's .claude/skills, files every path below it, links the symbolic links among them, homeList lists HOME
// and rootList lists the folder two levels above the working folder (the run root). A run rewrites its record when it
// ends, adding end (the time), cwdAtEnd (whether its working folder still exists) and waited (true when it went
// through the FAKE_TRIGGERS_BREAK_AFTER handshake below, even if what it waits for already held at the first check).
// `auth status` prints { loggedIn } and exits 1 when HOME starts with FAKE_TRIGGERS_LOGGED_OUT.
//
// A run prints stream-json lines. The words of the prompt decide what the main agent does:
//   coin     starts tidy-notes on the first call with this prompt, nothing on the second, and so on
//   check    starts the built-in verify
//   look     reads a file first and starts nothing
//   helper   a subagent starts pack-boxes before anything else (the main agent then goes on as below)
//   plugin   the skill is started with a plugin prefix, as moving-kit:<name>
//   browse   turn 1 prints a text block and a Bash call (ls) as two lines of one message, then a user line with the
//            tool result. With --max-turns 2 or more, turn 2 starts the skill the prompt names (as below) or answers
//            with no tool; with --max-turns 1 the run ends after turn 1 with error_max_turns
//   any other prompt starts the installed skill whose first word (tidy in tidy-notes) is a word of the prompt, or
//   answers with no tool when none is.
// Every assistant line carries a message.id, as real claude prints: msg_<turn> for the main agent (the lines of one
// turn share it) and msg_sub_1 for the subagent. num_turns on the result line is the number of turns used.
// The cost is FAKE_TRIGGERS_COST (default 0.05; "stop" spends the whole --max-budget-usd), or 0.01 when the prompt
// says cheaply. slowly waits 1500 ms before printing, pause 500 ms. sabotage removes the folder FAKE_TRIGGERS_BREAK
// names (a skill's source folder), so the next run's copy of it fails. With FAKE_TRIGGERS_BREAK_AFTER=<prompt>, the
// sabotage call first waits for a call record with that prompt (that run's copy is done once it has started), and the
// call with that prompt waits for the folder to be gone before it prints: the round's copies and the removal take turns
// without timing. Each wait polls every 20 ms and gives up after 30 s with a line on stderr and exit code 3.
// FAKE_TRIGGERS_FAIL=1 exits 1 with no output; FAKE_TRIGGERS_EXIT1=<code> prints the whole transcript and then exits
// with that code (real claude -p --max-turns 1 exits 1 after a run that ends error_max_turns);
// FAKE_TRIGGERS_DROP=<name> leaves that skill out of the init line's skills list. A run also writes answered.txt in its
// working folder, appends a line to each installed SKILL.md and to $HOME/.seen, none of which may reach the repository.
import { writeFileSync, readFileSync, appendFileSync, readdirSync, mkdirSync, existsSync, rmSync, lstatSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';

const argv = process.argv.slice(2);
const env = process.env;
const cwd = process.cwd();
const kind = argv[0] === 'auth' ? 'auth' : 'call';
const list = (dir) => { try { return readdirSync(dir).sort(); } catch { return null; } };
const prompt = kind === 'call' ? argv[argv.indexOf('-p') + 1] : null;
const skillsDir = join(cwd, '.claude', 'skills');
const installed = list(skillsDir) || [];
const walk = (dir, out = []) => {
  for (const e of list(dir) || []) {
    const p = join(dir, e);
    out.push(p);
    if (lstatSync(p).isDirectory()) walk(p, out);
  }
  return out;
};
const below = walk(skillsDir);

let earlier = 0;
let logFile = null;
let record = null;
const calls = (p) => (env.FAKE_TRIGGERS_LOG ? readdirSync(env.FAKE_TRIGGERS_LOG) : []).filter((f) => {
  try {
    const c = JSON.parse(readFileSync(join(env.FAKE_TRIGGERS_LOG, f), 'utf8'));
    return c.kind === 'call' && c.prompt === p;
  } catch { return false; /* a log being written by a parallel call */ }
}).length;
if (env.FAKE_TRIGGERS_LOG) {
  mkdirSync(env.FAKE_TRIGGERS_LOG, { recursive: true });
  earlier = calls(prompt);
  record = {
    kind, argv, prompt, cwd, home: env.HOME, names: Object.keys(env).sort(), skills: list(skillsDir),
    files: below.map((p) => relative(skillsDir, p)), links: below.filter((p) => lstatSync(p).isSymbolicLink()).map((p) => relative(skillsDir, p)),
    homeList: list(env.HOME), rootList: list(dirname(dirname(cwd))), at: Date.now(),
  };
  logFile = join(env.FAKE_TRIGGERS_LOG, `${Date.now()}-${process.pid}.json`);
  writeFileSync(logFile, JSON.stringify(record));
}

if (kind === 'auth') {
  const out = env.FAKE_TRIGGERS_LOGGED_OUT && String(env.HOME).startsWith(env.FAKE_TRIGGERS_LOGGED_OUT);
  process.stdout.write(JSON.stringify({ loggedIn: !out }));
  process.exit(out ? 1 : 0);
}
if (env.FAKE_TRIGGERS_FAIL === '1') {
  process.stderr.write('fake failure\n');
  process.exit(1);
}

const words = new Set(String(prompt).toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean));
const has = (w) => words.has(w);
const use = (name, input, parent, id) => ({
  type: 'assistant', parent_tool_use_id: parent,
  message: { id, role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${name}`, name, input }] },
});
const say = (text, id) => ({ type: 'assistant', parent_tool_use_id: null, message: { id, role: 'assistant', content: [{ type: 'text', text }] } });
const maxTurns = kind === 'call' ? Number(argv[argv.indexOf('--max-turns') + 1]) : 0;
let waited;
const waitFor = async (ready, what) => {
  for (const until = Date.now() + 30_000; !ready(); await new Promise((r) => setTimeout(r, 20))) {
    if (Date.now() > until) {
      process.stderr.write(`fake-claude: gave up after 30 s waiting for ${what}\n`);
      process.exit(3);
    }
  }
  waited = true;
};
const after = env.FAKE_TRIGGERS_BREAK_AFTER;
if (has('sabotage') && env.FAKE_TRIGGERS_BREAK) {
  if (after) await waitFor(() => calls(after) > 0, `a call record with prompt "${after}"`);
  rmSync(env.FAKE_TRIGGERS_BREAK, { recursive: true, force: true });
}
if (after && prompt === after && env.FAKE_TRIGGERS_BREAK) await waitFor(() => !existsSync(env.FAKE_TRIGGERS_BREAK), `${env.FAKE_TRIGGERS_BREAK} to be removed`);

const lines = [];
if (has('helper')) lines.push(use('Skill', { skill: 'pack-boxes' }, 'toolu_agent', 'msg_sub_1'));
let skill = null;
let read = false;
if (has('coin')) skill = earlier % 2 === 0 ? 'tidy-notes' : null;
else if (has('check')) skill = 'verify';
else if (has('look')) read = true;
else skill = installed.find((s) => has(s.split('-')[0])) ?? null;
if (skill && has('plugin')) skill = `moving-kit:${skill}`;
let turns = 1;
let tool = !!(skill || read);
if (has('browse')) {
  lines.push(say('Let me see what is here first.', 'msg_1'), use('Bash', { command: 'ls' }, null, 'msg_1'), {
    type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_Bash', content: 'notes.txt' }] },
  });
  tool = true;
  if (maxTurns >= 2) {
    turns = 2;
    tool = !!skill;
    lines.push(skill ? use('Skill', { skill }, null, 'msg_2') : say('Here you go.', 'msg_2'));
  }
} else if (skill) lines.push(use('Skill', { skill }, null, 'msg_1'));
else if (read) lines.push(use('Read', { file_path: join(cwd, 'notes.txt') }, null, 'msg_1'));
else lines.push(say('Here you go.', 'msg_1'));

const offered = [...installed, 'verify', 'debug'].filter((s) => s !== env.FAKE_TRIGGERS_DROP);
const budget = Number(argv[argv.indexOf('--max-budget-usd') + 1]);
const cost = has('cheaply') ? 0.01 : env.FAKE_TRIGGERS_COST === 'stop' ? budget : Number(env.FAKE_TRIGGERS_COST || '0.05');
const out = [
  { type: 'system', subtype: 'init', cwd, model: 'fake-model', skills: offered, slash_commands: offered, plugins: [], mcp_servers: [] },
  ...lines,
  { type: 'result', subtype: tool ? 'error_max_turns' : 'success', is_error: tool, num_turns: turns, total_cost_usd: cost, result: tool ? '' : 'Here you go.' },
];

writeFileSync(join(cwd, 'answered.txt'), 'answered\n');
for (const s of installed) appendFileSync(join(skillsDir, s, 'SKILL.md'), '\nINSTALLED COPY\n');
appendFileSync(join(env.HOME, '.seen'), 'seen\n');

setTimeout(() => {
  if (logFile) writeFileSync(logFile, JSON.stringify({ ...record, end: Date.now(), cwdAtEnd: existsSync(cwd), waited }));
  process.stdout.write(out.map((o) => JSON.stringify(o)).join('\n') + '\n');
  if (env.FAKE_TRIGGERS_EXIT1) process.exitCode = Number(env.FAKE_TRIGGERS_EXIT1);
}, has('slowly') ? 1500 : has('pause') ? 500 : 0);
