// The Skills Bench app's security (apps/skills-bench/app/server/security.mjs, http.mjs, files.mjs): it binds to
// 127.0.0.1; refuses a foreign Host or Origin and a cross-site fetch; needs the token, a JSON content type and a small
// body on every POST and DELETE; sends the CSP and no CORS header; and refuses traversal and links in static paths,
// experiment ids and run file paths, and bad names, models, n and caps. Every request goes through node:http.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appSandbox, start, request, get, send, json, copyExperiment, fixtureRegistry } from './fixtures/skills-bench/app/helpers.mjs';
import { APP_CSP } from '../apps/skills-bench/app/server/security.mjs';

const T = { timeout: 60000 };
const SECRET = 'outside-secret-0042';

/** A sandbox with a UI folder, a secret file outside it, and an experiment with one run that kept files. */
async function setup() {
  const s = appSandbox();
  const ui = join(s.dir, 'ui');
  mkdirSync(join(ui, 'css'), { recursive: true });
  writeFileSync(join(ui, 'index.html'), '<!doctype html><title>bench</title>');
  writeFileSync(join(ui, 'css', 'app.css'), 'body{}');
  writeFileSync(join(s.dir, 'secret.html'), SECRET);
  writeFileSync(join(s.dir, 'secret.txt'), SECRET);
  symlinkSync(join(s.dir, 'secret.html'), join(ui, 'leak.html'));
  symlinkSync(s.dir, join(ui, 'up'));
  const dir = copyExperiment(s, '2026-11-29');
  const run = join(dir, 'bug-fix', 'off-by-one', 'with', '1');
  mkdirSync(join(run, 'files', 'src'), { recursive: true });
  writeFileSync(join(run, 'files', 'src', 'pages.js'), 'export const x = 1;\n');
  symlinkSync(join(s.dir, 'secret.txt'), join(run, 'files', 'leak.txt'));
  symlinkSync(s.dir, join(run, 'files', 'up'));
  // A link that stays inside files/: still refused, since no link is ever followed.
  symlinkSync('src', join(run, 'files', 'alias'));
  // A pilot round whose folder name would break out of the Content-Disposition file name.
  mkdirSync(join(s.results, 'x";a=b'));
  writeFileSync(join(s.results, 'x";a=b', 'round.json'), '{}');
  // An experiment folder that is a link out of the runs folder.
  const outside = copyExperiment({ runs: join(s.dir, 'elsewhere') }, '2026-03-03');
  symlinkSync(outside, join(s.runs, '2026-03-03'));
  const app = await start(s, { uiDir: ui, settings: fixtureRegistry(s) });
  return { s, app, run };
}

test('it binds to 127.0.0.1, and every response has the CSP and the other headers but no CORS header', T, async () => {
  const { app } = await setup();
  try {
    assert.equal(app.server.address().address, '127.0.0.1');
    const seen = [
      await get(app, '/'), await get(app, '/api/session'), await get(app, '/nothing.html'), await get(app, '/api/nothing'),
      await request(app.port, { method: 'OPTIONS', path: '/api/plan', headers: { origin: `http://127.0.0.1:${app.port}`, 'access-control-request-method': 'POST' } }),
      await send(app, '/api/plan', { skill: 'tdd' }), await get(app, '/', { host: 'evil.example' }),
    ];
    for (const r of seen) {
      assert.equal(r.headers['access-control-allow-origin'], undefined, `${r.status} ${r.body}`);
      assert.ok(!r.raw.some((h) => /^access-control-/i.test(h)), 'no CORS header at all');
      assert.equal(r.headers['content-security-policy'], APP_CSP);
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
      assert.equal(r.headers['referrer-policy'], 'no-referrer');
    }
    assert.equal(seen[0].status, 200);
    assert.equal(seen[1].headers['cache-control'], 'no-store');
  } finally {
    await app.close();
  }
});

test('a foreign Host gets 403 on / and /api/*, and so does a request with no Host', T, async () => {
  const { app } = await setup();
  try {
    assert.equal((await get(app, '/')).status, 200, 'control: the right Host');
    assert.equal((await get(app, '/', { host: `localhost:${app.port}` })).status, 200, 'control: localhost');
    const other = app.port === 65535 ? 1 : app.port + 1;
    for (const host of ['evil.example', `evil.example:${app.port}`, `127.0.0.1.evil.example:${app.port}`, `localhost:${other}`, '127.0.0.1', `127.0.0.1:${app.port}.evil.example`]) {
      for (const path of ['/', '/index.html', '/api/session', '/api/experiments']) {
        const r = await get(app, path, { host });
        assert.equal(r.status, 403, `${host} ${path}`);
        assert.ok(!r.body.includes('token'), 'no token in a refusal');
      }
    }
    // HTTP/1.0 with no Host header at all.
    const raw = await new Promise((resolve, reject) => {
      let text = '';
      const sock = connect(app.port, '127.0.0.1', () => sock.write('GET /api/session HTTP/1.0\r\n\r\n'));
      sock.setEncoding('utf8').on('data', (d) => { text += d; }).on('end', () => resolve(text)).on('error', reject);
    });
    assert.match(raw, /^HTTP\/1\.\d 403 /);
  } finally {
    await app.close();
  }
});

