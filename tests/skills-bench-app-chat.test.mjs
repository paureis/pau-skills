// The Skills Bench app's side chat (apps/skills-bench/app/server/chat.mjs): the child is the chat fake (its log shows
// the call), started with --tools and an empty string, --max-budget-usd and the model; the prompt comes over stdin and
// holds the task; the scratch folder under the sandbox TMPDIR is removed; a second chat at once gets 409; a chat
// that times out, or is cut short by the app's shutdown, has its whole process group killed and its scratch removed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appSandbox, start, send, json, copyExperiment, startCommand, exited, request, CHAT_FAKE, SETTINGS, PASS,
} from './fixtures/skills-bench/app/helpers.mjs';
import { until, alive } from './fixtures/skills-bench/engine/experiment/helpers.mjs';
import { Chat, chatArgv, chatCommand, chatPrompt, CONTEXT_MAX } from '../apps/skills-bench/app/server/chat.mjs';

const T = { timeout: 60000 };
const ASK = { experiment: '2026-11-29', skill: 'bug-fix', task: 'off-by-one', question: 'Why did the with arm score higher?', model: 'fake-chat-model', auth: 'api-key' };

/** The chat fake's log records, each with its pid (from the file name). */
const chats = (s) => (existsSync(s.log) ? readdirSync(s.log).filter((n) => n.endsWith('-chat.json'))
  .map((n) => ({ pid: Number(n.split('-')[0]), ...JSON.parse(readFileSync(join(s.log, n), 'utf8')) })) : []);
const scratches = (s) => readdirSync(s.tmp).filter((n) => n.startsWith('bench-chat-'));
const PROMPT = { model: 'fake-chat-model', auth: 'api-key', prompt: 'q?' };

async function setup(extraEnv = {}) {
  const s = appSandbox({ SKILL_EVAL_CLAUDE: CHAT_FAKE, ...extraEnv });
  copyExperiment(s, '2026-11-29');
  const run = join(s.runs, '2026-11-29', 'bug-fix', 'off-by-one', 'with', '1');
  writeFileSync(join(run, 'transcript.jsonl'), `${JSON.stringify({ type: 'result', result: 'I fixed pageCount.' })}\n`);
  writeFileSync(join(run, 'changes.diff'), '--- a/src/pages.js\n+++ b/src/pages.js\n-Math.floor\n+Math.ceil\n');
  return { s, app: await start(s) };
}

test('the chat child is the fake, with no tools, a hard stop and the model; the prompt goes over stdin; the scratch folder goes', T, async () => {
  const { s, app } = await setup();
  try {
    const r = await send(app, '/api/chat', ASK);
    assert.equal(r.status, 200, r.body);
    assert.deepEqual(json(r), { reply: 'Fake reply.', costMicros: 12346, modelReported: 'fake-chat-model-1', finished: true });
    const [log] = chats(s);
    assert.ok(log, 'the fake logged the call');
    assert.equal(log.kind, 'chat');
    assert.equal(log.argv[log.argv.indexOf('--tools') + 1], '');
    assert.equal(log.argv[log.argv.indexOf('--max-budget-usd') + 1], '0.2');
    assert.equal(log.argv[log.argv.indexOf('--model') + 1], 'fake-chat-model');
    assert.deepEqual(log.argv, chatArgv('fake-chat-model'));
    assert.ok(!log.argv.some((a) => a.includes('Why did')), 'the question is not an argument');
    assert.match(log.stdin, /Why did the with arm score higher\?/);
    assert.match(log.stdin, /off-by-one/);
    assert.match(log.stdin, /I fixed pageCount\./);
    assert.match(log.stdin, /\+Math\.ceil/);
    assert.ok(!log.stdin.includes('"tdd"') && !/skill tdd/.test(log.stdin), 'only this skill');
    assert.ok(log.cwd.startsWith(s.tmp), `${log.cwd} is in the sandbox TMPDIR`);
    assert.equal(existsSync(log.cwd), false, 'the scratch folder is removed');
    assert.ok(log.home.startsWith(log.cwd), 'an empty HOME in the scratch folder');
    assert.ok(log.names.includes('ANTHROPIC_API_KEY'));
    assert.ok(!log.names.includes('SKILL_EVAL_CLAUDE'), 'only the allowed names reach it');
  } finally {
    await app.close();
  }
});

test('a second chat while one is answered gets 409; bad fields get 400', T, async () => {
  const { s, app } = await setup({ FAKE_ENGINE_MODE: 'wait' });
  try {
    const first = send(app, '/api/chat', ASK);
    await until(() => chats(s).length === 1, 20000, 'the first chat');
    const second = await send(app, '/api/chat', ASK);
    assert.equal(second.status, 409);
    writeFileSync(join(s.log, 'go'), '');
    assert.equal((await first).status, 200);
    for (const [patch, field] of [[{ question: '' }, 'question'], [{ question: 'x'.repeat(2001) }, 'question'], [{ model: '--x' }, 'model'],
      [{ skill: 'tdd', task: 'off-by-one' }, 'task'], [{ experiment: '..' }, 'experiment'], [{ auth: 'none' }, 'auth']]) {
      const r = await send(app, '/api/chat', { ...ASK, ...patch });
      assert.ok([400, 404].includes(r.status), `${JSON.stringify(patch)} ${r.status}`);
      assert.ok(json(r).error.startsWith(`${field}: `), json(r).error);
    }
    assert.equal(chats(s).length, 1, 'no refused chat reached claude');
  } finally {
    await app.close();
  }
});

