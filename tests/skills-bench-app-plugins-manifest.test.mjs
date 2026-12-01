// The Skills Bench plug-in manifest and state file (apps/skills-bench/app/server/plugins.mjs): one table of manifest
// rules, each case a broken copy of a good manifest with the field its problem must name, plus links in the plug-ins
// folder; and the state file: entries for absent plug-ins kept, an unreadable file listed in problems with every
// plug-in off, mode 0600, and a write through a temp file and a rename.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './helpers.mjs';
import { discover, readState, writeState, loadPlugins, listing, saveState } from '../apps/skills-bench/app/server/plugins.mjs';
import { writePlugin, manifestOf } from './fixtures/skills-bench/app/plugin-helpers.mjs';

const settingOf = (id, patch = {}) => ({ id, type: 'folder', label: 'Folder', help: '', ...patch });
const CASES = [
  ['format', (m) => ({ ...m, format: 'skills-bench-plugin/2' })],
  ['name', (m) => ({ ...m, name: 'other' })],
  ['title', (m) => ({ ...m, title: '' })],
  ['title', (m) => ({ ...m, title: 'x'.repeat(61) })],
  ['title', (m) => ({ ...m, title: 'a\nb' })],
  ['description', (m) => ({ ...m, description: 'x'.repeat(401) })],
  ['description', (m) => ({ ...m, description: 'tab\there' })],
  ['version', (m) => ({ ...m, version: '1.0' })],
  ['version', (m) => ({ ...m, version: 'v1.0.0' })],
  ['server', (m) => ({ ...m, server: '../server.mjs' })],
  ['server', (m) => ({ ...m, server: 'Server.mjs' })],
  ['server', (m) => ({ ...m, server: 'server.js' })],
  ['server', (m) => ({ ...m, server: 'missing.mjs' })],
  ['settings', (m) => ({ ...m, settings: Array.from({ length: 11 }, (_, i) => settingOf(`f${i}`)) })],
  ['settings', (m) => ({ ...m, settings: {} })],
  ['settings[1].id', (m) => ({ ...m, settings: [settingOf('vault'), settingOf('vault')] })],
  ['settings[0].id', (m) => ({ ...m, settings: [settingOf('Vault')] })],
  ['settings[0].id', (m) => ({ ...m, settings: [settingOf('x'.repeat(33))] })],
  ['settings[0].type', (m) => ({ ...m, settings: [settingOf('vault', { type: 'text' })] })],
  ['settings[0].label', (m) => ({ ...m, settings: [settingOf('vault', { label: '' })] })],
  ['settings[0].help', (m) => ({ ...m, settings: [settingOf('vault', { help: 'x'.repeat(301) })] })],
  ['settings[0].extra', (m) => ({ ...m, settings: [settingOf('vault', { extra: 1 })] })],
  ['panel.title', (m) => ({ ...m, panel: { title: '', text: '' } })],
  ['panel.text', (m) => ({ ...m, panel: { title: 'P', text: 'x'.repeat(501) } })],
  ['panel.extra', (m) => ({ ...m, panel: { title: 'P', text: '', extra: 1 } })],
  ['export.target', (m) => ({ ...m, export: { ...m.export, target: 'other' } })],
  ['export.scopes', (m) => ({ ...m, export: { ...m.export, scopes: [] } })],
  ['export.scopes', (m) => ({ ...m, export: { ...m.export, scopes: ['task', 'task'] } })],
  ['export.scopes', (m) => ({ ...m, export: { ...m.export, scopes: ['run'] } })],
  ['export.folder', (m) => ({ ...m, export: { ...m.export, folder: '../up' } })],
  ['export.label', (m) => ({ ...m, export: { ...m.export, label: 'a\u0007b' } })],
  ['extra', (m) => ({ ...m, extra: true })],
  ['title', (m) => { const { title, ...rest } = m; return rest; }],
];

test('each manifest rule: a broken copy is listed with a problem that names its field; control: the good one passes', () => {
  const dir = tempDir('plugin-manifest-');
  writePlugin(dir, 'good', manifestOf('good'));
  CASES.forEach(([field, patch], i) => writePlugin(dir, `case-${i}`, patch(manifestOf(`case-${i}`))));
  const { found, problems } = discover(dir);
  assert.deepEqual(problems, []);
  const byName = new Map(found.map((f) => [f.name, f]));
  assert.equal(byName.get('good').problem, null);
  assert.equal(byName.get('good').manifest.export.folder, 'skills-bench');
  CASES.forEach(([field], i) => {
    const f = byName.get(`case-${i}`);
    assert.equal(f.manifest, null, `case ${i} (${field}) passed`);
    assert.ok(f.problem.startsWith(`manifest.json: ${field}: `), `case ${i}: ${f.problem}`);
  });
});

