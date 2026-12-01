// The Skills Bench app's command line and static files (apps/skills-bench/app.mjs, app/server/http.mjs): usage errors
// exit 2; a runs folder inside the repository exits 1 with nothing made; a start prints one line with the address and
// the runs folder but never the token, and SIGINT exits 0; the session names what it may and never a key; the UI
// folder is served with its content types, and a missing file is a 404.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { appSandbox, start, startCommand, exited, request, get, json, SETTINGS } from './fixtures/skills-bench/app/helpers.mjs';
import { until, KEY } from './fixtures/skills-bench/engine/experiment/helpers.mjs';
import { parseArgs } from '../apps/skills-bench/app.mjs';

const T = { timeout: 60000 };

test('usage mistakes exit 2, and a runs folder inside the repository exits 1 with nothing made', T, async () => {
  const s = appSandbox();
  for (const args of [['--bogus'], ['--port'], ['--port', 'x'], ['--port', '70000'], ['--runs', s.runs, '--runs', s.runs], ['--pass-env'],
    ['--pass-env', 'ANTHROPIC_API_KEY'], ['--pass-env', 'HOME'], ['--pass-env', 'CLAUDE_CONFIG_DIR'], ['--pass-env', 'A-B'], ['extra']]) {
    const end = await exited(startCommand(s, args));
    assert.equal(end.code, 2, `${args.join(' ')}: ${end.stderr}`);
    assert.match(end.stderr, /usage: node apps\/skills-bench\/app\.mjs/);
  }
  const inside = repo('apps', 'skills-bench', 'no-such-runs-folder');
  const end = await exited(startCommand(s, ['--port', '0', '--runs', inside]));
  assert.equal(end.code, 1, end.stderr);
  assert.match(end.stderr, /refused: the runs folder .* is inside the repository/);
  assert.equal(existsSync(inside), false);
  assert.deepEqual(parseArgs(['--port', '0', '--pass-env', 'A', 'B', '--runs', 'r']), { passEnv: ['A', 'B'], port: 0, runs: 'r' });
});

test('a start prints the address and the runs folder but never the token, makes the runs folder, and SIGINT exits 0', T, async () => {
  const s = appSandbox();
  const app = startCommand(s, ['--port', '0', '--runs', s.runs, '--settings', SETTINGS, '--results', s.results]);
  await until(() => /Runs folder: /.test(app.buf.stdout), 20000, 'the first lines');
  const lines = app.buf.stdout.split('\n');
  assert.match(lines[0], /^Skills Bench on http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(lines[1], `Runs folder: ${s.runs}`);
  assert.ok(existsSync(s.runs));
  const port = Number(/:(\d+)\//.exec(lines[0])[1]);
  const sess = json(await request(port, { path: '/api/session' }));
  assert.match(sess.token, /^[0-9a-f]{64}$/);
  app.child.kill('SIGINT');
  const end = await app.done;
  assert.equal(end.code, 0, end.stderr);
  assert.ok(!end.stdout.includes(sess.token) && !end.stderr.includes(sess.token));
});

test('the session: folders, the recorded model, whether a key or token is set, and the limits; never a key value', T, async () => {
  const s = appSandbox({ CLAUDE_CODE_OAUTH_TOKEN: 'tok-placeholder-5' });
  const app = await start(s);
  try {
    const r = await get(app, '/api/session');
    const sess = json(r);
    assert.deepEqual({ ...sess, token: null }, {
      token: null, runsDir: s.runs, resultsDir: s.results, settingsFile: SETTINGS, registryFile: repo('tests', 'fixtures', 'skills-bench', 'engine', 'experiment', 'registry.json'),
      recordedModel: null, apiKeySet: false, env: { apiKey: true, oauthToken: true },
      limits: { nMin: 1, nMax: 20, chatHardStopMicros: 200000, chatTimeoutSec: 120, questionMax: 2000 },
    });
    assert.equal(sess.token, app.token);
    assert.ok(!r.body.includes(KEY) && !r.body.includes('tok-placeholder-5'));
  } finally {
    await app.close();
  }
});

test('the UI folder is served with its content types; other names and a missing folder are 404', T, async () => {
  const s = appSandbox();
  const ui = join(s.dir, 'ui');
  mkdirSync(join(ui, 'img'), { recursive: true });
  const files = { 'index.html': ['<!doctype html>', 'text/html; charset=utf-8'], 'app.css': ['body{}', 'text/css; charset=utf-8'],
    'app.js': ['export {};', 'text/javascript; charset=utf-8'], 'img/logo.svg': ['<svg/>', 'image/svg+xml'], 'favicon.ico': ['ico', 'image/x-icon'] };
  for (const [name, [body]] of Object.entries(files)) writeFileSync(join(ui, name), body);
  writeFileSync(join(ui, 'notes.txt'), 'no');
  writeFileSync(join(ui, 'data.json'), '{}');
  const app = await start(s, { uiDir: ui });
  try {
    for (const [name, [body, type]] of Object.entries(files)) {
      const r = await get(app, `/${name}`);
      assert.equal(r.status, 200, name);
      assert.equal(r.body, body);
      assert.equal(r.headers['content-type'], type);
    }
    assert.equal((await get(app, '/')).body, '<!doctype html>');
    for (const p of ['/notes.txt', '/data.json', '/nothing.html', '/img']) assert.equal((await get(app, p)).status, 404, p);
    assert.equal((await get(app, '/img/')).status, 400, 'an empty part');
    assert.equal((await request(app.port, { method: 'POST', path: '/index.html', headers: { 'x-bench-token': app.token, 'content-type': 'application/json' } })).status, 405);
  } finally {
    await app.close();
  }
  const bare = await start(s, { uiDir: join(s.dir, 'no-ui') });
  try {
    assert.equal((await get(bare, '/')).status, 404);
    assert.equal((await get(bare, '/api/session')).status, 200);
  } finally {
    await bare.close();
  }
});
