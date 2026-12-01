// The codex adapter's read of a `codex exec --json` transcript (apps/skills-bench/engine/adapters/codex.mjs): the two
// real transcripts in tests/fixtures/skills-bench/engine/codex/, when a run finished, the tool calls, when the skill
// counts as read, the cost from tokens and finalText. Split from tests/skills-bench-engine-adapter-codex.test.mjs for
// its size. Nothing here starts a process: the fakes are set anyway, before anything runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers.mjs';
import { codex } from '../apps/skills-bench/engine/adapters/codex.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'skills-bench', 'engine');
process.env.SKILL_BENCH_CODEX = join(FIX, 'fake-codex.mjs');
process.env.SKILL_EVAL_CLAUDE = join(FIX, 'fake-claude.mjs');
process.env.TMPDIR = tempDir('q-');

/** 1.25, 0.125 and 10 US dollars per million tokens, as settings give them: micro-dollars per million tokens. */
const PRICE = { input: 1_250_000, cachedInput: 125_000, output: 10_000_000 };
const transcript = (name) => readFileSync(join(FIX, 'codex', name), 'utf8');
const line = (e) => JSON.stringify(e);
const START = [line({ type: 'thread.started', thread_id: 't' }), line({ type: 'turn.started' })];
const usage = (input, cached, output, extra = {}) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0, ...extra });
const completed = (u = usage(100, 0, 10)) => line(u === null ? { type: 'turn.completed' } : { type: 'turn.completed', usage: u });
const item = (it, type = 'item.completed') => line({ type, item: { id: 'i', ...it } });
const cmd = (command, status = 'completed', exitCode = 0) => item({ type: 'command_execution', command, aggregated_output: '', exit_code: exitCode, status });
const read = (lines, opts = {}) => codex.read([...START, ...lines].join('\n'), { skill: 'tidy-notes', price: PRICE, ...opts });

test('read on a real transcript where the default model read the skill: finished, started, 2 tool calls, cost 21205', () => {
  const r = codex.read(transcript('default-model.jsonl'), { skill: 'tidy-notes', price: PRICE });
  assert.deepEqual({ ...r, steps: r.steps.map((s) => [s.tool, s.failed, s.bySubagent]) }, {
    finished: true, modelReported: null, costMicros: 21_205, turns: 1, toolCalls: 2, failedToolCalls: 0, denials: 0,
    skillStarted: true, resultSubtype: 'completed', steps: [['command_execution', null, false], ['command_execution', null, false]],
  });
  assert.match(r.steps[0].target, /cat \.agents\/skills\/tidy-notes\/SKILL\.md/);
});

test('read on a real transcript where gpt-5-mini never opened the skill: finished, not started, cost 30018', () => {
  const r = codex.read(transcript('mini-model.jsonl'), { skill: 'tidy-notes', price: PRICE });
  assert.deepEqual([r.finished, r.skillStarted, r.costMicros, r.toolCalls, r.turns], [true, false, 30_018, 2, 1]);
});

test('read with no price gives no cost; with no skill, no start', () => {
  const text = transcript('default-model.jsonl');
  assert.equal(codex.read(text, { skill: 'tidy-notes', price: null }).costMicros, null);
  assert.equal(codex.read(text, { skill: null, price: PRICE }).skillStarted, false);
  assert.equal(codex.read(text, {}).costMicros, null);
});

test('a read of SKILL.md counts by a relative, absolute, quoted or ./ path, chained, and with a failed status', () => {
  for (const c of [
    'cat .agents/skills/tidy-notes/SKILL.md',
    '/bin/bash -lc "cat /work/notes/.agents/skills/tidy-notes/SKILL.md"',
    "/bin/bash -lc 'cat '.agents/skills/tidy-notes/SKILL.md''",
    'cat ./.agents/skills/tidy-notes/SKILL.md; ls',
    'cat .agents/skills/tidy-notes/SKILL.md&& ls',
    'cat .agents/skills/tidy-notes/SKILL.md|head',
    'echo $(cat .agents/skills/tidy-notes/SKILL.md)',
    'sed -n 1,80p .agents/skills/tidy-notes/SKILL.md\nls',
  ]) assert.equal(read([cmd(c), completed()]).skillStarted, true, c);
  assert.equal(read([cmd('/bin/bash -lc "cat .agents/skills/tidy-notes/SKILL.md; ls missing"', 'failed', 2), completed()]).skillStarted, true);
});

