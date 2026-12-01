// The Skills Bench page's plug-in wiring (apps/skills-bench/app/ui/plugins.js, views-plugins.js and the guarded calls
// in shell.js) run as the browser runs it, in node:vm with a stub DOM: with no plug-in both slots stay hidden and
// empty; a plug-in that is off shows in Settings but never on Results; the toggle, Save and the two export buttons
// post the right bodies with the token and repaint from a fresh GET; text from a manifest is escaped; and nothing about
// plug-ins goes to storage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repo } from './helpers.mjs';
import { page, scripts } from './fixtures/skills-bench/app/ui-page.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';

const read = readExperiment(repo('tests', 'fixtures', 'skills-bench', 'engine', 'runs', '2026-11-29'));
const SUMMARY = summarizeExperiment(read);
const XSS = '<img src=x onerror=alert(1)>';
const VAULT = '/path/to/vault';
const RESULT = '#/results/2026-11-29/tdd/parse-dates';

/** A plug-in entry as GET /api/plugins lists it. */
const plugin = (patch = {}) => ({
  name: 'demo-export', title: 'Demo export', version: '1.0.0', description: 'A test exporter.', enabled: false, loaded: false, problem: null,
  settings: [{ id: 'vault', type: 'folder', label: 'Vault folder', help: 'Where it goes.', value: null }],
  panel: { title: 'Demo', text: 'Exports to the demo folder.' }, export: { label: 'Export to demo', scopes: ['experiment', 'task'] }, ...patch,
});

/** The fake API: the fixture experiment, and plug-ins from state.plugins; every POST to a plug-in is kept in state.posts. */
function fakeApi(state) {
  return (method, path, body) => {
    const parts = path.split('?')[0].split('/').slice(2).map(decodeURIComponent);
    if (parts[0] === 'session') return { token: 't0', runsDir: '/runs', recordedModel: 'm', apiKeySet: false, env: { apiKey: false, oauthToken: false }, limits: { nMin: 1, nMax: 20, chatHardStopMicros: 200000, chatTimeoutSec: 120, questionMax: 2000 } };
    if (parts[0] === 'jobs') return [];
    if (parts[0] === 'skills') return { skills: [], problems: [] };
    if (parts[0] === 'experiments' && parts.length === 1) return { experiments: state.experiments ?? [{ id: '2026-11-29', kind: 'engine', startedAt: '2026-11-29T09:00:00Z', skills: ['bug-fix', 'tdd'], running: false, stopped: false, readError: null, problems: [] }] };
    if (parts[0] === 'experiments' && parts.length === 2) return state.detailFails ? { status: 500, json: { error: 'broken' } } : { id: parts[1], kind: 'engine', notes: [], running: false, stopped: false, summary: SUMMARY, problems: [] };
    if (parts[0] === 'experiments' && parts[5] === 'runs') return { runs: [] };
    if (parts[0] === 'plugins' && parts.length === 1) { state.gets = (state.gets ?? 0) + 1; return { dir: '/p', stateFile: '/s', problems: [], plugins: state.plugins }; }
    if (parts[0] === 'plugins' && method === 'POST') {
      (state.posts ??= []).push({ path, body });
      if (state.refuse) return { status: 409, json: { error: state.refuse } };
      if (parts[2] === 'export') return { folder: `${VAULT}/skills-bench`, files: ['a.md', 'b.md'], skipped: [] };
      if (parts[2] === 'enabled') state.plugins = state.plugins.map((p) => (p.name === parts[1] ? { ...p, enabled: body.enabled, loaded: body.enabled || p.loaded } : p));
      return state.plugins.find((p) => p.name === parts[1]);
    }
    return { status: 404, json: { error: 'not found' } };
  };
}

test('index.html loads views-plugins.js after views-history.js and plugins.js after shell-run.js, both before shell.js', () => {
  const s = scripts();
  assert.ok(s.indexOf('views-plugins.js') > s.indexOf('views-history.js'));
  assert.ok(s.indexOf('plugins.js') > s.indexOf('shell-run.js'));
  assert.ok(s.indexOf('plugins.js') < s.indexOf('shell.js') && s.indexOf('views-plugins.js') < s.indexOf('shell.js'));
});

