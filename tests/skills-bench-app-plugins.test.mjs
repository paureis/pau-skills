// The Skills Bench app's plug-ins (apps/skills-bench/app/server/plugins.mjs, plugin-api.mjs): with no plug-in the app
// answers as before; a plug-in that is off is never imported; a broken one is listed with its problem and the app
// keeps serving; the state file persists across starts and one inside the repository or in a missing folder is
// refused; names and setting ids such as constructor and toString never reach Object. Every request goes through
// node:http.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { pluginSandbox, startWith, start, get, send, json, PLUGINS, DEMO, pluginsCopy, writePlugin, manifestOf, enableDemo } from './fixtures/skills-bench/app/plugin-helpers.mjs';
import { parseArgs, USAGE, main } from '../apps/skills-bench/app.mjs';

// Read before any test imports a plug-in: ESM caches a module, so the first import is the only one counted.
const importsAtStart = globalThis.demoExport?.imports ?? 0;
const T = { timeout: 60000 };

test('a plug-in that is off is never imported: not at start, GET, settings or export; control: on, it is', T, async () => {
  assert.equal(importsAtStart, 0);
  const s = pluginSandbox();
  const app = await startWith(s);
  const entry = () => get(app, '/api/plugins').then((r) => json(r).plugins.find((p) => p.name === 'demo-export'));
  assert.equal((await entry()).loaded, false);
  assert.equal((await entry()).enabled, false);
  const set = await send(app, '/api/plugins/demo-export/settings', { settings: { vault: s.vault } });
  assert.equal(set.status, 409, set.body);
  const exp = await send(app, '/api/plugins/demo-export/export', { experiment: '2026-11-29' });
  assert.equal(exp.status, 409, exp.body);
  assert.equal(globalThis.demoExport, undefined, 'never imported while off');
  assert.equal((await entry()).loaded, false);
  const on = await send(app, '/api/plugins/demo-export/enabled', { enabled: true });
  assert.equal(on.status, 200, on.body);
  assert.equal(json(on).loaded, true);
  assert.equal(json(on).enabled, true);
  assert.equal(globalThis.demoExport.imports, 1, 'control: imported once it is on');
  assert.equal(globalThis.secondExport, undefined, 'the other exporter, still off, was not imported');
});

test('with an empty or missing plug-ins folder, GET /api/plugins is empty and the other routes answer as before', T, async () => {
  for (const which of ['empty', 'missing']) {
    const s = pluginSandbox();
    const dir = join(s.dir, 'no-plugins');
    if (which === 'empty') mkdirSync(dir);
    const app = await startWith(s, { plugins: dir });
    const r = await get(app, '/api/plugins');
    assert.equal(r.status, 200);
    const body = json(r);
    assert.deepEqual(body.plugins, [], which);
    assert.deepEqual(body.problems, [], which);
    assert.equal(body.dir, dir);
    assert.equal(body.stateFile, s.state);
    assert.equal((await get(app, '/api/session')).status, 200);
    assert.equal((await get(app, '/api/skills')).status, 200);
    assert.deepEqual(json(await get(app, '/api/experiments')).experiments.map((x) => x.id), ['2026-11-29']);
    assert.equal(existsSync(s.state), false, 'GET writes nothing');
  }
});

