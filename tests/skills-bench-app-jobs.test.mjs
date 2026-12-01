// The Skills Bench app's jobs end to end with the fake claude (apps/skills-bench/app/server/jobs.mjs): a job streams
// the engine's lines and ends, its experiment is listed with its output, diff and files; stop and SIGTERM of the app
// make the engine record aborted runs; a closed stream never stops a job; and the API key is held in memory only,
// reaches an api-key job and appears in no response, log or file. Signals go only after the Experiment line, when the
// engine has its handlers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appSandbox, start, get, send, json, events, lineTexts, startCommand, exited, request, SETTINGS, APPFIX,
} from './fixtures/skills-bench/app/helpers.mjs';
import { runLogs, results, experimentDir, filesUnder, until, leftRoots, readJson } from './fixtures/skills-bench/engine/experiment/helpers.mjs';
import { engineEnv, engineArgs, Jobs, MAX_JOBS, MAX_LINES } from '../apps/skills-bench/app/server/jobs.mjs';
import { APP_CSP } from '../apps/skills-bench/app/server/security.mjs';

const T = { timeout: 90000 };
const JOB = { skill: 'sort-lines', tasks: ['order-names'], n: 1, capUsd: '5', model: 'fake-model', auth: 'api-key' };
const HELD = 'sk-held-placeholder-7319';

