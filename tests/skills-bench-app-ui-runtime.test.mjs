// The Skills Bench app UI's runtime (apps/skills-bench/app/ui/runtime.js) in a bare context with a stand-in DOM: the
// theme follows the system until a pick, the layout (normal, compact, full) applies and persists, and both still work
// when localStorage throws; the full-screen toggle never throws when the Fullscreen API throws or rejects, and the
// layout changes all the same; applying a kept layout on load never calls the Fullscreen API; routes decode each part.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { repo } from './helpers.mjs';

const UI = repo('apps', 'skills-bench', 'app', 'ui');

/** A stand-in element: attributes only. */
function element(attrs = {}) {
  return { attrs: { ...attrs }, setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; } };
}

/**
 * format.js and runtime.js in a fresh context with a stand-in window and document. o: { storage: 'ok'|'throws',
 * dark: bool, fullscreen: (root) => any }. Returns { U, root, buttons, store, calls }.
 */
function load(o = {}) {
  const store = new Map();
  const calls = { full: 0 };
  const localStorage = o.storage === 'throws'
    ? { getItem() { throw new Error('SecurityError: storage is refused'); }, setItem() { throw new Error('SecurityError: storage is refused'); } }
    : { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const root = element();
  if (o.fullscreen) root.requestFullscreen = () => { calls.full += 1; return o.fullscreen(); };
  const buttons = { theme: element(), compact: element(), full: element() };
  const document = {
    documentElement: root,
    fullscreenElement: null,
    querySelectorAll: (sel) => {
      const m = /data-action="([a-z-]+)"/.exec(sel);
      return m && buttons[m[1]] ? [buttons[m[1]]] : [];
    },
    addEventListener() {},
  };
  const window = { localStorage, matchMedia: (q) => ({ matches: !!o.dark && q.includes('dark'), addEventListener() {} }), location: { hash: '' } };
  const ctx = vm.createContext({ window, document });
  for (const f of ['format.js', 'runtime.js']) vm.runInContext(readFileSync(`${UI}/${f}`, 'utf8'), ctx, { filename: f });
  return { U: window.Bench, root, buttons, store, calls, window };
}

test('the theme follows the system until a person picks one, and the pick is kept', () => {
  const sys = load({ dark: true });
  sys.U.applyTheme();
  assert.equal(sys.root.attrs['data-theme'], 'dark');
  assert.equal(sys.buttons.theme.attrs['aria-pressed'], 'true');
  sys.U.setTheme('light');
  assert.equal(sys.root.attrs['data-theme'], 'light');
  assert.equal(sys.buttons.theme.attrs['aria-pressed'], 'false');
  assert.equal(sys.store.get('skills-bench-theme'), 'light');
  assert.equal(load().U.theme(), 'light', 'a light system with no pick is light');
});

test('with localStorage that throws, the theme and the layout still apply', () => {
  const t = load({ storage: 'throws' });
  assert.doesNotThrow(() => t.U.applyTheme());
  assert.equal(t.root.attrs['data-theme'], 'light');
  assert.doesNotThrow(() => t.U.setTheme('dark'));
  assert.equal(t.root.attrs['data-theme'], 'dark', 'the pick holds for the page');
  assert.doesNotThrow(() => t.U.applyLayout());
  assert.equal(t.root.attrs['data-layout'], 'normal');
  assert.doesNotThrow(() => t.U.toggleCompact());
  assert.equal(t.root.attrs['data-layout'], 'compact');
  assert.equal(t.buttons.compact.attrs['aria-pressed'], 'true');
  assert.doesNotThrow(() => t.U.saveSettings({ model: 'm-1' }));
  assert.equal(t.U.settings().model, 'm-1');
});

test('the layout persists and applies on load without calling the Fullscreen API', () => {
  const a = load({ fullscreen: () => Promise.resolve() });
  a.U.applyLayout();
  a.U.enterFull();
  assert.equal(a.root.attrs['data-layout'], 'full');
  assert.equal(a.calls.full, 1, 'the click asks the browser');
  assert.equal(a.store.get('skills-bench-layout'), 'full');
  // A second page with the same storage: the kept layout applies, and the browser is never asked.
  const again = load({ fullscreen: () => Promise.resolve() });
  again.store.set('skills-bench-layout', 'full');
  again.U.applyLayout();
  assert.equal(again.root.attrs['data-layout'], 'full');
  assert.equal(again.buttons.full.attrs['aria-pressed'], 'true');
  assert.equal(again.calls.full, 0);
  again.U.exitFull();
  assert.equal(again.root.attrs['data-layout'], 'normal');
  // A page reloaded in full screen that was compact before: Exit goes back to compact.
  const reloaded = load();
  reloaded.U.toggleCompact();
  reloaded.U.enterFull();
  const next = load();
  for (const [k, v] of reloaded.store) next.store.set(k, v);
  next.U.applyLayout();
  assert.equal(next.root.attrs['data-layout'], 'full');
  next.U.exitFull();
  assert.equal(next.root.attrs['data-layout'], 'compact', 'the layout before full screen holds after a reload');
  again.store.set('skills-bench-layout', 'sideways');
  assert.equal(again.U.layout(), 'normal', 'an unknown kept value is normal');
});

test('the full-screen toggle never throws when requestFullscreen throws or rejects, and the layout changes', async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const throws = load({ fullscreen: () => { throw new TypeError('not allowed'); } });
    assert.doesNotThrow(() => throws.U.toggleFull());
    assert.equal(throws.root.attrs['data-layout'], 'full');
    assert.equal(throws.calls.full, 1, 'it was asked');
    const rejects = load({ fullscreen: () => Promise.reject(new TypeError('permission denied')) });
    rejects.U.toggleCompact();
    assert.doesNotThrow(() => rejects.U.toggleFull());
    assert.equal(rejects.root.attrs['data-layout'], 'full');
    assert.equal(rejects.calls.full, 1);
    assert.doesNotThrow(() => rejects.U.toggleFull());
    assert.equal(rejects.root.attrs['data-layout'], 'compact', 'leaving full screen goes back to the layout before it');
    const missing = load({ storage: 'throws' });
    assert.doesNotThrow(() => missing.U.toggleFull());
    assert.equal(missing.root.attrs['data-layout'], 'full', 'no Fullscreen API and no storage: the layout still changes');
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(unhandled, [], 'the rejected promise is caught');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('routes decode every part and links encode every part', () => {
  const { U } = load();
  const r = U.parseRoute('#/history/2026-11-29/run/bug-fix/off-by-one/with/2');
  assert.equal(r.screen, 'history');
  assert.deepEqual(Array.from(r.args), ['2026-11-29', 'run', 'bug-fix', 'off-by-one', 'with', '2']);
  assert.equal(U.link('results', 'a b', 'c/d', '<x>'), '#/results/a%20b/c%2Fd/%3Cx%3E');
  const back = U.parseRoute(U.link('results', 'a b', 'c/d', '<x>'));
  assert.deepEqual(Array.from(back.args), ['a b', 'c/d', '<x>']);
  assert.equal(U.parseRoute('#/nowhere/x').screen, 'skills');
  assert.equal(U.parseRoute('#/results/%E0%A4%A').screen, 'skills', 'a part that does not decode is no route');
  assert.equal(U.SCREENS.length, 7);
});