test('a chat with no result line is a 502, and the scratch folder still goes', T, async () => {
  const { s, app } = await setup({ FAKE_ENGINE_MODE: 'noreply' });
  try {
    const r = await send(app, '/api/chat', ASK);
    assert.equal(r.status, 502);
    assert.equal(existsSync(chats(s)[0].cwd), false);
  } finally {
    await app.close();
  }
});

test('a child that exits before it reads a large multi-byte prompt is a 502, not a crash', T, async () => {
  const { s, app } = await setup({ FAKE_ENGINE_MODE: 'early' });
  try {
    for (const n of ['1', '2', '3']) {
      const run = join(s.runs, '2026-11-29', 'bug-fix', 'off-by-one', 'without', n);
      writeFileSync(join(run, 'transcript.jsonl'), `${JSON.stringify({ type: 'result', result: '\u00e9\u4e2d'.repeat(10_000) })}\n`);
    }
    for (let i = 0; i < 3; i++) assert.equal((await send(app, '/api/chat', ASK)).status, 502);
    assert.deepEqual(readdirSync(s.tmp).filter((n) => n.startsWith('bench-chat-')), [], 'every scratch folder is removed');
  } finally {
    await app.close();
  }
});

test('the command comes from the app env, and the context is capped at 60,000 characters', () => {
  assert.deepEqual(chatCommand({ SKILL_EVAL_CLAUDE: '/x/fake.mjs' }, ['-p']), { file: process.execPath, args: ['/x/fake.mjs', '-p'] });
  assert.deepEqual(chatCommand({ SKILL_EVAL_CLAUDE: '/x/fake' }, ['-p']), { file: '/x/fake', args: ['-p'] });
  const runs = Array.from({ length: 6 }, (_, i) => ({ arm: 'with', n: i + 1, grade: null, gradeError: 'none', finalText: '\u00e9'.repeat(20_000), diff: null }));
  const p = chatPrompt({ question: 'q?', skill: 'k', task: 't', prompt: 'do it', taskSummary: {}, runs });
  assert.ok(p.length < CONTEXT_MAX + 2000, String(p.length));
  assert.match(p, /context cut at 60000 characters/);
});

test('SIGTERM to the app during a chat kills the chat process group and removes its scratch folder', T, async () => {
  const s = appSandbox({ SKILL_EVAL_CLAUDE: CHAT_FAKE, FAKE_ENGINE_MODE: 'hold' });
  copyExperiment(s, '2026-11-29');
  const app = startCommand(s, ['--port', '0', '--runs', s.runs, '--results', s.results, '--settings', SETTINGS, '--pass-env', ...PASS]);
  await until(() => /127\.0\.0\.1:\d+\//.test(app.buf.stdout), 20000, 'the first line');
  const port = Number(/127\.0\.0\.1:(\d+)\//.exec(app.buf.stdout)[1]);
  const token = json(await request(port, { path: '/api/session' })).token;
  send({ port, token }, '/api/chat', ASK).catch(() => {});
  await until(() => chats(s).length === 1, 20000, 'the chat');
  const [log] = chats(s);
  assert.equal(scratches(s).length, 1, 'control: the scratch folder is there while the chat runs');
  app.child.kill('SIGTERM');
  const end = await exited(app);
  assert.equal(end.code, 0, end.stderr);
  await until(() => !alive(log.pid) && !alive(log.grandchild), 2000, 'the chat process group to go').catch(() => {});
  assert.equal(alive(log.pid), false, 'the chat fake is gone');
  assert.equal(alive(log.grandchild), false, 'its grandchild is gone');
  assert.deepEqual(scratches(s), [], 'no scratch folder is left');
});

test('a chat past its timeout is a 504: its whole process group is killed, its scratch removed, and the next chat may start', T, async () => {
  const s = appSandbox({ SKILL_EVAL_CLAUDE: CHAT_FAKE, FAKE_ENGINE_MODE: 'hold' });
  const chat = new Chat({ env: s.env, passEnv: PASS, timeoutMs: 1500 });
  await assert.rejects(chat.ask(PROMPT, null), (e) => e.status === 504);
  const [log] = chats(s);
  assert.equal(chat.busy, false);
  assert.deepEqual(scratches(s), []);
  await until(() => !alive(log.pid) && !alive(log.grandchild), 2000, 'the chat process group to go').catch(() => {});
  assert.equal(alive(log.pid), false, 'the chat fake is gone');
  assert.equal(alive(log.grandchild), false, 'its grandchild is gone: the whole group was killed');
});

test('a chat whose scratch folder cannot be made does not block the next chat', T, async () => {
  const s = appSandbox({ SKILL_EVAL_CLAUDE: CHAT_FAKE });
  const chat = new Chat({ env: { ...s.env, TMPDIR: join(s.dir, 'no-such-folder') }, passEnv: PASS });
  await assert.rejects(chat.ask(PROMPT, null), (e) => e.code === 'ENOENT');
  assert.equal(chat.busy, false);
  await assert.rejects(chat.ask(PROMPT, null), (e) => e.status !== 409 && e.code === 'ENOENT');
});