test('a foreign Origin gets 403 even with the token, and so does Sec-Fetch-Site: cross-site', T, async () => {
  const { app } = await setup();
  try {
    assert.equal((await send(app, '/api/key', { apiKey: 'sk-placeholder-1' }, { headers: { origin: `http://127.0.0.1:${app.port}` } })).status, 204, 'control');
    for (const origin of ['http://evil.example', `http://127.0.0.1:${app.port}.evil.example`, 'null', `https://127.0.0.1:${app.port}`, `http://localhost:${app.port + 1}`]) {
      assert.equal((await send(app, '/api/key', { apiKey: 'sk-placeholder-1' }, { headers: { origin } })).status, 403, origin);
      assert.equal((await get(app, '/api/session', { origin })).status, 403, origin);
    }
    assert.equal((await get(app, '/api/session', { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await send(app, '/api/key', { apiKey: 'sk-placeholder-1' }, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await get(app, '/api/session', { 'sec-fetch-site': 'same-origin' })).status, 200, 'control: same-origin');
  } finally {
    await app.close();
  }
});

test('POST and DELETE need the token (403), a JSON content type (415) and a body of at most 64 KB (413)', T, async () => {
  const { app } = await setup();
  try {
    const body = JSON.stringify({ apiKey: 'sk-placeholder-1' });
    const post = (headers, b = body, method = 'POST') => request(app.port, { method, path: '/api/key', headers, body: b });
    assert.equal((await post({ 'content-type': 'application/json', 'x-bench-token': app.token })).status, 204, 'control');
    assert.equal((await post({ 'content-type': 'application/json' })).status, 403, 'no token');
    assert.equal((await post({ 'content-type': 'application/json', 'x-bench-token': `${app.token.slice(0, -1)}${app.token.endsWith('0') ? '1' : '0'}` })).status, 403, 'wrong token');
    assert.equal((await post({ 'content-type': 'application/json', 'x-bench-token': '' })).status, 403, 'empty token');
    assert.equal((await post({ 'content-type': 'application/json' }, '', 'DELETE')).status, 403, 'DELETE with no token');
    assert.equal((await post({ 'content-type': 'text/plain', 'x-bench-token': app.token })).status, 415);
    assert.equal((await post({ 'x-bench-token': app.token })).status, 415, 'no content type');
    assert.equal((await post({ 'content-type': 'application/x-www-form-urlencoded', 'x-bench-token': app.token }, '', 'DELETE')).status, 415);
    const big = JSON.stringify({ apiKey: 'x'.repeat(70 * 1024) });
    assert.equal((await post({ 'content-type': 'application/json', 'x-bench-token': app.token }, big)).status, 413);
    assert.equal((await post({ 'content-type': 'application/json', 'x-bench-token': app.token }, '{not json')).status, 400);
    assert.equal((await send(app, '/api/plan', { skill: 'tdd' }, { method: 'PUT' })).status, 405);
  } finally {
    await app.close();
  }
});

test('static paths: traversal, encoded traversal, a backslash, NUL and links are refused', T, async () => {
  const { app } = await setup();
  try {
    assert.equal((await get(app, '/css/app.css')).status, 200, 'control: a file in a subfolder');
    for (const path of ['/../secret.html', '/%2e%2e%2fsecret.html', '/%2e%2e/secret.html', '/css/..%2f..%2fsecret.html', '/css/%2e%2e/%2e%2e/secret.html',
      '/css/../../secret.html', '/..%5csecret.html', '/css%5c..%5c..%5csecret.html', '/index.html%00.css', '/%00', '/./index.html', '//index.html',
      '/leak.html', '/up/secret.html', '/up/ui/index.html', '/secret.txt', '/%zz']) {
      const r = await get(app, path);
      assert.ok([400, 404].includes(r.status), `${path}: ${r.status}`);
      assert.ok(!r.body.includes(SECRET), path);
    }
  } finally {
    await app.close();
  }
});

test('experiment ids and run file paths: traversal, a backslash, NUL and links out are refused', T, async () => {
  const { app } = await setup();
  try {
    const base = '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs/with/1/files';
    assert.equal((await get(app, `${base}/src/pages.js`)).body, 'export const x = 1;\n', 'control');
    for (const id of ['..', '%2e%2e', '..%2f..%2fsecret.txt', '2026-11-29%2f..', '2026-11-29%00', '2026-11-29%5c..', '2026-03-03', 'pilot-..', 'pilot-%2e%2e']) {
      const r = await get(app, `/api/experiments/${id}`);
      assert.ok([400, 404].includes(r.status), `${id}: ${r.status}`);
      assert.ok(!r.body.includes(SECRET));
    }
    assert.equal((await get(app, '/api/experiments/2026-03-03')).status, 400, 'a link out of the runs folder');
    const listed = json(await get(app, '/api/experiments')).experiments.find((x) => x.id === '2026-03-03');
    assert.match(listed.readError, /leads out of the runs folder/);
    for (const p of ['..', '../../experiment.json', '..%2f..%2fexperiment.json', '%2e%2e/%2e%2e/result.json', 'src%5c..%5c..%5cresult.json', 'src/pages.js%00',
      'leak.txt', 'up/secret.txt', 'src//pages.js', './src/pages.js']) {
      const r = await get(app, `${base}/${p}`);
      assert.ok([400, 404].includes(r.status), `${p}: ${r.status}`);
      assert.ok(!r.body.includes(SECRET) && !r.body.includes('"format"'), p);
    }
    assert.equal((await get(app, `${base}/leak.txt`)).status, 400, 'a link in files/ is refused');
    const inside = await get(app, `${base}/alias/pages.js`);
    assert.equal(inside.status, 400, 'a link to a folder inside files/ is refused too');
    assert.match(json(inside).error, /^path: is a link/);
    for (const part of ['..', 'tdd%2f..', 'Bad', 'with%00']) {
      const r = await get(app, `/api/experiments/2026-11-29/tasks/${part}/off-by-one/runs`);
      assert.equal(r.status, 400, part);
    }
    assert.equal((await get(app, '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs/both/1/files')).status, 400, 'arm');
    assert.equal((await get(app, '/api/experiments/2026-11-29/tasks/bug-fix/off-by-one/runs/with/01/files')).status, 400, 'n');
  } finally {
    await app.close();
  }
});

test('bad names, model, n, cap and auth are refused with 400 naming the field', T, async () => {
  const { app } = await setup();
  try {
    const good = { skill: 'tdd', tasks: ['parse-dates'], n: 2, capUsd: '5', model: 'fake-model', auth: 'api-key' };
    assert.equal((await send(app, '/api/plan', good)).status, 200, 'control');
    const cases = [
      [{ skill: 'Bad Name' }, 'skill'], [{ skill: '../tdd' }, 'skill'], [{ skill: 'no-such-skill' }, 'skill'], [{ tasks: ['..'] }, 'tasks'],
      [{ tasks: [] }, 'tasks'], [{ tasks: 'parse-dates' }, 'tasks'], [{ tasks: ['off-by-one'] }, 'tasks'], [{ n: 0 }, 'n'], [{ n: 21 }, 'n'],
      [{ n: 1.5 }, 'n'], [{ n: '2' }, 'n'], [{ capUsd: 5 }, 'capUsd'], [{ capUsd: '0' }, 'capUsd'], [{ capUsd: '1.1234567' }, 'capUsd'],
      [{ capUsd: '-1' }, 'capUsd'], [{ capUsd: '1e3' }, 'capUsd'],
    ];
    for (const [patch, field] of cases) {
      const r = await send(app, '/api/plan', { ...good, ...patch });
      assert.equal(r.status, 400, JSON.stringify(patch));
      assert.ok(json(r).error.startsWith(`${field}: `), `${JSON.stringify(patch)}: ${json(r).error}`);
    }
    for (const [patch, field] of [[{ model: '-rf' }, 'model'], [{ model: '' }, 'model'], [{ model: 'a b' }, 'model'], [{ model: 'x'.repeat(201) }, 'model'],
      [{ model: 7 }, 'model'], [{ auth: 'root' }, 'auth'], [{ skill: 'tdd;rm' }, 'skill']]) {
      const r = await send(app, '/api/jobs', { ...good, ...patch });
      assert.equal(r.status, 400, JSON.stringify(patch));
      assert.ok(json(r).error.startsWith(`${field}: `), json(r).error);
    }
    assert.equal(json(await get(app, '/api/jobs')).length, 0, 'nothing was started');
    for (const [path, field] of [['/api/tasks/Bad/x', 'skill'], ['/api/tasks/tdd/..', 'task']]) {
      const r = await get(app, path);
      assert.equal(r.status, 400, path);
      assert.ok(json(r).error.startsWith(`${field}: `));
    }
  } finally {
    await app.close();
  }
});

test('a pilot round folder whose name is not a plain name is never listed, read or put in a header', T, async () => {
  const { app } = await setup();
  try {
    const ids = json(await get(app, '/api/experiments')).experiments.map((x) => x.id);
    assert.ok(ids.includes('2026-11-29'), 'control: the engine experiment is listed');
    assert.ok(!ids.some((id) => id.startsWith('pilot-')), ids.join(', '));
    for (const path of ['/api/experiments/pilot-x%22%3Ba%3Db', '/api/report?experiment=pilot-x%22%3Ba%3Db&download=1']) {
      const r = await get(app, path);
      assert.ok([400, 404].includes(r.status), `${path}: ${r.status}`);
      assert.equal(r.headers['content-disposition'], undefined);
    }
  } finally {
    await app.close();
  }
});