test('the list: broken plug-ins with their problems, a bad folder name and a link in problems, name order', T, async () => {
  const s = pluginSandbox();
  const dir = pluginsCopy(s, ['demo-export', 'broken-manifest', 'throws-on-import', 'second-export', 'Bad_Name']);
  symlinkSync(DEMO, join(dir, 'linked'));
  mkdirSync(join(dir, '.hidden'));
  writeFileSync(join(dir, 'notes.txt'), 'a plain file is skipped');
  const app = await startWith(s, { plugins: dir });
  const body = json(await get(app, '/api/plugins'));
  assert.deepEqual(body.plugins.map((p) => p.name), ['broken-manifest', 'demo-export', 'second-export', 'throws-on-import']);
  assert.equal(body.problems.length, 2, body.problems.join('\n'));
  assert.match(body.problems.join('\n'), /"Bad_Name": /);
  assert.match(body.problems.join('\n'), /"linked": .*link/);
  const broken = body.plugins[0];
  assert.match(broken.problem, /^manifest\.json: name: /);
  assert.deepEqual([broken.title, broken.version, broken.description, broken.panel, broken.export, broken.settings], [null, null, null, null, null, []]);
  const demo = body.plugins[1];
  assert.deepEqual(demo, {
    name: 'demo-export', title: 'Demo export', version: '1.0.0', description: demo.description, enabled: false, loaded: false, problem: null,
    settings: [{ id: 'vault', type: 'folder', label: 'Vault folder', help: 'Where the export folder goes.', value: null }],
    panel: { title: 'Demo', text: 'Exports to the demo folder.' }, export: { label: 'Export to demo', scopes: ['experiment', 'task'] },
  });
  const r = await send(app, '/api/plugins/broken-manifest/enabled', { enabled: true });
  assert.equal(r.status, 409);
  assert.match(json(r).error, /^plugin: manifest\.json: name: /);
  assert.equal(globalThis.brokenImported, undefined, 'a broken manifest is never imported');
});

test('a plug-in whose import throws: 409 on enable, state unchanged, app serving; on in the state file it still starts', T, async () => {
  const s = pluginSandbox();
  const app = await startWith(s);
  const r = await send(app, '/api/plugins/throws-on-import/enabled', { enabled: true });
  assert.equal(r.status, 409, r.body);
  assert.match(json(r).error, /^plugin: .*refused to load/);
  assert.equal(existsSync(s.state), false, 'the state is not written');
  assert.equal((await get(app, '/api/session')).status, 200);
  writeFileSync(s.state, JSON.stringify({ format: 'skills-bench-plugins-state/1', plugins: { 'throws-on-import': { enabled: true, settings: {} } } }));
  const again = await startWith(s);
  const p = json(await get(again, '/api/plugins')).plugins.find((x) => x.name === 'throws-on-import');
  assert.deepEqual([p.enabled, p.loaded], [true, false]);
  assert.match(p.problem, /refused to load/);
  assert.equal((await get(again, '/api/session')).status, 200);
});

test('the state persists across two starts on the same file; turning off writes it; the module is not called', T, async () => {
  const s = pluginSandbox();
  const one = await startWith(s);
  const { on, set } = await enableDemo(one, s.vault);
  assert.equal(on.status, 200, on.body);
  assert.equal(set.status, 200, set.body);
  const two = await startWith(s);
  const p = json(await get(two, '/api/plugins')).plugins.find((x) => x.name === 'demo-export');
  assert.deepEqual([p.enabled, p.loaded, p.settings[0].value], [true, true, s.vault]);
  const off = await send(two, '/api/plugins/demo-export/enabled', { enabled: false });
  assert.equal(off.status, 200);
  assert.equal(json(off).enabled, false);
  const st = JSON.parse(readFileSync(s.state, 'utf8'));
  assert.deepEqual(st, { format: 'skills-bench-plugins-state/1', plugins: { 'demo-export': { enabled: false, settings: { vault: s.vault } } } });
  const calls = globalThis.demoExport.calls.length;
  const exp = await send(two, '/api/plugins/demo-export/export', { experiment: '2026-11-29' });
  assert.equal(exp.status, 409);
  assert.equal(globalThis.demoExport.calls.length, calls);
});

test('a state file inside the repository is refused at start (exit 1), as the runs folder is', T, async () => {
  const s = pluginSandbox();
  const inside = repo('apps', 'skills-bench', 'plugins-state-test.json');
  await assert.rejects(startWith(s, { pluginsState: inside }), /inside the repository/);
  const errs = [];
  const code = await main(['--port', '0', '--runs', s.runs, '--plugins', PLUGINS, '--plugins-state', inside], () => {}, (x) => errs.push(x));
  assert.equal(code, 1);
  assert.match(errs.join(''), /^refused: .*inside the repository/);
  assert.equal(existsSync(inside), false);
});

