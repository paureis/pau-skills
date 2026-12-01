// POST /api/plugins/<name>/export (apps/skills-bench/app/server/plugin-api.mjs): the order of its checks, each
// refusal leaving the exporter uncalled; a running experiment and a running export are 409; a throw is a 500 with its
// message cut at 300 and logged; a bad result is a 500 with nothing written; the plug-in's skipped lines come after
// the core's. A good request writes the files and calls the exporter once. Every request goes through node:http.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { request } from './fixtures/skills-bench/app/helpers.mjs';
import { pluginSandbox, startWith, send, json, enableDemo, tree } from './fixtures/skills-bench/app/plugin-helpers.mjs';

const T = { timeout: 60000 };
const PATH = '/api/plugins/demo-export/export';
const calls = () => globalThis.demoExport?.calls.length ?? 0;
const mode = (m) => { if (globalThis.demoExport) globalThis.demoExport.mode = m; };
const raw = (app, { headers = {}, body = JSON.stringify({ experiment: '2026-11-29' }) } = {}) => request(app.port, {
  method: 'POST', path: PATH, body, headers: { 'content-type': 'application/json', 'x-bench-token': app.token, ...headers },
});

/** An app with demo-export on and its vault set. */
async function ready() {
  const s = pluginSandbox();
  const app = await startWith(s);
  const { on, set } = await enableDemo(app, s.vault);
  assert.equal(on.status, 200, on.body);
  assert.equal(set.status, 200, set.body);
  mode(null);
  return { s, app };
}

test('the check order: each refusal has its status and the exporter is never called; control: a good request', T, async () => {
  const { s, app } = await ready();
  const before = calls();
  const other = app.port === 65535 ? 1 : app.port + 1;
  const cases = [
    ['a foreign Host', { headers: { host: 'evil.example' } }, 403],
    ['a foreign Origin', { headers: { origin: `http://localhost:${other}` } }, 403],
    ['a cross-site fetch', { headers: { 'sec-fetch-site': 'cross-site' } }, 403],
    ['no token', { headers: { 'x-bench-token': '' } }, 403],
    ['text/plain', { headers: { 'content-type': 'text/plain' } }, 415],
    ['a 70 KB body', { body: JSON.stringify({ experiment: '2026-11-29', pad: 'x'.repeat(70 * 1024) }) }, 413],
    ['not JSON', { body: '{ nope' }, 400],
    ['an unknown key', { body: JSON.stringify({ experiment: '2026-11-29', owner: 'me' }) }, 400],
    ['a bad experiment', { body: JSON.stringify({ experiment: '../2026-11-29' }) }, 400],
    ['an unknown experiment', { body: JSON.stringify({ experiment: '2026-01-01' }) }, 404],
    ['a skill without a task', { body: JSON.stringify({ experiment: '2026-11-29', skill: 'tdd' }) }, 400],
    ['a task of no such skill', { body: JSON.stringify({ experiment: '2026-11-29', skill: 'nope', task: 'parse-dates' }) }, 404],
  ];
  for (const [what, opts, status] of cases) {
    const r = await raw(app, opts);
    assert.equal(r.status, status, `${what}: ${r.body}`);
  }
  assert.equal(calls(), before, 'never called');
  assert.equal((await request(app.port, { method: 'POST', path: '/api/plugins/Bad/export', body: '{}', headers: { 'content-type': 'application/json', 'x-bench-token': app.token } })).status, 400);
  assert.equal((await send(app, '/api/plugins/no-such/export', { experiment: '2026-11-29' })).status, 404);
  assert.deepEqual(readdirSync(s.vault), [], 'nothing written');
  const good = await raw(app);
  assert.equal(good.status, 200, good.body);
  assert.equal(calls(), before + 1, 'control: one call');
  assert.ok(json(good).files.length > 0);
});

test('off (turned on, then off) is a 409 that says off, and a plug-in with no exporter is a 404', T, async () => {
  const { s, app } = await ready();
  assert.equal((await send(app, '/api/plugins/demo-export/enabled', { enabled: false })).status, 200);
  const before = calls();
  const r = await raw(app);
  assert.equal(r.status, 409);
  assert.match(json(r).error, /\boff\b/);
  assert.equal(calls(), before);
  assert.equal((await send(app, '/api/plugins/throws-on-import/export', { experiment: '2026-11-29' })).status, 404);
  assert.deepEqual(readdirSync(s.vault), []);
});