test('a path that is not this skill\'s SKILL.md, a start with no end, or a run still going does not count', () => {
  for (const c of [
    'cat .agents/skills/tidy-notes-plus/SKILL.md', 'cat x.agents/skills/tidy-notes/SKILL.md', 'cat a.agents/skills/tidy-notes/SKILL.md',
    'cat _.agents/skills/tidy-notes/SKILL.md', 'cat ..agents/skills/tidy-notes/SKILL.md', 'cat .codex/skills/tidy-notes/SKILL.md', 'cat .agents/skills/tidy-notes/SKILL.md.orig',
    'cat .agents/skills/tidy-notes/SKILL.mdx', 'cat .agents/skills/tidy-notes/README.md',
  ]) assert.equal(read([cmd(c), completed()]).skillStarted, false, c);
  const c = 'cat .agents/skills/tidy-notes/SKILL.md';
  assert.equal(read([item({ type: 'command_execution', command: c, status: 'in_progress' }, 'item.started'), completed()]).skillStarted, false);
  assert.equal(read([cmd(c, 'in_progress', null), completed()]).skillStarted, false);
  assert.equal(read([item({ type: 'agent_message', text: c }), completed()]).skillStarted, false);
  // The skill name is matched as it is, never as a pattern.
  assert.equal(read([cmd('cat .agents/skills/axb/SKILL.md'), completed()], { skill: 'a.b' }).skillStarted, false);
  assert.equal(read([cmd('cat .agents/skills/a.b/SKILL.md'), completed()], { skill: 'a.b' }).skillStarted, true);
});

test('tool calls are command, file change, MCP and web search items; a failed status or a non-zero exit fails one', () => {
  const r = read([
    cmd('ls'), cmd('false', 'completed', 2), cmd('make', 'failed', null),
    item({ type: 'file_change', changes: [{ path: '/w/a', kind: 'add' }], status: 'failed' }),
    item({ type: 'file_change', changes: [{ path: '/w/b', kind: 'update' }], status: 'completed' }),
    item({ type: 'mcp_tool_call', server: 's', tool: 't', arguments: {}, status: 'completed' }),
    item({ type: 'web_search', query: 'q' }),
    item({ type: 'reasoning', text: 'r' }), item({ type: 'todo_list', items: [] }), item({ type: 'agent_message', text: 'm' }),
    item({ type: 'error', message: 'e' }), cmd('ls', 'completed', 0).replace('item.completed', 'item.started'),
    completed(),
  ]);
  assert.equal(r.toolCalls, 7);
  assert.equal(r.failedToolCalls, 3);
  assert.deepEqual(r.steps.map((s) => s.tool), ['command_execution', 'command_execution', 'command_execution', 'file_change', 'file_change', 'mcp_tool_call', 'web_search']);
  assert.deepEqual(r.steps.map((s) => s.failed !== null), [false, true, true, true, false, false, false]);
  assert.ok(r.steps.every((s) => s.bySubagent === false && typeof s.target === 'string'));
  assert.equal(r.denials, 0);
});

