// The Skills Bench app page in node:vm for the UI tests: every classic script that index.html loads, in its order, in
// one context with a small stub DOM, a fake fetch that answers from a function and a fake EventSource. Elements are
// made on first use; the two plug-in slots start hidden as in index.html. click(id, attrs) sends a click whose target
// answers closest('[attr]') for the attributes given, as event delegation needs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { repo } from '../../../helpers.mjs';

export const UI = repo('apps', 'skills-bench', 'app', 'ui');
/** The script files of index.html, in order. */
export const scripts = () => [...readFileSync(join(UI, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
const STARTS_HIDDEN = new Set(['plugins-settings', 'plugin-panels', 'inspector', 'chat']);

function element(id) {
  const listeners = {};
  const classes = new Set();
  return {
    id, attrs: {}, hidden: STARTS_HIDDEN.has(id), innerHTML: '', textContent: '', value: '', open: false, disabled: false, listeners, style: {},
    classList: { toggle: (c, on) => { if (on ?? !classes.has(c)) classes.add(c); else classes.delete(c); return classes.has(c); }, contains: (c) => classes.has(c), add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(t, f) { (listeners[t] ||= []).push(f); }, focus() {}, appendChild(n) { this.textContent += n.text; },
    querySelector: () => null, querySelectorAll: () => [], closest: () => null, showModal() { this.open = true; }, close() { this.open = false; },
  };
}

/** The page with every script loaded and started: { window, $, calls, store, go, settle, click, U }. */
export async function page(api) {
  const byId = new Map();
  const bySel = new Map();
  const $ = (id) => { if (!byId.has(id)) byId.set(id, element(id)); return byId.get(id); };
  const sections = ['skills', 'run', 'results', 'history', 'settings'].map((s) => { const el = element(`screen-${s}`); el.attrs['data-screen'] = s; el.hidden = true; return el; });
  const docListeners = {};
  const document = {
    readyState: 'complete', documentElement: element('html'), fullscreenElement: null, getElementById: $,
    querySelector: (sel) => { const m = /^main \[data-screen="(\w+)"\]$/.exec(sel); if (m) return sections.find((s) => s.attrs['data-screen'] === m[1]); if (!bySel.has(sel)) bySel.set(sel, element(sel)); return bySel.get(sel); },
    querySelectorAll: (sel) => (sel === 'main [data-screen]' ? sections : []),
    addEventListener: (t, f) => { (docListeners[t] ||= []).push(f); },
    createTextNode: (text) => ({ text }),
  };
  const store = new Map();
  const winListeners = {};
  const calls = [];
  class EventSource {
    constructor(url) { this.url = url; this.listeners = {}; }
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
    close() {}
  }
  const fetch = async (path, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body, headers: init.headers });
    const out = api(method, path, body);
    const status = out === null ? 204 : out?.status ?? 200;
    const text = out === null ? '' : JSON.stringify(out?.json ?? out);
    return { ok: status < 400, status, text: async () => text, headers: { get: () => null } };
  };
  const window = {
    location: { hash: '' }, localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener: (t, f) => { (winListeners[t] ||= []).push(f); },
  };
  const ctx = vm.createContext({ window, document, fetch, EventSource, CSS: { escape: (s) => s }, setTimeout, clearTimeout, console });
  for (const f of scripts()) vm.runInContext(readFileSync(join(UI, f), 'utf8'), ctx, { filename: f });
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 5)); };
  const go = async (hash) => { window.location.hash = hash; for (const f of winListeners.hashchange || []) f(); await settle(); };
  const click = async (id, attrs) => {
    const target = { closest: (sel) => { const m = /^\[([\w-]+)\]$/.exec(sel); return m && Object.hasOwn(attrs, m[1]) ? { getAttribute: (k) => attrs[k] ?? null } : null; } };
    for (const f of $(id).listeners.click || []) f({ target, preventDefault() {} });
    await settle();
  };
  await settle();
  return { window, document, $, calls, store, go, settle, click, sections, U: window.Bench };
}