test('the manifest file: over 16 KB, not JSON, not an object, a link; the server module a link; a link entry', () => {
  const dir = tempDir('plugin-manifest-');
  writePlugin(dir, 'big', manifestOf('big', { description: 'x'.repeat(300), settings: [settingOf('vault', { help: 'y'.repeat(16 * 1024) })] }));
  writePlugin(dir, 'not-json', '{ nope');
  writePlugin(dir, 'array', '[]');
  const real = writePlugin(dir, 'real-one', manifestOf('real-one'));
  mkdirSync(join(dir, 'linked-manifest'));
  symlinkSync(join(real, 'manifest.json'), join(dir, 'linked-manifest', 'manifest.json'));
  writePlugin(dir, 'linked-server', manifestOf('linked-server'), null);
  symlinkSync(join(real, 'server.mjs'), join(dir, 'linked-server', 'server.mjs'));
  symlinkSync(real, join(dir, 'link-entry'));
  const { found, problems } = discover(dir);
  const p = Object.fromEntries(found.map((f) => [f.name, f.problem]));
  assert.match(p.big, /^manifest\.json: file: is over 16384 bytes/);
  assert.match(p['not-json'], /^manifest\.json: file: is not JSON/);
  assert.match(p.array, /^manifest\.json: file: must be a JSON object/);
  assert.match(p['linked-manifest'], /^manifest\.json: file: must be a plain file, not a link/);
  assert.match(p['linked-server'], /^manifest\.json: server: must be a plain file, not a link/);
  assert.equal(p['real-one'], null, 'control');
  assert.deepEqual(problems, ['"link-entry": is a link, which is never followed']);
});

test('the state file: absent plug-ins kept, written whole through a temp file and a rename, mode 0600', async () => {
  const dir = tempDir('plugin-state-');
  const plugins = join(dir, 'plugins');
  writePlugin(plugins, 'here', manifestOf('here'));
  const file = join(dir, 'state.json');
  writeFileSync(file, JSON.stringify({ format: 'skills-bench-plugins-state/1', plugins: { gone: { enabled: true, settings: { vault: '/path/to/vault' } } } }));
  const reg = await loadPlugins({ dir: plugins, stateFile: file });
  assert.deepEqual(listing(reg).problems, []);
  const before = statSync(file).ino;
  saveState(reg, 'here', (st) => ({ ...st, enabled: true }));
  const st = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(st.plugins.gone, { enabled: true, settings: { vault: '/path/to/vault' } }, 'an absent plug-in is kept');
  assert.equal(st.plugins.here.enabled, true);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.notEqual(statSync(file).ino, before, 'a new file renamed over the old one');
  assert.deepEqual(readdirSync(dir).sort(), ['plugins', 'state.json'], 'no temp file left');
});

test('an unreadable state file: every plug-in off, the problem in GET problems, and the next write replaces it', async () => {
  const dir = tempDir('plugin-state-');
  const plugins = join(dir, 'plugins');
  writePlugin(plugins, 'here', manifestOf('here'));
  const file = join(dir, 'state.json');
  for (const text of ['{ broken', JSON.stringify({ format: 'other', plugins: {} }), JSON.stringify({ format: 'skills-bench-plugins-state/1', plugins: { here: { enabled: 'yes', settings: {} } } })]) {
    writeFileSync(file, text);
    const reg = await loadPlugins({ dir: plugins, stateFile: file });
    const l = listing(reg);
    assert.equal(l.problems.length, 1, text);
    assert.match(l.problems[0], /^state file: .*every plug-in is off/);
    assert.equal(l.plugins[0].enabled, false);
    assert.equal(readState(file).problem, l.problems[0]);
  }
  const reg = await loadPlugins({ dir: plugins, stateFile: file });
  saveState(reg, 'here', (st) => ({ ...st, enabled: false }));
  assert.deepEqual(listing(reg).problems, []);
  assert.equal(readState(file).problem, null);
  assert.deepEqual(readState(file).plugins.get('here'), { enabled: false, settings: new Map() });
});

test('writeState keeps a name such as constructor as data, never as an Object key', () => {
  const file = join(tempDir('plugin-state-'), 'state.json');
  writeState(file, new Map([['constructor', { enabled: true, settings: new Map([['toString', '/path/to/vault']]) }]]));
  const back = readState(file);
  assert.equal(back.problem, null);
  assert.equal(back.plugins.get('constructor').settings.get('toString'), '/path/to/vault');
  assert.equal(new Map().get('constructor'), undefined);
});
