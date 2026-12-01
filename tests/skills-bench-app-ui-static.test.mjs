// The Skills Bench app UI's static files (apps/skills-bench/app/ui/): index.html has the seven screens, the toggles,
// the tabs, a skip link and a log terminal; nothing breaks the server's CSP (no inline script, no on*= handler, no
// style attribute in markup, strings or setAttribute, no eval); every link resolves inside the folder and nothing
// names a network URL; every file is under 20,000 bytes; the CSS stops motion on request and every text pair it uses
// reaches 4.5:1 in both themes; and the server sends each file with the CSP and the right content type.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { repo } from './helpers.mjs';
import { appSandbox, start, get } from './fixtures/skills-bench/app/helpers.mjs';
import { APP_CSP } from '../apps/skills-bench/app/server/security.mjs';

const UI = repo('apps', 'skills-bench', 'app', 'ui');
const files = () => readdirSync(UI).filter((n) => statSync(join(UI, n)).isFile()).sort();
const read = (n) => readFileSync(join(UI, n), 'utf8');
const html = () => read('index.html');
const byExt = (ext) => files().filter((n) => extname(n) === ext);
/** Every start tag of index.html as { name, attrs: { name: value } }. */
function tags(text) {
  const out = [];
  for (const m of text.matchAll(/<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/g)) {
    const attrs = {};
    for (const a of m[2].matchAll(/([^\s=>/]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = a[3] ?? a[4] ?? a[5] ?? '';
    out.push({ name: m[1].toLowerCase(), attrs });
  }
  return out;
}

test('index.html has the seven screens, the toggles, the tabs, a skip link and a log terminal', () => {
  const t = tags(html());
  const screens = t.filter((x) => 'data-screen' in x.attrs).map((x) => x.attrs['data-screen']);
  assert.deepEqual(screens.sort(), ['chat', 'history', 'results', 'run', 'settings', 'share', 'skills']);
  for (const action of ['theme', 'compact', 'full']) {
    const b = t.filter((x) => x.attrs['data-action'] === action);
    assert.equal(b.length, 1, `one ${action} toggle`);
    assert.equal(b[0].name, 'button');
    assert.equal(b[0].attrs['aria-pressed'], 'false', `${action} has aria-pressed`);
  }
  assert.equal(t.filter((x) => x.attrs['data-action'] === 'exit-full' && x.name === 'button').length, 1, 'an Exit full screen button');
  const auth = t.find((x) => x.attrs.id === 'auth-toggle');
  assert.equal(auth.attrs['aria-pressed'], 'false', 'the auth toggle has aria-pressed');
  const tabs = t.filter((x) => x.attrs.role === 'tab');
  assert.deepEqual(tabs.map((x) => x.attrs['data-tab']), ['output', 'changes', 'files', 'preview']);
  for (const x of tabs) {
    assert.equal(x.name, 'button');
    assert.ok(['true', 'false'].includes(x.attrs['aria-selected']), 'aria-selected');
  }
  assert.equal(tabs.filter((x) => x.attrs.tabindex !== '-1').length, 1, 'roving tabindex: one tab in the tab order');
  assert.equal(t.filter((x) => x.attrs.role === 'tablist').length, 1);
  const skip = t.find((x) => x.name === 'a' && x.attrs.class === 'skip');
  assert.ok(skip, 'a skip link');
  assert.ok(t.some((x) => x.attrs.id === skip.attrs.href.slice(1)), 'the skip link target exists');
  const log = t.filter((x) => x.attrs.role === 'log');
  assert.equal(log.length, 1);
  assert.equal(log[0].attrs.id, 'term-out');
  assert.ok(t.some((x) => x.name === 'dialog' && x.attrs['data-screen'] === 'share'), 'Share is a dialog');
});

test('nothing breaks the CSP: no inline script, no on*= handler, no style attribute, no eval', () => {
  const t = tags(html());
  const text = html();
  for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(m[1], /\bsrc="[^"]+"/, 'every script has a src');
    assert.equal(m[2].trim(), '', 'no inline script content');
  }
  for (const x of t) {
    for (const a of Object.keys(x.attrs)) {
      assert.doesNotMatch(a, /^on/, `<${x.name} ${a}> is an inline handler`);
      assert.notEqual(a, 'style', `<${x.name}> has a style attribute`);
    }
  }
  assert.doesNotMatch(text, /<style\b/, 'no inline style element');
  for (const f of byExt('.js')) {
    const js = read(f);
    assert.doesNotMatch(js, /style\s*=\s*\\?["']/, `${f}: a style attribute in a string`);
    assert.doesNotMatch(js, /\sstyle=/, `${f}: style= in a string`);
    assert.doesNotMatch(js, /setAttribute\(\s*['"]style['"]/, `${f}: setAttribute('style', ...)`);
    assert.doesNotMatch(js, /['"][^'"\n]*\son[a-z]+\s*=/i, `${f}: an on*= handler in a string`);
    assert.doesNotMatch(js, /\.on[a-z]+\s*=[^=]/, `${f}: a handler property; use addEventListener`);
    assert.doesNotMatch(js, /\beval\(|new Function\(|setTimeout\(\s*['"]/, `${f}: code from a string`);
    assert.doesNotMatch(js, /\.srcdoc\b|srcdoc\s*=/, `${f}: a srcdoc frame takes the page CSP; preview by src`);
  }
});

test('every src and href resolves to a file of the UI folder, and no file names a network URL', () => {
  const t = tags(html());
  let checked = 0;
  for (const x of t) {
    for (const a of ['src', 'href']) {
      const v = x.attrs[a];
      if (v === undefined || v.startsWith('#')) continue;
      assert.doesNotMatch(v, /^[a-z]+:|^\/\//i, `${a}="${v}" is a URL`);
      assert.ok(existsSync(join(UI, v)) && statSync(join(UI, v)).isFile(), `${a}="${v}" is a file in app/ui/`);
      checked += 1;
    }
  }
  assert.ok(checked >= 10, `the stylesheets and scripts were checked (${checked})`);
  for (const f of files()) {
    const text = read(f);
    assert.doesNotMatch(text, /https?:/i, `${f}: names http: or https:`);
    for (const m of text.matchAll(/=\s*"([^"]*)"|=\s*'([^']*)'|url\(([^)]*)\)/g)) {
      const v = m[1] ?? m[2] ?? m[3];
      assert.doesNotMatch(v.trim().replace(/^['"]/, ''), /^\/\//, `${f}: a protocol-relative URL ${v}`);
    }
    assert.doesNotMatch(text, /@import/, `${f}: @import`);
  }
  assert.doesNotMatch(html(), /design\//, 'nothing is loaded from design/');
});

test('every UI file is under 20,000 bytes', () => {
  for (const f of files()) assert.ok(statSync(join(UI, f)).size < 20000, `${f} is ${statSync(join(UI, f)).size} bytes`);
});

/** The custom properties of the first rule whose selector is `selector`, in the CSS file. */
function vars(css, selector) {
  const i = css.indexOf(`${selector} {`);
  assert.ok(i >= 0, `${selector} in the CSS`);
  const body = css.slice(i, css.indexOf('}', i));
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
}
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('every text and background pair the CSS uses reaches 4.5:1 in both themes', () => {
  const css = read('app.css');
  const light = vars(css, ':root');
  const dark = { ...light, ...vars(css, '[data-theme="dark"]') };
  const texts = ['ink', 'soft', 'faint', 'accent', 'with', 'without'];
  const grounds = ['bg', 'panel', 'raised', 'code', 'add', 'del', 'hunk'];
  const pairs = [...texts.flatMap((f) => grounds.map((b) => [f, b])), ['ink', 'accent-soft'], ['soft', 'accent-soft'], ['accent', 'accent-soft'], ['accent-ink', 'accent']];
  for (const [name, theme] of [['light', light], ['dark', dark]]) {
    for (const [f, b] of pairs) {
      assert.ok(theme[f] && theme[b], `${name}: --${f} and --${b} are set`);
      const r = ratio(theme[f], theme[b]);
      assert.ok(r >= 4.5, `${name}: --${f} on --${b} is ${r.toFixed(2)}:1`);
    }
  }
  // The control: a pair the CSS does not use, and that is below 4.5, is told apart by the same arithmetic.
  assert.ok(ratio(light.faint, light['accent-soft']) < 4.5);
  assert.doesNotMatch(css, /var\(--faint\)[^}]*var\(--accent-soft\)|var\(--accent-soft\)[^}]*var\(--faint\)/, 'faint text is never on accent-soft');
});

test('on a narrow screen the jobs popover is anchored to both sides of the top bar, so it stays in the viewport', () => {
  const css = read('layout.css');
  const i = css.indexOf('@media (max-width: 900px)');
  assert.ok(i >= 0, 'a narrow block');
  const block = css.slice(i, css.indexOf('\n}\n', i));
  assert.match(block, /\.bg-wrap \{[^}]*position: static/, 'the popover is placed against the top bar, not the indicator');
  assert.match(block, /\.popover \{[^}]*top: 100%[^}]*left: \d+px[^}]*right: \d+px[^}]*width: auto/, 'left and right inside the top bar, below it');
  assert.match(block, /\.top \{[^}]*position: sticky/, 'control: the top bar is positioned, so it holds the popover');
  assert.match(css, /\.popover \{ position: absolute; right: 0;/, 'control: the wide rule anchors right only');
});

test('under prefers-reduced-motion: reduce, animation and transition are off', () => {
  const css = byExt('.css').map(read).join('\n');
  const i = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(i >= 0, 'a reduced-motion block');
  const block = css.slice(i, css.indexOf('}\n}', i) + 3);
  assert.match(block, /\*, \*::before, \*::after \{[^}]*animation: none !important/);
  assert.match(block, /transition: none !important/);
  assert.ok(/animation:/.test(css) && /transition:/.test(css), 'control: the CSS does animate otherwise');
});

test('the server sends / and every UI file with status 200, the CSP and the right content type', { timeout: 60000 }, async () => {
  const app = await start(appSandbox());
  try {
    const types = { '.html': /^text\/html/, '.css': /^text\/css/, '.js': /^text\/javascript/ };
    const root = await get(app, '/');
    assert.equal(root.status, 200);
    assert.equal(root.headers['content-security-policy'], APP_CSP);
    assert.match(root.headers['content-type'], types['.html']);
    assert.equal(root.body, html());
    for (const f of files()) {
      const r = await get(app, `/${f}`);
      assert.equal(r.status, 200, f);
      assert.equal(r.headers['content-security-policy'], APP_CSP, f);
      assert.equal(r.headers['x-content-type-options'], 'nosniff', f);
      assert.ok(types[extname(f)], `${f} has a known type`);
      assert.match(r.headers['content-type'], types[extname(f)], f);
    }
  } finally {
    await app.close();
  }
});