test('with no plug-in listed, both slots stay hidden and empty on Settings and Results', async () => {
  const state = { plugins: [] };
  const p = await page(fakeApi(state));
  for (const r of ['#/settings', RESULT, '#/settings']) {
    await p.go(r);
    assert.equal(p.$('plugins-settings').hidden, true, r);
    assert.equal(p.$('plugins-list').innerHTML, '', r);
    assert.equal(p.$('plugin-panels').hidden, true, r);
    assert.equal(p.$('plugin-panels').innerHTML, '', r);
  }
  assert.ok(state.gets >= 2, 'control: the list was asked for');
});

test('one plug-in off: Settings shows it with its toggle and no fields; the panel stays hidden on Results', async () => {
  const state = { plugins: [plugin()] };
  const p = await page(fakeApi(state));
  await p.go('#/settings');
  assert.equal(p.$('plugins-settings').hidden, false);
  const h = p.$('plugins-list').innerHTML;
  assert.match(h, /Demo export/);
  assert.match(h, /<button type="button" class="switch" data-plugin-toggle="demo-export" aria-pressed="false"/);
  assert.doesNotMatch(h, /<input/, 'no field while off');
  await p.go(RESULT);
  assert.equal(p.$('plugin-panels').hidden, true);
  assert.equal(p.$('plugin-panels').innerHTML, '');
});

test('the toggle posts { enabled } with the token, then repaints from a fresh GET and says so', async () => {
  const state = { plugins: [plugin()] };
  const p = await page(fakeApi(state));
  await p.go('#/settings');
  const gets = state.gets;
  await p.click('plugins-list', { 'data-plugin-toggle': 'demo-export' });
  assert.deepEqual(state.posts, [{ path: '/api/plugins/demo-export/enabled', body: { enabled: true } }]);
  const post = p.calls.find((c) => c.method === 'POST');
  assert.equal(post.headers['X-Bench-Token'], 't0');
  assert.ok(state.gets > gets, 'a fresh GET after the answer');
  assert.match(p.$('plugins-list').innerHTML, /aria-pressed="true"/);
  assert.match(p.$('plugins-list').innerHTML, /<input type="text" id="plugin-demo-export-vault"/, 'fields once on');
  assert.match(p.$('plugins-note').textContent, /on/);
  state.refuse = 'plugin: server module: broken';
  await p.click('plugins-list', { 'data-plugin-toggle': 'demo-export' });
  assert.match(p.$('plugins-note').textContent, /^Refused: plugin: server module: broken/);
});

test('Save posts the settings; an empty field clears its value', async () => {
  const state = { plugins: [plugin({ enabled: true, loaded: true })] };
  const p = await page(fakeApi(state));
  await p.go('#/settings');
  p.$('plugin-demo-export-vault').value = ` ${VAULT} `;
  await p.click('plugins-list', { 'data-plugin-save': 'demo-export' });
  p.$('plugin-demo-export-vault').value = '';
  await p.click('plugins-list', { 'data-plugin-save': 'demo-export' });
  assert.deepEqual(state.posts.map((x) => x.body), [{ settings: { vault: VAULT } }, { settings: { vault: null } }]);
  assert.equal(state.posts[0].path, '/api/plugins/demo-export/settings');
  assert.ok(p.calls.filter((c) => c.method === 'POST').every((c) => c.headers['X-Bench-Token'] === 't0'));
});