test('a state file whose folder does not exist is refused at start (exit 1); the default folder, runs, is made', T, async () => {
  const s = pluginSandbox();
  const lost = join(s.dir, 'no-such-folder', 'state.json');
  await assert.rejects(startWith(s, { pluginsState: lost }), /folder .* does not exist/);
  const errs = [];
  const code = await main(['--port', '0', '--runs', s.runs, '--plugins', PLUGINS, '--plugins-state', lost], () => {}, (x) => errs.push(x));
  assert.equal(code, 1);
  assert.match(errs.join(''), /^refused: .*does not exist/);
  assert.equal(existsSync(join(s.dir, 'no-such-folder')), false, 'nothing is made for it');
  const fresh = pluginSandbox();
  fresh.runs = join(fresh.dir, 'new-runs');
  const app = await start(fresh, { plugins: PLUGINS });
  assert.equal(json(await get(app, '/api/plugins')).stateFile, join(fresh.runs, '.skills-bench-plugins.json'), 'control: the default in a new runs folder');
});

test('the flags: --plugins and --plugins-state add a key only when given', () => {
  assert.deepEqual(parseArgs(['--runs', 'r']), { passEnv: [], runs: 'r' });
  assert.deepEqual(parseArgs(['--plugins', 'p', '--plugins-state', 'f']), { passEnv: [], plugins: 'p', pluginsState: 'f' });
  assert.throws(() => parseArgs(['--plugins']), /--plugins needs a value/);
  assert.match(USAGE, /--plugins <dir>\] \[--plugins-state <file>\]/);
});

test('a plug-in named constructor with a setting toString: the state holds them and nothing lands on Object', T, async () => {
  const s = pluginSandbox();
  const dir = join(s.dir, 'odd');
  writePlugin(dir, 'constructor', manifestOf('constructor', {
    settings: [{ id: 'toString', type: 'folder', label: 'Folder', help: '' }],
    export: { label: 'Export', scopes: ['experiment'], target: 'toString', folder: 'out' },
  }));
  const app = await startWith(s, { plugins: dir });
  assert.equal((await send(app, '/api/plugins/constructor/enabled', { enabled: true })).status, 200);
  const r = await send(app, '/api/plugins/constructor/settings', { settings: { toString: s.vault } });
  assert.equal(r.status, 200, r.body);
  assert.equal(json(r).settings[0].value, s.vault);
  const und = await send(app, '/api/plugins/constructor/settings', { settings: { valueOf: s.vault } });
  assert.equal(und.status, 400, 'an inherited name is not a declared setting');
  const st = JSON.parse(readFileSync(s.state, 'utf8'));
  assert.equal(st.plugins.constructor.settings.toString, s.vault);
  assert.equal(({}).constructor, Object);
  assert.equal(typeof Object.prototype.toString, 'function');
  assert.equal(Object.prototype.toString.call([]), '[object Array]');
  const again = await startWith(s, { plugins: dir });
  assert.equal(json(await get(again, '/api/plugins')).plugins[0].settings[0].value, s.vault);
  const other = await startWith(s);
  const none = await send(other, '/api/plugins/constructor/enabled', { enabled: true });
  assert.equal(none.status, 404, 'where there is no such plug-in, a name that is an Object key is unknown');
  assert.equal((await send(app, '/api/plugins/__proto__/enabled', { enabled: true })).status, 400);
  assert.equal((await send(app, '/api/plugins/toString/enabled', { enabled: true })).status, 400, 'not a name');
});

test('the routes: 405 for a wrong method, 404 for an unknown action, 400 for unknown body keys', T, async () => {
  const s = pluginSandbox();
  const app = await start(s, { plugins: PLUGINS, pluginsState: s.state });
  assert.equal((await send(app, '/api/plugins', {})).status, 405);
  assert.equal((await get(app, '/api/plugins/demo-export/enabled')).status, 405);
  assert.equal((await send(app, '/api/plugins/demo-export/other', {})).status, 404);
  const extra = await send(app, '/api/plugins/demo-export/enabled', { enabled: true, owner: 'x' });
  assert.equal(extra.status, 400);
  assert.match(json(extra).error, /owner/);
  assert.equal((await send(app, '/api/plugins/demo-export/enabled', { enabled: 'yes' })).status, 400);
  assert.equal((await send(app, '/api/plugins/demo-export/enabled', {})).status, 400);
  assert.equal(existsSync(s.state), false);
});
