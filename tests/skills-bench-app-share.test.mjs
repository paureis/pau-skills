// The Skills Bench app's share report (apps/skills-bench/app/server/share.mjs, GET /api/report): for each scope one
// <!doctype html> document with one inline <style> that loads nothing, even when the data holds markup and a git URL;
// skill sections in name order by code unit; no table row with two skills; its own CSP instead of the app's; and
// the attachment name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appSandbox, start, get, copyExperiment } from './fixtures/skills-bench/app/helpers.mjs';
import { REPORT_CSP } from '../apps/skills-bench/app/server/security.mjs';
import { renderReport } from '../apps/skills-bench/app/server/share.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';

const T = { timeout: 60000 };
const URL_TEXT = 'https://example.com/bench/skills.git';
const HOSTILE = `<script>alert(1)</script><img src=x onerror=y><a href="${URL_TEXT}">l</a><link href=z><iframe src=q></iframe>`
  + "url(//evil.example/a) @import 'https://evil.example/b.css'; style=x http://evil.example";

/** Every way a document could load something, after the SVG namespace (an identifier, never loaded) is taken out. */
function loads(html) {
  const text = html.split('"http://www.w3.org/2000/svg"').join('""').split("'http://www.w3.org/2000/svg'").join("''");
  const rules = [
    [/<script/i, '<script'], [/<link/i, '<link'], [/<img/i, '<img'], [/<iframe/i, '<iframe'], [/<object/i, '<object'], [/<embed/i, '<embed'],
    [/\bsrc\s*=/i, 'src='], [/\bhref\s*=/i, 'href='], [/url\s*\(/i, 'url('], [/@import/i, '@import'], [/https?:\/\//i, 'an http or https URL'],
    [/\bon[a-z]+\s*=/i, 'an event handler'],
  ];
  const found = rules.filter(([re]) => re.test(text)).map(([, what]) => what);
  // Text from the data may hold a URL as escaped text; no attribute value and no CSS may hold one.
  const attributes = [...text.matchAll(/=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  const css = [...text.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  for (const v of [...attributes, ...css]) if (/\/\/|https?:|https?&#58;|javascript:|data:/i.test(v)) found.push(`a URL in ${v.slice(0, 60)}`);
  return found;
}

/** The fixture experiment with a git-sourced tdd, and one bug-fix run whose output and diff hold markup and URLs. */
async function setup() {
  const s = appSandbox();
  const dir = copyExperiment(s, '2026-11-29', { patch: (x) => ({ ...x, skills: { ...x.skills, tdd: { ...x.skills.tdd, source: `${URL_TEXT} at ${'a'.repeat(40)} path tdd` } } }) });
  const run = join(dir, 'bug-fix', 'off-by-one', 'with', '1');
  writeFileSync(join(run, 'transcript.jsonl'), `${JSON.stringify({ type: 'result', result: `Done. ${HOSTILE}` })}\n`);
  writeFileSync(join(run, 'changes.diff'), `--- a/index.html\n+++ b/index.html\n+${HOSTILE}\n`);
  mkdirSync(join(run, 'files'));
  return { s, dir, app: await start(s) };
}

const SCOPES = [
  ['', 'skills-bench-2026-11-29.html'],
  ['&skill=bug-fix&task=off-by-one', 'skills-bench-2026-11-29-bug-fix-off-by-one.html'],
  ['&skill=bug-fix&task=off-by-one&arm=with&n=1', 'skills-bench-2026-11-29-bug-fix-off-by-one-with-1.html'],
];

test('each scope is one document with one inline style that loads nothing, its own CSP and the right file name', T, async () => {
  const { app } = await setup();
  try {
    for (const [q, name] of SCOPES) {
      const r = await get(app, `/api/report?experiment=2026-11-29${q}`);
      assert.equal(r.status, 200, `${q}: ${r.body}`);
      assert.match(r.headers['content-type'], /^text\/html/);
      assert.equal(r.raw.filter((h) => /^content-security-policy$/i.test(h)).length, 1, 'one CSP header');
      assert.equal(r.headers['content-security-policy'], REPORT_CSP);
      assert.equal(r.headers['content-disposition'], undefined);
      const html = r.body;
      assert.equal(html.match(/<!doctype html>/gi).length, 1);
      assert.ok(html.startsWith('<!doctype html>'));
      assert.equal(html.match(/<style>/g).length, 1);
      assert.equal(html.match(/<style/g).length, 1, 'no other style element');
      assert.equal(html.match(/<\/html>/g).length, 1);
      assert.deepEqual(loads(html), [], q);
      assert.ok(!/\bstyle\s*=/.test(html), 'no inline style attribute');
      const dl = await get(app, `/api/report?experiment=2026-11-29${q}&download=1`);
      assert.equal(dl.headers['content-disposition'], `attachment; filename="${name}"`);
      assert.equal(dl.body, html);
    }
    // The git URL from the data is there, as escaped text.
    const whole = (await get(app, '/api/report?experiment=2026-11-29')).body;
    assert.ok(whole.includes('https&#58;//example.com/bench/skills.git'), 'the source is shown');
    const one = (await get(app, '/api/report?experiment=2026-11-29&skill=bug-fix&task=off-by-one&arm=with&n=1')).body;
    assert.ok(one.includes('Done. &lt;script&gt;'), 'the final text is shown, escaped');
    assert.ok(one.includes('+&lt;script&gt;'), 'the diff is shown, escaped');
    assert.ok(whole.includes('$5.600001'), 'money with six decimals');
  } finally {
    await app.close();
  }
});

test('skill sections come in name order by code unit, and no table row holds two skill names', T, async () => {
  const { app } = await setup();
  try {
    const html = (await get(app, '/api/report?experiment=2026-11-29')).body;
    const sections = [...html.matchAll(/<h2>Skill <code>([^<]+)<\/code><\/h2>/g)].map((m) => m[1]);
    assert.deepEqual(sections, ['bug-fix', 'tdd'], 'the summary has tdd first; the report sorts');
    for (const row of html.match(/<tr>[\s\S]*?<\/tr>/g)) {
      const names = ['bug-fix', 'tdd'].filter((n) => new RegExp(`(^|[^a-z-])${n}([^a-z-]|$)`).test(row.replace(/<[^>]+>/g, ' ')));
      assert.ok(names.length <= 1, row);
    }
    const task = (await get(app, '/api/report?experiment=2026-11-29&skill=bug-fix&task=off-by-one')).body;
    assert.deepEqual([...task.matchAll(/<h2>Skill <code>([^<]+)<\/code><\/h2>/g)].map((m) => m[1]), ['bug-fix']);
    assert.equal(task.match(/<svg /g).length, 1, 'one figure');
  } finally {
    await app.close();
  }
});

test('renderReport sorts any summary by code unit and draws one figure per skill', T, async () => {
  const { dir, app } = await setup();
  await app.close();
  const summary = summarizeExperiment(readExperiment(dir));
  const k = summary.skills['bug-fix'];
  summary.skills = { zeta: k, Beta: k, alpha: k, 'a-b': k };
  const html = renderReport({ id: '2026-11-29', kind: 'engine', summary });
  assert.deepEqual([...html.matchAll(/<h2>Skill <code>([^<]+)<\/code><\/h2>/g)].map((m) => m[1]), ['Beta', 'a-b', 'alpha', 'zeta']);
  assert.equal(html.match(/<svg /g).length, 4);
  const pilot = renderReport({ id: 'pilot-x', kind: 'pilot', summary, notes: ['The pilot kept no output, diffs or files of its runs.'] });
  assert.match(pilot, /<li>The pilot kept no output, diffs or files of its runs.<\/li>/);
});

test('bad report queries are refused with 400 or 404', T, async () => {
  const { app } = await setup();
  try {
    for (const [q, status] of [['', 400], ['?experiment=..', 400], ['?experiment=2026-01-01', 404], ['?experiment=2026-11-29&skill=bug-fix', 400],
      ['?experiment=2026-11-29&skill=bug-fix&task=x', 404], ['?experiment=2026-11-29&arm=with&n=1', 400], ['?experiment=2026-11-29&download=yes', 400],
      ['?experiment=2026-11-29&skill=bug-fix&task=off-by-one&arm=with&n=9', 404], ['?experiment=2026-11-29&skill=bug-fix&task=off-by-one&arm=x&n=1', 400]]) {
      assert.equal((await get(app, `/api/report${q}`)).status, status, q);
    }
  } finally {
    await app.close();
  }
});