test('on and loaded: the Results panel has two buttons, each posting its scope; it hides with no result or an error', async () => {
  const state = { plugins: [plugin({ enabled: true, loaded: true }), plugin({ name: 'second', title: 'Second', enabled: false })] };
  const p = await page(fakeApi(state));
  await p.go(RESULT);
  const el = p.$('plugin-panels');
  assert.equal(el.hidden, false);
  const buttons = [...el.innerHTML.matchAll(/<button [^>]*data-plugin-export="([^"]+)" data-scope="(\w+)"[^>]*>([^<]*)</g)].map((m) => m.slice(1));
  assert.deepEqual(buttons, [['demo-export', 'task', 'Export to demo&#58; this task'], ['demo-export', 'experiment', 'Export to demo&#58; the whole experiment']]);
  assert.doesNotMatch(el.innerHTML, /Second/, 'a plug-in that is off has no panel');
  await p.click('plugin-panels', { 'data-plugin-export': 'demo-export', 'data-scope': 'task' });
  await p.click('plugin-panels', { 'data-plugin-export': 'demo-export', 'data-scope': 'experiment' });
  assert.deepEqual(state.posts, [
    { path: '/api/plugins/demo-export/export', body: { experiment: '2026-11-29', skill: 'tdd', task: 'parse-dates' } },
    { path: '/api/plugins/demo-export/export', body: { experiment: '2026-11-29' } },
  ]);
  assert.match(el.innerHTML, /Wrote 2 files/);
  state.experiments = [];
  await p.go('#/results');
  assert.equal(el.hidden, true, 'no result open');
  state.experiments = undefined;
  await p.go(RESULT);
  assert.equal(el.hidden, false, 'control: shown again');
  state.detailFails = true;
  await p.go('#/results/2026-11-30/tdd/parse-dates');
  assert.equal(el.hidden, true, 'an error hides the panel of the experiment before');
});

test('a title, description, problem, label and panel text with markup are escaped', async () => {
  const state = { plugins: [plugin({ title: XSS, description: XSS, problem: XSS, enabled: true, loaded: true, panel: { title: XSS, text: XSS }, export: { label: XSS, scopes: ['task'] } })] };
  const p = await page(fakeApi(state));
  await p.go('#/settings');
  const s = p.$('plugins-list').innerHTML;
  assert.match(s, /&lt;img src&#61;x onerror&#61;alert&#40;1&#41;&gt;/, 'control: the text is there, escaped');
  state.plugins[0].problem = null;
  await p.go('#/settings');
  await p.go(RESULT);
  const h = p.$('plugin-panels').innerHTML;
  assert.match(h, /&lt;img/, 'control: the panel was drawn');
  for (const html of [s, h]) {
    assert.doesNotMatch(html, /<img/i);
    assert.doesNotMatch(html, /onerror=/i);
  }
});

test('a setting value with markup is escaped inside its field', async () => {
  const value = '"><img src=x onerror=1>';
  const state = { plugins: [plugin({ enabled: true, loaded: true, settings: [{ id: 'vault', type: 'folder', label: 'Vault folder', help: '', value }] })] };
  const p = await page(fakeApi(state));
  await p.go('#/settings');
  const h = p.$('plugins-list').innerHTML;
  assert.match(h, /<input type="text" id="plugin-demo-export-vault" value="&quot;&gt;&lt;img src&#61;x onerror&#61;1&gt;"/, 'control: the field holds the value');
  assert.doesNotMatch(h, /<img/i);
  assert.doesNotMatch(h, /onerror=/i);
});

test('a broken manifest: the toggle is disabled and the problem shown; nothing about plug-ins goes to storage', async () => {
  const state = { plugins: [plugin(), plugin({ name: 'broken', title: null, version: null, description: null, problem: 'manifest.json: name: must equal the folder name', settings: [], panel: null, export: null })] };
  const p = await page(fakeApi(state));
  await p.go('#/settings');
  const h = p.$('plugins-list').innerHTML;
  assert.match(h, /data-plugin-toggle="broken" aria-pressed="false"[^>]*disabled/);
  assert.match(h, /manifest\.json&#58; name&#58; must equal the folder name/);
  await p.click('plugins-list', { 'data-plugin-toggle': 'demo-export' });
  p.$('plugin-demo-export-vault').value = VAULT;
  await p.click('plugins-list', { 'data-plugin-save': 'demo-export' });
  await p.go(RESULT);
  await p.click('plugin-panels', { 'data-plugin-export': 'demo-export', 'data-scope': 'task' });
  assert.equal(state.posts.length, 3, 'control: the page did post');
  p.U.saveSettings({ model: 'm-1' });
  assert.ok(p.store.size > 0, 'control: settings are stored');
  for (const [k, v] of p.store) assert.ok(!/plugin|demo-export|vault/i.test(k + v), `${k} = ${v}`);
});
