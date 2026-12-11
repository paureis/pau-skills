// usdMicros: a run's total_cost_usd (a JSON number of dollars) as whole micro-dollars, read from its shortest decimal
// form and rounded once, half up, with integer arithmetic. A float multiply rounds 0.0001245 to 124.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { usdMicros } from '../skills/verification/skill-eval/skill-eval.mjs';
import { money } from '../skills/verification/skill-eval/skill-eval-files.mjs';
import { readRun } from '../skills/verification/skill-eval/skill-eval-triggers-count.mjs';

describe('usdMicros', () => {
  test('rounds half up from the decimal digits, not from a float product', () => {
    const cases = [
      [0.0001245, 125], [0.0001244, 124], [0.0000025, 3], [1.0000005, 1_000_001], [1.2345675, 1_234_568],
      [0.57, 570_000], [0, 0], [-0, 0], [1.245e-7, 0], [5e-7, 1], [4.9e-7, 0], [40, 40_000_000], [0.0123456789, 12_346],
    ];
    for (const [v, want] of cases) assert.equal(usdMicros(v), want, String(v));
  });

  test('reads the exponent forms String prints', () => {
    assert.equal(usdMicros(1.5e-6), 2);
    assert.equal(usdMicros(1e-7), 0);
    assert.equal(usdMicros(1e+3), 1_000_000_000);
  });

  test('null for anything that is not a finite, non-negative number, or a result past a safe integer', () => {
    for (const v of [-0.1, -1e-7, NaN, Infinity, -Infinity, '0.1', null, undefined, {}, 1e21, 1e10]) {
      assert.equal(usdMicros(v), null, String(v));
    }
    assert.equal(usdMicros(9_007_199_254), 9_007_199_254_000_000);
  });
});

describe('readRun cost', () => {
  test('total_cost_usd 0.0001245 in a stream-json result line is 125 micro-dollars', () => {
    const lines = [
      { type: 'system', subtype: 'init', skills: [] },
      { type: 'result', subtype: 'success', total_cost_usd: 0.0001245 },
    ];
    assert.equal(readRun(`${lines.map((e) => JSON.stringify(e)).join('\n')}\n`).costMicros, 125);
  });

  test('a negative cost is null', () => {
    assert.equal(readRun(`${JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: -0.5 })}\n`).costMicros, null);
  });
});

describe('money', () => {
  test('dollars and cents, half up, through the same exact path', () => {
    assert.equal(money(1.005), '$1.01');
    assert.equal(money(0.1234), '$0.12');
    assert.equal(money(0.125), '$0.13');
    assert.equal(money(40), '$40.00');
    for (const v of [0, null, undefined]) assert.equal(money(v), '$0.00');
  });

  test('rounds once, straight to cents, so just under a half cent goes down', () => {
    assert.equal(money(0.004999512), '$0.00');
    assert.equal(money(0.0149995), '$0.01');
    assert.equal(money(0.45499985), '$0.45');
    assert.equal(money(0.005), '$0.01');
    assert.equal(money(0.0049999999), '$0.00');
  });
});
