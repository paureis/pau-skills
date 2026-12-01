// The Skills Bench app UI's shell (apps/skills-bench/app/ui/shell.js, shell-run.js, api.js) run as the browser runs
// it: every classic script in one node:vm context with a small stub DOM, a fake fetch that answers from the 2026-11-29
// fixture and a fake EventSource. The inspector shows on Results only; a job's stream is closed on end; the API key
// goes to the server, is cleared from its field and is never stored; an experiment id from the route is escaped; and
// the rail's experiments reload when a job ends with an experiment, or Results opens one the rail lacks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { repo } from './helpers.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';

const UI = repo('apps', 'skills-bench', 'app', 'ui');
const SCRIPTS = ['format.js', 'runtime.js', 'api.js', 'views-skills.js', 'views-results.js', 'views-history.js', 'shell-run.js', 'shell.js'];
const XSS = '<img src=x onerror=alert(1)>';
const read = readExperiment(repo('tests', 'fixtures', 'skills-bench', 'engine', 'runs', '2026-11-29'));
const SUMMARY = summarizeExperiment(read);
const entry = (id) => ({ id, kind: 'engine', startedAt: '2026-11-29T09:00:00Z', skills: ['bug-fix', 'tdd'], running: false, stopped: false, readError: null, problems: [] });

/** A stub element: attributes, hidden, innerHTML, value, listeners; queries find nothing. */
function element(id) {
  const listeners = {};
  const classes = new Set();
  return {
    id, attrs: {}, hidden: false, innerHTML: '', textContent: '', value: '', open: false, listeners,
    classList: { toggle: (c, on) => { if (on ?? !classes.has(c)) classes.add(c); else classes.delete(c); return classes.has(c); }, contains: (c) => classes.has(c) },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(t, f) { (listeners[t] ||= []).push(f); }, focus() {}, appendChild(n) { this.textContent += n.text; },
    querySelector: () => null, querySelectorAll: () => [], closest: () => null, showModal() { this.open = true; }, close() { this.open = false; },
  };
}

/** The page: every script loaded and started. api(method, path, body) answers fetch; returns { window, document, $, calls, store, streams, go, settle }. */
async function page(api) {
  const byId = new Map();
  const bySel = new Map();
  const $ = (id) => { if (!byId.has(id)) byId.set(id, element(id)); return byId.get(id); };
  const sections = ['skills', 'run', 'results', 'history', 'settings'].map((s) => { const el = element(`screen-${s}`); el.attrs['data-screen'] = s; return el; });
  const docListeners = {};
  const document = {
    readyState: 'complete', documentElement: element('html'), fullscreenElement: null,
    getElementById: $,
    querySelector: (sel) => { const m = /^main \[data-screen="(\w+)"\]$/.exec(sel); if (m) return sections.find((s) => s.attrs['data-screen'] === m[1]); if (!bySel.has(sel)) bySel.set(sel, element(sel)); return bySel.get(sel); },
    querySelectorAll: (sel) => (sel === 'main [data-screen]' ? sections : []),
    addEventListener: (t, f) => { (docListeners[t] ||= []).push(f); },
    createTextNode: (text) => ({ text }),
  };
  const store = new Map();
  const winListeners = {};
  const calls = [];
  const streams = [];
  class EventSource {
    constructor(url) { this.url = url; this.readyState = 1; this.closed = false; this.listeners = {}; streams.push(this); }
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
    emit(t, data) { for (const f of this.listeners[t] || []) f({ data: JSON.stringify(data) }); }
    close() { this.closed = true; this.readyState = 2; }
  }
  const fetch = async (path, init = {}) => {
    const method = init.method || 'GET';
    calls.push({ method, path, body: init.body ?? null, headers: init.headers });
    const out = api(method, path, init.body ? JSON.parse(init.body) : null);
    const status = out === null ? 204 : out?.status ?? 200;
    const text = out === null ? '' : JSON.stringify(out?.json ?? out);
    return { ok: status < 400, status, text: async () => text, headers: { get: () => null } };
  };
  const window = {
    location: { hash: '' }, localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener: (t, f) => { (winListeners[t] ||= []).push(f); },
  };
  const ctx = vm.createContext({ window, document, fetch, EventSource, CSS: { escape: (s) => s }, setTimeout, clearTimeout, console });
  for (const f of SCRIPTS) vm.runInContext(readFileSync(join(UI, f), 'utf8'), ctx, { filename: f });
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 5)); };
  const go = async (hash) => { window.location.hash = hash; for (const f of winListeners.hashchange || []) f(); await settle(); };
  await settle();
  return { window, document, $, calls, store, streams, go, settle, U: window.Bench };
}

/** The fake API of the fixture: list and jobs can be swapped by the test; ids it does not know are still answered. */
function fixtureApi(state) {
  return (method, path, body) => {
    const parts = path.split('?')[0].split('/').slice(2).map(decodeURIComponent);
    if (parts[0] === 'session') return { token: 't0', runsDir: '/runs', recordedModel: 'm', apiKeySet: false, env: { apiKey: false, oauthToken: false }, limits: { nMin: 1, nMax: 20, chatHardStopMicros: 200000, chatTimeoutSec: 120, questionMax: 2000 } };
    if (parts[0] === 'jobs' && parts.length === 1) return state.jobs;
    if (parts[0] === 'experiments' && parts.length === 1) return { experiments: state.list };
    if (parts[0] === 'experiments' && parts.length === 2) return { id: parts[1], kind: 'engine', notes: [], running: false, stopped: false, summary: SUMMARY, problems: [] };
    if (parts[0] === 'experiments' && parts[5] === 'runs' && parts.length === 6) {
      return { runs: read.runs.filter((r) => r.skill === parts[3] && r.task === parts[4]).map((r) => ({ ...r, finalText: null, truncated: false, hasDiff: false, hasFiles: false })) };
    }
    if (parts[0] === 'skills') return { skills: [], problems: [] };
    if (parts[0] === 'key') { state.key = body; return null; }
    return { status: 404, json: { error: 'not found' } };
  };
}

