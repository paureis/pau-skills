// The Skills Bench app UI's format.js (apps/skills-bench/app/ui/format.js), run as the browser runs it: a classic
// script in a bare context. Its text must be the engine's and the server's own: intervals as engine/report.mjs writes
// them, dollars as app/server/format.mjs, the short form as engine/plan.mjs, and US dollars read as
// lib/run/common.mjs reads them (no trim, at most 6 decimals), so the page never shows or sends a different number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { repo } from './helpers.mjs';
import { intervalText } from '../apps/skills-bench/engine/report.mjs';
import { usd } from '../apps/skills-bench/engine/plan.mjs';
import { dollars } from '../apps/skills-bench/app/server/format.mjs';
import { parseUsdMicros } from '../apps/skills-bench/lib/run/common.mjs';
import { readExperiment } from '../apps/skills-bench/engine/results.mjs';
import { summarizeExperiment } from '../apps/skills-bench/engine/summary.mjs';

const FORMAT = repo('apps', 'skills-bench', 'app', 'ui', 'format.js');
const FIXTURE = repo('tests', 'fixtures', 'skills-bench', 'engine', 'runs', '2026-11-29');

/** format.js in a fresh context with a bare window, as a page loads it: its window.Bench. */
function bench() {
  const ctx = vm.createContext({ window: {} });
  vm.runInContext(readFileSync(FORMAT, 'utf8'), ctx, { filename: FORMAT });
  return ctx.window.Bench;
}

/** Every interval of the fixture summary with its point: per task Welch and Newcombe, paired, by difficulty. */
function intervals() {
  const s = summarizeExperiment(readExperiment(FIXTURE));
  const out = [];
  for (const k of Object.values(s.skills)) {
    for (const t of k.tasks) out.push([t.score.diff, t.score], [t.outcome.diff, t.outcome], [t.pass.diff, t.pass]);
    out.push([k.paired.score.mean, k.paired.score], [k.paired.outcome.mean, k.paired.outcome]);
    for (const d of Object.values(k.byDifficulty)) {
      for (const p of [d.score, d.outcome]) {
        out.push([p.mean, p]);
        if (p.welch) out.push([p.welch.diff, p.welch]);
      }
    }
  }
  return out;
}

test('intervals read as engine/report.mjs writes them, a flag of "" and no point included', () => {
  const U = bench();
  const cases = [
    ...intervals(),
    [0.2, { lo: null, hi: null, flag: '' }],
    [null, { lo: null, hi: null, flag: null }],
    [null, { lo: null, hi: null, flag: 'no task with both arms' }],
    [-0.0001, { lo: -0.5, hi: 0.5, flag: 'no spread' }],
    [0, { lo: 0, hi: 0, flag: '' }],
  ];
  assert.ok(cases.length > 20, 'the fixture gives many intervals');
  for (const [point, w] of cases) assert.equal(U.intervalText(point, w), intervalText(point, w), JSON.stringify([point, w]));
  assert.equal(U.intervalText(0.2, { lo: null, hi: null, flag: '' }), '+0.200 n/a ()', 'a flag of "" is kept, as ?? keeps it');
});

test('dollars as the server writes them and the short form as the engine prints it', () => {
  const U = bench();
  for (const m of [0, 1, 10, 999_999, 1_000_000, 1_000_001, 5_600_001, 150_000, 40_000_000, 123_456_789_012]) {
    assert.equal(U.dollars(m), dollars(m), `dollars ${m}`);
    assert.equal(U.usd(m), usd(m), `usd ${m}`);
  }
  assert.equal(U.dollars(null), dollars(null));
  assert.equal(U.dollars(5_600_001), '$5.600001', 'six decimals');
});

test('US dollars are read as the server reads them: no trim, at most 6 decimals, whole micro-dollars', () => {
  const U = bench();
  const inputs = ['0.15', '2', '2.5', '0', '15', '10.123456', '1.1234567', ' 2', '2 ', '-1', '1e3', '', '.5', '5.', '1234567890', '0.000001', '0x10', '1,5'];
  for (const t of inputs) assert.equal(U.parseUsdMicros(t), parseUsdMicros(t), JSON.stringify(t));
  assert.equal(U.parseUsdMicros('1.1234567'), null, 'seven decimals are refused');
  assert.equal(U.parseUsdMicros(' 2'), null, 'a space is refused, never trimmed');
  assert.equal(U.parseUsdMicros('10.123456'), 10_123_456);
});

test('esc writes markup and = ( ) : @ as references, so no tag or handler survives', () => {
  const U = bench();
  const out = U.esc('<img src=x onerror=alert(1)> "a" \'b\' & c@d:e');
  assert.doesNotMatch(out, /[<>"'=():@]/);
  assert.equal(out, '&lt;img src&#61;x onerror&#61;alert&#40;1&#41;&gt; &quot;a&quot; &#39;b&#39; &amp; c&#64;d&#58;e');
  assert.equal(U.esc(null), '');
});

test('names sort by code unit, never by locale', () => {
  const U = bench();
  assert.deepEqual(Array.from(U.byName(['tdd', 'B-x', 'bug-fix', 'alpha-notes', 'a'])), ['B-x', 'a', 'alpha-notes', 'bug-fix', 'tdd']);
});

test("one skill's axis comes from that skill's own intervals only", () => {
  const U = bench();
  assert.deepEqual(JSON.parse(JSON.stringify(U.axisFor([{ diff: 0.1, lo: -0.3, hi: 0.853 }]))), { min: -1, max: 1, ticks: [-1, 0, 1] });
  assert.deepEqual(JSON.parse(JSON.stringify(U.axisFor([{ mean: 0.1, lo: null, hi: null }]))), { min: -0.25, max: 0.25, ticks: [-0.25, 0, 0.25] });
});
