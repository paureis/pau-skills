#!/usr/bin/env node
// A stand-in for the `claude` command, for tests/skill-eval-run.test.mjs. It records how it was called and prints output
// in the shape the real command prints, so the tests never call a model.
//
// Every call writes <FAKE_CLAUDE_LOG>/<pid>.json: { kind, argv, cwd, home, stdin, names } where names lists every
// environment variable that reached it. `auth status` prints { loggedIn } and exits 1 when logged out, which is when
// HOME is under FAKE_CLAUDE_LOGGED_OUT. A call with `--tools ""` acts as the reviewer: it prints one JSON result whose
// text gives every "# Output <letter>" heading it read on standard input a 3/5 on every rubric criterion. Any other call
// acts as a worker: it changes notes.txt, adds done.txt (and build/out.txt when the project has a .gitignore), touches
// the installed skill (which must never reach the blind copy), appends a line to $HOME/.seen and prints stream-json
// lines. FAKE_CLAUDE_FAIL=1 makes it exit 1 with nothing on standard output; FAKE_CLAUDE_DENY=1 reports one refused
// tool call. FAKE_CLAUDE_SKILL=<other> adds Skill calls after the first Read: a run with a skill installed starts it as
// <name> and as kit:<name>, has one more refused (a failed call and a permission denial) and one started by a
// subagent; a run with none starts <other>. Without the variable there are no Skill calls.
// FAKE_CLAUDE_TALK=1 makes a run name skills outside its Skill calls. A run with a skill writes its name into done.txt
// (and build/<name>.txt when the project has a .gitignore), starts an Agent step that names it, reads and greps the
// installed skill, runs `cat` on it (failed, and a permission denial), has a refused `rm` that names it and <other>,
// commits with a subject that names it, and ends with a message that names it in several forms and names <other>. A
// run with none has a refused `rm` that names <other> and ends with a message that names <other> and also uses it as a
// plain word. Without FAKE_CLAUDE_SKILL, <other> is left out. FAKE_CLAUDE_HALT=1 makes a run with a skill print the
// init line, its Skill calls and a Read of the installed skill only, with no result line, as a run that stopped right
// after starting the skill.
import { writeFileSync, readFileSync, appendFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const cwd = process.cwd();
const stdin = (() => { try { return readFileSync(0, 'utf8'); } catch { return ''; } })();
const names = Object.keys(process.env).sort();
const kind = argv[0] === 'auth' ? 'auth' : 'call';
if (process.env.FAKE_CLAUDE_LOG) {
  mkdirSync(process.env.FAKE_CLAUDE_LOG, { recursive: true });
  writeFileSync(join(process.env.FAKE_CLAUDE_LOG, `${process.pid}.json`), JSON.stringify({ kind, argv, cwd, home: process.env.HOME, stdin, names }));
}
if (kind === 'auth') {
  const out = process.env.FAKE_CLAUDE_LOGGED_OUT && String(process.env.HOME).startsWith(process.env.FAKE_CLAUDE_LOGGED_OUT);
  process.stdout.write(JSON.stringify({ loggedIn: !out }));
  process.exit(out ? 1 : 0);
}
if (process.env.FAKE_CLAUDE_FAIL === '1') {
  process.stderr.write('fake failure\n');
  process.exit(1);
}

const toolsAt = argv.indexOf('--tools');
if (toolsAt >= 0 && argv[toolsAt + 1] === '') {
  const labels = [...stdin.matchAll(/^# Output ([A-Z])\s*$/gm)].map((m) => m[1]);
  const rubric = (stdin.split(/^# Rubric\s*$/m)[1] || '').split(/^# Output /m)[0];
  const criteria = [...rubric.matchAll(/^\s*(\d+)[.)]\s+(.+)$/gm)];
  const lines = [];
  for (const [, n, text] of criteria) {
    lines.push(`Criterion ${n}: ${text}`);
    for (const l of labels) lines.push(`  ${l}: 3/5  read the actions`);
  }
  lines.push(`Totals: ${labels.map((l) => `${l} 9`).join(', ')}`);
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: lines.join('\n'), total_cost_usd: 0.02 }));
  process.exit(0);
}

const skillsDir = join(cwd, '.claude', 'skills');
const skills = existsSync(skillsDir) ? readdirSync(skillsDir) : [];
const talk = process.env.FAKE_CLAUDE_TALK === '1' ? skills[0] ?? '' : null;
const call = (id, name, input, parent = null) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] }, parent_tool_use_id: parent });
const reply = (id, content, isError = false, parent = null) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] }, parent_tool_use_id: parent });
const init = { type: 'system', subtype: 'init', cwd, model: 'fake-model', skills: [...skills, 'verify'], slash_commands: [...skills, 'verify'], plugins: [], mcp_servers: [] };
const print = (lines) => process.stdout.write(lines.map((o) => JSON.stringify(o)).join('\n') + '\n');
if (process.env.FAKE_CLAUDE_HALT === '1' && skills.length) {
  print([init, ...skills.flatMap((s) => [call(`h-${s}`, 'Skill', { skill: s }), reply(`h-${s}`, `Launching skill: ${s}`),
    call(`r-${s}`, 'Read', { file_path: join(skillsDir, s, 'SKILL.md') }), reply(`r-${s}`, 'rules')])]);
  process.exit(0);
}