/** Waits until the job has its experiment id and both of its runs have started in the fake. */
async function running(app, s, id) {
  await until(() => runLogs(s).length === 2, 30000, 'both runs');
  let job;
  for (let i = 0; i < 400 && !job?.experimentId; i++) {
    job = json(await get(app, '/api/jobs')).find((j) => j.id === id);
    if (!job.experimentId) await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(job.experimentId, 'the job has its experiment id');
  return job;
}

test('a job streams the Experiment and Next lines, ends with exit 0, and its experiment is listed with output, diff and files', T, async () => {
  const s = appSandbox();
  const app = await start(s);
  try {
    const r = await send(app, '/api/jobs', JOB);
    assert.equal(r.status, 201, r.body);
    const { id } = json(r);
    const got = await events(app, id);
    assert.equal(got.status, 200);
    assert.match(got.headers['content-type'], /^text\/event-stream/);
    assert.equal(got.headers['content-security-policy'], APP_CSP, 'the stream has the CSP too');
    assert.equal(got.headers['x-content-type-options'], 'nosniff');
    const texts = lineTexts(got.events);
    const exp = texts.find((t) => /^Experiment \S+ in /.test(t));
    assert.ok(exp, texts.join('\n'));
    assert.ok(texts.some((t) => /^Next: node apps\/skills-bench\/engine\.mjs report /.test(t)), texts.join('\n'));
    const end = got.events.at(-1);
    assert.equal(end.event, 'end');
    const xid = experimentDir(s).split(/[\\/]/).pop();
    assert.deepEqual(end.data, { exit: 0, status: 'done', experimentId: xid });
    const [job] = json(await get(app, '/api/jobs'));
    assert.deepEqual({ ...job, startedAt: null, lines: null }, {
      id, skill: 'sort-lines', tasks: ['order-names'], n: 1, capMicros: 5_000_000, auth: 'api-key', model: 'fake-model', status: 'done', exit: 0,
      experimentId: xid, startedAt: null, lines: null,
    });
    assert.equal(job.lines, texts.length);
    const listed = json(await get(app, '/api/experiments')).experiments;
    assert.deepEqual(listed.map((x) => x.id), [xid]);
    assert.equal(listed[0].runs, 2);
    const runs = json(await get(app, `/api/experiments/${xid}/tasks/sort-lines/order-names/runs`)).runs;
    assert.deepEqual(runs.map((x) => [x.arm, x.n, x.finalText, x.hasDiff, x.hasFiles]), [['with', 1, 'Done.', true, true], ['without', 1, 'Done.', true, true]]);
    for (const arm of ['with', 'without']) {
      const base = `/api/experiments/${xid}/tasks/sort-lines/order-names/runs/${arm}/1`;
      assert.match((await get(app, `${base}/diff`)).body, /made\.txt/);
      assert.ok(json(await get(app, `${base}/files`)).files.includes('made.txt'));
      assert.equal((await get(app, `${base}/files/made.txt`)).body, `arm ${arm}\n`);
    }
    // The engine got the --pass-env names last, and the app's settings and runs folder.
    const run = runLogs(s)[0];
    assert.ok(run.names.includes('FAKE_ENGINE_LOG'));
  } finally {
    await app.close();
  }
});

test('stop sends SIGINT: exit 1, Stopped by SIGINT, aborted records; a closed stream did not stop it and a new one replays', T, async () => {
  const s = appSandbox({ FAKE_ENGINE_MODE: 'wait' });
  const app = await start(s);
  try {
    const { id } = json(await send(app, '/api/jobs', JOB));
    const first = await events(app, id, (evs) => lineTexts(evs).some((t) => t.startsWith('Experiment ')));
    first.close();
    const job = await running(app, s, id);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(json(await get(app, '/api/jobs'))[0].status, 'running', 'a closed client does not stop the job');
    assert.equal(json(await get(app, `/api/experiments/${job.experimentId}`)).running, true);
    const stop = await send(app, `/api/jobs/${id}/stop`, {});
    assert.equal(stop.status, 202);
    const again = await events(app, id);
    const texts = lineTexts(again.events);
    assert.ok(texts.some((t) => t.startsWith('Experiment ')), 'the replay starts at the first line');
    assert.ok(texts.some((t) => /^Stopped by SIGINT/.test(t)), texts.join('\n'));
    assert.deepEqual(again.events.at(-1), { event: 'end', data: { exit: 1, status: 'stopped', experimentId: job.experimentId } });
    const res = results(experimentDir(s));
    assert.equal(res.length, 2);
    for (const { rec } of res) assert.equal(rec.aborted, true);
    assert.equal((await send(app, `/api/jobs/${id}/stop`, {})).status, 409, 'it is no longer running');
    assert.equal((await send(app, '/api/jobs/0000000000000000/stop', {})).status, 404);
  } finally {
    await app.close();
  }
});

test('a closed stream never stops a job: it runs to the end, and a new client gets the whole replay', T, async () => {
  const s = appSandbox({ FAKE_ENGINE_MODE: 'wait' });
  const app = await start(s);
  try {
    const { id } = json(await send(app, '/api/jobs', JOB));
    const first = await events(app, id, (evs) => lineTexts(evs).some((t) => t.startsWith('Experiment ')));
    first.close();
    await running(app, s, id);
    for (const l of runLogs(s)) writeFileSync(join(l.cwd, 'go'), '');
    const again = await events(app, id);
    assert.ok(lineTexts(again.events).some((t) => t.startsWith('Experiment ')));
    assert.equal(again.events.at(-1).data.status, 'done');
    assert.equal(again.events.at(-1).data.exit, 0);
  } finally {
    await app.close();
  }
});

test('SIGTERM to the app stops a running engine with SIGINT: aborted records, no run folder left, exit 0', T, async () => {
  const s = appSandbox({ FAKE_ENGINE_MODE: 'wait' });
  const cmd = startCommand(s, ['--port', '0', '--runs', s.runs, '--results', s.results, '--settings', join(s.dir, '..', 'none.json')]);
  const bad = await exited(cmd);
  assert.equal(bad.code, 1, 'control: missing settings are refused');
  const app = startCommand(s, ['--port', '0', '--runs', s.runs, '--results', s.results, '--settings', SETTINGS, '--pass-env', 'FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE']);
  await until(() => /Skills Bench on http:\/\/127\.0\.0\.1:\d+\//.test(app.buf.stdout), 20000, 'the first line');
  const port = Number(/127\.0\.0\.1:(\d+)\//.exec(app.buf.stdout)[1]);
  const token = JSON.parse((await request(port, { path: '/api/session' })).body).token;
  const r = await send({ port, token }, '/api/jobs', JOB);
  assert.equal(r.status, 201, r.body);
  const { id } = json(r);
  await running({ port }, s, id);
  app.child.kill('SIGTERM');
  const end = await app.done;
  assert.equal(end.code, 0, end.stderr);
  const res = results(experimentDir(s));
  assert.equal(res.length, 2);
  for (const { rec } of res) assert.equal(rec.aborted, true);
  assert.deepEqual(leftRoots(s), []);
  assert.deepEqual(readJson(join(experimentDir(s), 'experiment.json')).runFolders, []);
});

test('the API key is held in memory: it reaches an api-key job and appears in no response, output or file', T, async () => {
  const s = appSandbox({ ANTHROPIC_API_KEY: undefined });
  const app = startCommand(s, ['--port', '0', '--runs', s.runs, '--results', s.results, '--settings', SETTINGS, '--pass-env', 'FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE']);
  try {
    await until(() => /127\.0\.0\.1:\d+\//.test(app.buf.stdout), 20000, 'the first line');
    const port = Number(/127\.0\.0\.1:(\d+)\//.exec(app.buf.stdout)[1]);
    const bodies = [];
    const call = async (fn) => { const r = await fn(); bodies.push(r.body); return r; };
    const token = JSON.parse((await call(() => request(port, { path: '/api/session' }))).body).token;
    const a = { port, token };
    assert.equal((await call(() => send(a, '/api/jobs', JOB))).status, 400, 'no key anywhere: refused');
    assert.equal((await call(() => send(a, '/api/key', { apiKey: HELD }))).status, 204);
    const sess = JSON.parse((await call(() => request(port, { path: '/api/session' }))).body);
    assert.equal(sess.apiKeySet, true);
    assert.deepEqual(sess.env, { apiKey: false, oauthToken: false });
    const { id } = JSON.parse((await call(() => send(a, '/api/jobs', JOB))).body);
    const got = await events(a, id);
    bodies.push(JSON.stringify(got.events));
    assert.equal(got.events.at(-1).data.status, 'done', JSON.stringify(got.events));
    const runNames = runLogs(s).map((l) => l.names);
    assert.equal(runNames.length, 2);
    for (const names of runNames) assert.ok(names.includes('ANTHROPIC_API_KEY'), names.join(' '));
    const xid = got.events.at(-1).data.experimentId;
    for (const path of ['/api/jobs', '/api/experiments', `/api/experiments/${xid}`, `/api/experiments/${xid}/tasks/sort-lines/order-names/runs`, '/api/skills']) {
      await call(() => request(port, { path }));
    }
    assert.equal((await call(() => send(a, '/api/key', undefined, { method: 'DELETE' }))).status, 204);
    assert.equal(JSON.parse((await call(() => request(port, { path: '/api/session' }))).body).apiKeySet, false);
    assert.equal((await call(() => send(a, '/api/jobs', JOB))).status, 400, 'the key is gone');
    for (const b of bodies) assert.ok(!b.includes(HELD), b.slice(0, 200));
    for (const f of filesUnder(s.runs)) assert.ok(!readFileSync(f).includes(HELD), f);
  } finally {
    app.child.kill('SIGTERM');
  }
  const end = await app.done;
  assert.ok(end.stdout.length > 0);
  assert.ok(!end.stdout.includes(HELD) && !end.stderr.includes(HELD));
});

test('the engine env: login mode drops ANTHROPIC_API_KEY, api-key mode takes the held key first; --pass-env goes last', () => {
  const env = { PATH: '/bin', ANTHROPIC_API_KEY: 'sk-env-1', CLAUDE_CODE_OAUTH_TOKEN: 'tok' };
  const login = engineEnv(env, 'login', 'sk-held-1');
  assert.equal(Object.hasOwn(login, 'ANTHROPIC_API_KEY'), false);
  assert.equal(login.CLAUDE_CODE_OAUTH_TOKEN, 'tok');
  assert.equal(engineEnv(env, 'api-key', 'sk-held-1').ANTHROPIC_API_KEY, 'sk-held-1');
  assert.equal(engineEnv(env, 'api-key', null).ANTHROPIC_API_KEY, 'sk-env-1');
  assert.throws(() => engineEnv({ PATH: '/bin' }, 'api-key', null), (e) => e.status === 400 && /^auth: /.test(e.message));
  assert.equal(env.ANTHROPIC_API_KEY, 'sk-env-1', 'the app env is not changed');
  const args = engineArgs({ settings: 's.json', model: 'm', runs: '/r', capMicros: 2_500_000, auth: 'login', skill: 'k', tasks: ['a', 'b'], n: 3, passEnv: ['X', 'Y'] });
  assert.deepEqual(args.slice(1), ['run', '--settings', 's.json', '--model', 'm', '--runs', '/r', '--max-usd', '2.5', '--auth', 'login', '--adapter', 'claude', '--skill', 'k',
    '--task', 'a', '--task', 'b', '--n', '3', '--pass-env', 'X', 'Y']);
});

test(`at most ${MAX_JOBS} jobs run at once: another gets 409`, () => {
  const jobs = new Jobs({ settings: 's.json', runs: '/r', passEnv: [], env: {} });
  for (let i = 0; i < MAX_JOBS; i++) jobs.jobs.set(String(i), { status: 'running' });
  assert.throws(() => jobs.start({ ...JOB, capMicros: 1 }, null), (e) => e.status === 409);
});

test(`a job keeps its last ${MAX_LINES} lines: the oldest go, and the experiment id stays`, T, async () => {
  const s = appSandbox();
  const jobs = new Jobs({ settings: SETTINGS, runs: s.dir, passEnv: [], env: s.env, engine: join(APPFIX, 'many-lines.mjs') });
  const id = jobs.start({ ...JOB, capMicros: 1 }, null);
  const job = jobs.get(id);
  await job.closed;
  assert.equal(job.status, 'done');
  assert.equal(job.lines.length, MAX_LINES);
  assert.equal(MAX_LINES, 5000);
  assert.deepEqual(job.lines[0], { stream: 'out', text: 'line 1001' }, 'the Experiment line and lines 1 to 1000 are dropped');
  assert.deepEqual(job.lines.at(-1), { stream: 'out', text: 'line 6000' });
  assert.equal(job.experimentId, '2026-11-30');
  assert.equal(jobs.list()[0].lines, MAX_LINES);
});

test('close() resolves at once while an event stream is open', T, async () => {
  const s = appSandbox({ FAKE_ENGINE_MODE: 'wait' });
  const app = await start(s);
  const { id } = json(await send(app, '/api/jobs', JOB));
  const open = await events(app, id, (evs) => lineTexts(evs).some((t) => t.startsWith('Experiment ')));
  const late = new Promise((r) => { setTimeout(r, 3000, 'late').unref(); });
  assert.notEqual(await Promise.race([app.close().then(() => 'closed'), late]), 'late', 'close() waited for the open stream');
  open.close();
  const job = app.jobs.get(id);
  job.child.kill('SIGINT');
  await job.closed;
});
