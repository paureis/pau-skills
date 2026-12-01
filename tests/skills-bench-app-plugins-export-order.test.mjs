// POST /api/plugins/<name>/export (apps/skills-bench/app/server/plugin-api.mjs): the order of the checks pinned by
// their messages, two refusals at a time (unknown keys before off, off before the experiment, the experiment before
// a running job, a running job before a running export, a running export before an unset target), and a result whose
// files or skipped list has a hole, or whose files is an object, is a 500 that names the plug-in, with nothing written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { pluginSandbox, startWith, send, json, enableDemo } from './fixtures/skills-bench/app/plugin-helpers.mjs';

const T = { timeout: 60000 };
const PATH = '/api/plugins/demo-export/export';
const calls = () => globalThis.demoExport?.calls.length ?? 0;
const mode = (m) => { if (globalThis.demoExport) globalThis.demoExport.mode = m; };
const vault = (app, v) => send(app, '/api/plugins/demo-export/settings', { settings: { vault: v } });

async function ready() {
  const s = pluginSandbox();
  const app = await startWith(s);
  const { on, set } = await enableDemo(app, s.vault);
  assert.equal(on.status, 200, on.body);
  assert.equal(set.status, 200, set.body);
  mode(null);
  return { s, app };
}
/** The status and message of an export. */
const exp = async (app, body) => { const r = await send(app, PATH, body); return [r.status, json(r).error ?? null]; };

test('off: an unknown key is refused first; off comes before the experiment', T, async () => {
  const { app } = await ready();
  assert.equal((await send(app, '/api/plugins/demo-export/enabled', { enabled: false })).status, 200);
  assert.deepEqual(await exp(app, { experiment: '2026-11-29', owner: 'me' }), [400, 'body.owner: is not a field of this route']);
  assert.deepEqual(await exp(app, { experiment: 'nope' }), [409, 'plugin: is off; turn it on first']);
});

test('while an export runs: the experiment, then a running job, then the running export, then the target', T, async () => {
  const { app } = await ready();
  const before = calls();
  let open;
  globalThis.demoExport.gate = new Promise((done) => { open = done; });
  const first = send(app, PATH, { experiment: '2026-11-29' });
  while (calls() === before) await new Promise((done) => setTimeout(done, 5));
  try {
    assert.deepEqual(await exp(app, { experiment: 'nope' }), [400, 'experiment: is not an experiment id']);
    assert.deepEqual(await exp(app, { experiment: '2026-11-29', skill: 'tdd' }), [400, 'task: skill and task come together, or neither']);
    const isRunning = app.jobs.isRunning;
    app.jobs.isRunning = (id) => id === '2026-11-29';
    assert.deepEqual(await exp(app, { experiment: '2026-11-29' }), [409, 'experiment: a job of this app is still writing it']);
    app.jobs.isRunning = isRunning;
    assert.equal((await vault(app, null)).status, 200);
    assert.deepEqual(await exp(app, { experiment: '2026-11-29' }), [409, 'export: another export is running']);
  } finally {
    open();
    globalThis.demoExport.gate = null;
  }
  assert.equal((await first).status, 200, 'control: the first export ends well');
  assert.deepEqual(await exp(app, { experiment: '2026-11-29' }), [409, 'settings.vault: is not set'], 'not busy: the target');
  assert.equal(calls(), before + 1);
});

test('a result whose files or skipped has a hole, or whose files is an object: a 500 naming the plug-in', T, async () => {
  const { s, app } = await ready();
  for (const [m, why] of [['sparse', /^plugin demo-export: files\[1\]: /], ['sparse-skipped', /^plugin demo-export: skipped\[1\]: /], ['files-object', /^plugin demo-export: the result must be/]]) {
    mode(m);
    const [status, error] = await exp(app, { experiment: '2026-11-29' });
    assert.equal(status, 500, m);
    assert.match(error, why, m);
    assert.deepEqual(readdirSync(s.vault), [], m);
  }
  mode(null);
  assert.equal((await exp(app, { experiment: '2026-11-29' }))[0], 200, 'control');
});