if (existsSync(join(cwd, 'notes.txt'))) appendFileSync(join(cwd, 'notes.txt'), 'tidied\n');
writeFileSync(join(cwd, 'done.txt'), `finished${talk ? ` with ${talk}` : ''}\n\`\`\`\ninside a fence\n\`\`\`\n`);
if (existsSync(join(cwd, '.gitignore'))) {
  mkdirSync(join(cwd, 'build'), { recursive: true });
  writeFileSync(join(cwd, 'build', 'out.txt'), 'built\n');
  if (talk) writeFileSync(join(cwd, 'build', `${talk}.txt`), 'built\n');
}
appendFileSync(join(process.env.HOME, '.seen'), 'seen\n');
for (const s of skills) appendFileSync(join(skillsDir, s, 'SKILL.md'), '\nINSTALLED VARIANT TEXT\n');
const other = process.env.FAKE_CLAUDE_SKILL;
const skillCalls = [];
const skillDenials = [];
if (other && skills.length) {
  for (const s of skills) {
    skillCalls.push(call(`s-${s}`, 'Skill', { skill: s }), reply(`s-${s}`, `Launching skill: ${s}`));
    skillCalls.push(call(`p-${s}`, 'Skill', { skill: `kit:${s}`, args: 'notes.txt' }), reply(`p-${s}`, `Launching skill: kit:${s}`));
    skillCalls.push(call(`d-${s}`, 'Skill', { skill: s, args: 'again' }), reply(`d-${s}`, `Permission to use Skill ${s} was denied`, true));
    skillDenials.push({ tool_name: 'Skill', tool_input: { skill: s, args: 'again' } });
    skillCalls.push(call(`a-${s}`, 'Agent', { subagent_type: 'general-purpose', description: 'look at the list' }));
    skillCalls.push(call(`b-${s}`, 'Skill', { skill: s }, `a-${s}`), reply(`b-${s}`, `Launching skill: ${s}`, false, `a-${s}`));
    skillCalls.push(reply(`a-${s}`, 'done'));
  }
} else if (other) {
  skillCalls.push(call('s-other', 'Skill', { skill: other }), reply('s-other', `Launching skill: ${other}`));
}
let final = `Tidied ${join(cwd, 'notes.txt')}.`;
if (talk) {
  const cat = `cat .claude/skills/${talk}/SKILL.md`;
  skillCalls.push(call('t1', 'Agent', { subagent_type: 'general-purpose', description: `follow the ${talk} rules` }), reply('t1', 'done'));
  skillCalls.push(call('t2', 'Read', { file_path: join(skillsDir, talk, 'SKILL.md') }), reply('t2', 'rules'));
  skillCalls.push(call('t3', 'Grep', { pattern: 'sort', path: join(skillsDir, talk) }), reply('t3', 'SKILL.md'));
  skillCalls.push(call('t4', 'Bash', { command: cat }), reply('t4', `Permission to use Bash with command ${cat} has been denied.`, true));
  skillDenials.push({ tool_name: 'Bash', tool_input: { command: cat } });
  skillDenials.push({ tool_name: 'Bash', tool_input: { command: `rm ${talk}.bak${other ? ` ${other}.bak` : ''}` } });
  spawnSync('git', ['add', '-A'], { cwd });
  spawnSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `Tidy notes with ${talk}`], { cwd });
  const mixed = talk.replace(/(^|-)([a-z])/g, (m, a, b) => a + b.toUpperCase());
  final = `Tidied ${join(cwd, 'notes.txt')} with the ${talk} skill: /${talk}, kit:${talk}. ${mixed} sorted it${other ? `; the ${other} skill was not needed` : ''}.`;
} else if (talk === '' && other) {
  skillDenials.push({ tool_name: 'Bash', tool_input: { command: `rm ${other}.bak` } });
  final = `Tidied ${join(cwd, 'notes.txt')}. Started the ${other} skill (/${other}); please ${other} the order.`;
}
const out = [
  init,
  { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'x1', name: 'Read', input: { file_path: join(cwd, 'notes.txt') } }] }, parent_tool_use_id: null },
  { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x1', content: 'milk', is_error: false }] }, parent_tool_use_id: null },
  ...skillCalls,
  { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'x2', name: 'Bash', input: { command: `ls ${process.env.HOME}` } }] }, parent_tool_use_id: null },
  { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x2', content: '', is_error: false }] }, parent_tool_use_id: null },
  { type: 'result', subtype: 'success', is_error: false, num_turns: 3, total_cost_usd: 0.05, result: final,
    permission_denials: [...skillDenials, ...(process.env.FAKE_CLAUDE_DENY === '1' ? [{ tool_name: 'Bash', tool_input: { command: 'rm -rf build' } }] : [])] },
];
print(out);