test('the inspector shows on the Results screen only', async () => {
  const p = await page(fixtureApi({ list: [entry('2026-11-29')], jobs: [] }));
  const routes = ['#/skills', '#/results/2026-11-29/tdd/parse-dates', '#/history', '#/settings', '#/run', '#/chat/2026-11-29/tdd/parse-dates', '#/share/2026-11-29', '#/results/2026-11-29/tdd/parse-dates/changes'];
  const seen = [];
  for (const r of routes) {
    await p.go(r);
    seen.push([r.split('/')[1], p.$('inspector').hidden, p.$('shell').classList.contains('with-inspector')]);
  }
  assert.deepEqual(seen, [['skills', true, false], ['results', false, true], ['history', true, false], ['settings', true, false], ['run', true, false],
    ['chat', true, false], ['share', true, false], ['results', false, true]]);
  assert.match(p.$('inspector').innerHTML, /data-skill="tdd"/, 'control: the Results route drew the inspector');
});

test("a job's stream is closed on end, and its lines and end reach the page", async () => {
  const p = await page(fixtureApi({ list: [], jobs: [] }));
  const got = [];
  p.U.api.follow('0123456789abcdef', { open: () => got.push('open'), line: (l) => got.push(l.text), end: (d) => got.push(`end ${d.status}`) });
  const es = p.streams.at(-1);
  assert.equal(es.url, '/api/jobs/0123456789abcdef/events');
  es.emit('open', {});
  es.emit('line', { stream: 'out', text: 'Experiment 2026-12-01 in x:' });
  assert.equal(es.closed, false, 'control: open while lines come');
  es.emit('end', { exit: 0, status: 'done', experimentId: '2026-12-01' });
  assert.equal(es.closed, true, 'closed on end, so it never reconnects and replays');
  assert.deepEqual(got, ['open', 'Experiment 2026-12-01 in x:', 'end done']);
});

test('the API key goes to the server once, is cleared from its field, and no stored value holds it', async () => {
  const state = { list: [], jobs: [] };
  const p = await page(fixtureApi(state));
  await p.go('#/settings');
  const key = 'sk-test-placeholder-key-4821';
  p.$('api-key').value = key;
  for (const f of p.$('key-set').listeners.click) f({});
  assert.equal(p.$('api-key').value, '', 'cleared from the field at once');
  await p.settle();
  assert.deepEqual(state.key, { apiKey: key }, 'control: the key reached POST /api/key');
  const post = p.calls.find((c) => c.path === '/api/key');
  assert.equal(post.headers['X-Bench-Token'], 't0', 'with the session token');
  p.U.saveSettings({ model: 'm-1' });
  assert.ok(p.store.size > 0, 'control: settings are stored');
  for (const [k, v] of p.store) assert.ok(!v.includes(key) && !k.includes(key), `${k} holds the key`);
  assert.match(p.$('key-state').textContent, /A key is set/);
});

test('an experiment id from the route is escaped in the run page', async () => {
  const p = await page(fixtureApi({ list: [entry('2026-11-29')], jobs: [] }));
  await p.go(`#/history/${encodeURIComponent(XSS)}/run/tdd/parse-dates/with/1`);
  const h = p.$('history-body').innerHTML;
  assert.match(h, /Back to /, 'control: the run page was drawn');
  assert.doesNotMatch(h, /<img/i);
  assert.doesNotMatch(h, /onerror=/i);
});

test("the rail's experiments reload when a job ends with an experiment and when Results opens one the rail lacks", async () => {
  const state = { list: [entry('2026-11-29')], jobs: [] };
  const p = await page(fixtureApi(state));
  assert.match(p.$('rail-experiments').innerHTML, /2026-11-29/);
  state.list = [entry('2026-12-01'), entry('2026-11-29')];
  state.jobs = [{ id: '0123456789abcdef', skill: 'tdd', tasks: ['parse-dates'], n: 1, status: 'done', exit: 0, experimentId: '2026-12-01', lines: 3 }];
  await p.U.jobs.refresh();
  await p.settle();
  assert.match(p.$('rail-experiments').innerHTML, /2026-12-01/, 'a job that ended with an experiment reloads the rail');
  state.list = [entry('2026-12-02'), ...state.list];
  await p.go('#/results/2026-12-02/tdd/parse-dates');
  assert.match(p.$('rail-experiments').innerHTML, /2026-12-02/, 'Results of an experiment the rail lacks reloads it');
});

test('the line under the Results heading names the adapter of the experiment the summary gives', async () => {
  const api = fixtureApi({ list: [entry('2026-11-29')], jobs: [] });
  // A non-claude value, so a hard-coded 'claude' cannot pass.
  const codex = { ...SUMMARY, experiment: { ...SUMMARY.experiment, adapter: 'codex' } };
  const p = await page((method, path, body) => {
    const out = api(method, path, body);
    return out && out.summary ? { ...out, summary: codex } : out;
  });
  await p.go('#/results/2026-11-29/tdd/parse-dates');
  assert.match(p.$('results-sub').innerHTML, /2026-11-29 \/ tdd \/ parse-dates/, 'control: the line was drawn');
  assert.match(p.$('results-sub').innerHTML, /\. Adapter codex/);
});