test('the target setting unset is a 409; a vault turned into a link since it was set is a 400', T, async () => {
  const { s, app } = await ready();
  assert.equal((await send(app, '/api/plugins/demo-export/settings', { settings: { vault: null } })).status, 200);
  const before = calls();
  const r = await raw(app);
  assert.equal(r.status, 409);
  assert.equal(json(r).error, 'settings.vault: is not set');
  const elsewhere = join(s.dir, 'elsewhere');
  assert.equal((await send(app, '/api/plugins/demo-export/settings', { settings: { vault: s.vault } })).status, 200);
  const { renameSync, mkdirSync } = await import('node:fs');
  mkdirSync(elsewhere);
  renameSync(s.vault, join(s.dir, 'moved'));
  symlinkSync(elsewhere, s.vault);
  const link = await raw(app);
  assert.equal(link.status, 400);
  assert.match(json(link).error, /^settings\.vault: is a link/);
  assert.equal(calls(), before);
  assert.deepEqual(readdirSync(elsewhere), []);
});

test('a running experiment and a running export are each a 409', T, async () => {
  const { app } = await ready();
  const isRunning = app.jobs.isRunning;
  app.jobs.isRunning = (id) => id === '2026-11-29';
  const before = calls();
  const r = await raw(app);
  assert.equal(r.status, 409);
  assert.match(json(r).error, /^experiment: /);
  assert.equal(calls(), before);
  app.jobs.isRunning = isRunning;
  let open;
  globalThis.demoExport.gate = new Promise((done) => { open = done; });
  const first = raw(app);
  while (calls() === before) await new Promise((done) => setTimeout(done, 5));
  const second = await raw(app);
  assert.equal(second.status, 409);
  assert.match(json(second).error, /^export: another export is running/);
  open();
  globalThis.demoExport.gate = null;
  assert.equal((await first).status, 200, 'control: the first one finished');
  assert.equal(calls(), before + 1);
  assert.equal((await raw(app)).status, 200, 'the next one runs');
});

test('a throw is a 500 with the message cut at 300 and logged; nothing is written', T, async () => {
  const { s, app } = await ready();
  mode('throw');
  const r = await raw(app);
  mode(null);
  assert.equal(r.status, 500);
  const msg = json(r).error;
  assert.ok(msg.startsWith('plugin demo-export: demo failed x'));
  assert.equal(msg.length, 'plugin demo-export: '.length + 300);
  assert.ok(app.logged.some((l) => l.startsWith(msg)), 'logged');
  assert.deepEqual(readdirSync(s.vault), []);
});

test('a bad result is a 500 that names the entry, with nothing written, not even the owned folder', T, async () => {
  const { s, app } = await ready();
  for (const [m, why] of [['bad-path', /path\[0\]/], ['case-dup', /once lower-cased/], ['bad-last', /\.text: must be text/], ['outside-scope', /outside the export's scope/],
    ['not-object', /must be \{ files/], ['bad-skipped', /skipped\[1\]/]]) {
    mode(m);
    const body = m === 'outside-scope' ? JSON.stringify({ experiment: '2026-11-29', skill: 'tdd', task: 'parse-dates' }) : undefined;
    const r = await raw(app, body ? { body } : {});
    assert.equal(r.status, 500, m);
    assert.match(json(r).error, /^plugin demo-export: /, m);
    assert.match(json(r).error, why, m);
    assert.deepEqual(readdirSync(s.vault), [], `${m}: nothing written`);
  }
  mode(null);
});

test('a good export: files in code-unit order, a link transcript skipped, the plug-in skipped lines after the core ones', T, async () => {
  const { s, app } = await ready();
  const run = join(s.runs, '2026-11-29', 'tdd', 'parse-dates', 'with', '1');
  writeFileSync(join(s.dir, 'secret.jsonl'), 'secret');
  symlinkSync(join(s.dir, 'secret.jsonl'), join(run, 'transcript.jsonl'));
  const outside = tree(s.dir).filter((l) => !l.startsWith('vault'));
  const r = await raw(app, { body: JSON.stringify({ experiment: '2026-11-29', skill: 'tdd', task: 'parse-dates' }) });
  assert.equal(r.status, 200, r.body);
  const out = json(r);
  assert.equal(out.folder, join(s.vault, 'skills-bench'));
  assert.deepEqual(out.files, [...out.files].sort((a, b) => (a < b ? -1 : 1)));
  assert.ok(out.files.includes('notes/tdd/tdd--2026-11-29.md'));
  assert.ok(out.files.includes('raw/2026-11-29/tdd/parse-dates/with/1/result.json'));
  assert.ok(!out.files.some((f) => f.includes('bug-fix')), 'a task scope holds one skill');
  assert.match(out.skipped[0], /^raw\/2026-11-29\/tdd\/parse-dates\/with\/1\/transcript\.jsonl: skipped: .*link/);
  assert.equal(out.skipped.at(-1), 'demo: nothing left out');
  assert.equal(readFileSync(join(s.vault, 'skills-bench', 'raw', '2026-11-29', 'tdd', 'parse-dates', 'with', '1', 'result.json'), 'utf8'), readFileSync(join(run, 'result.json'), 'utf8'));
  assert.ok(existsSync(join(s.vault, 'skills-bench', '.skills-bench-export')));
  assert.deepEqual(tree(s.dir).filter((l) => !l.startsWith('vault')), outside, 'nothing outside the vault changed');
});