test('finished needs a turn.completed with no turn.failed after it; error events and items leave it alone', () => {
  const failedAfter = read([completed(), line({ type: 'turn.failed', error: { message: 'x' } })]);
  assert.deepEqual([failedAfter.finished, failedAfter.resultSubtype], [false, 'failed']);
  const errors = read([line({ type: 'error', message: 'Reconnecting... 1/5' }), item({ type: 'error', message: 'warn' }), completed(), line({ type: 'error', message: 'late' })]);
  assert.deepEqual([errors.finished, errors.resultSubtype], [true, 'completed']);
  const again = read([line({ type: 'turn.failed', error: {} }), line({ type: 'turn.started' }), completed()]);
  assert.deepEqual([again.finished, again.resultSubtype], [true, 'completed']);
  const none = read([cmd('ls')]);
  assert.deepEqual([none.finished, none.resultSubtype, none.turns, none.costMicros], [false, null, 0, null]);
  assert.equal(codex.read('', { skill: 'tidy-notes', price: PRICE }).finished, false);
});

test('lines that are not JSON objects are skipped: null, an array, a number, text', () => {
  const r = read(['null', '[1]', '7', 'not json', '"s"', cmd('cat .agents/skills/tidy-notes/SKILL.md'), completed()]);
  assert.deepEqual([r.finished, r.skillStarted, r.toolCalls], [true, true, 1]);
});

test('turns counts every turn.completed; the cost comes from the last one\'s usage', () => {
  const r = read([completed(usage(1_000_000, 0, 0)), line({ type: 'turn.started' }), completed(usage(100, 0, 10))]);
  assert.equal(r.turns, 2);
  // 100 x 1.25 + 10 x 10 = 225 micro-dollars, not the first turn's 1,250,000.
  assert.equal(r.costMicros, 225);
  assert.equal(read([completed(usage(100, 0, 10)), completed(null)]).costMicros, null);
});

test('the cost counts cached input at its own price and never adds cache writes or reasoning again', () => {
  // (1000 - 400) x 1.25 + 400 x 0.125 + 50 x 10 = 750 + 50 + 500.
  assert.equal(read([completed(usage(1000, 400, 50, { cache_write_input_tokens: 300, reasoning_output_tokens: 40 }))]).costMicros, 1300);
});

test('the cost is rounded half up once, in whole micro-dollars', () => {
  const quarter = { input: 250_000, cachedInput: 1, output: 1 };
  assert.equal(read([completed(usage(2, 0, 0))], { price: quarter }).costMicros, 1, '0.5 goes up');
  assert.equal(read([completed(usage(1, 0, 0))], { price: quarter }).costMicros, 0, '0.25 goes down');
  assert.equal(read([completed(usage(6, 0, 0))], { price: quarter }).costMicros, 2, '1.5 goes up');
  // Exact past 2^53: 9e15 cached tokens at 1,000 plus 1 token at 500,000 is 9e18 + 500,000 millionths, so 9e12 + 0.5.
  assert.equal(read([completed(usage(9e15 + 1, 9e15, 0))], { price: { input: 500_000, cachedInput: 1000, output: 1 } }).costMicros, 9_000_000_000_001);
});

test('a usage with cached above input, a count that is not a whole number 0 or more, or no usage gives no cost', () => {
  for (const u of [usage(10, 11, 0), usage(1.5, 0, 0), usage(10, 0, -1), usage('10', 0, 0), usage(10, null, 0), { output_tokens: 3 }, null]) {
    assert.equal(read([completed(u)]).costMicros, null, JSON.stringify(u));
  }
  assert.equal(read([completed(usage(10, 10, 0))]).costMicros, 1, 'all cached: 10 x 0.125 = 1.25');
});

test('finalText is the text of the last completed agent_message, else null', () => {
  assert.match(codex.finalText(transcript('default-model.jsonl')), /^Merged `a\.md` and `b\.md`/);
  assert.equal(codex.finalText([...START, item({ type: 'agent_message', text: 'one' }), item({ type: 'agent_message', text: 'two' }, 'item.started'), completed()].join('\n')), 'one');
  assert.equal(codex.finalText([...START, item({ type: 'agent_message', text: 3 }), completed()].join('\n')), null);
  assert.equal(codex.finalText(''), null);
});
