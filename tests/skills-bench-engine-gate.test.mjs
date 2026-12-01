// The Skills Bench engine's check record gate (apps/skills-bench/engine/adapter-checks.mjs): an adapter that declares
// it needs a conformance check runs only when the newest check record for it and the model passed. Every adapter here
// is a plain stub object passed straight to gateOf; none is registered, and nothing starts an agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from './helpers.mjs';
import {
  CHECKS_FORMAT, checkProblem, loadChecks, gateOf, keptCheckProblem,
} from '../apps/skills-bench/engine/adapter-checks.mjs';

const TMP = tempDir('q-');
process.env.TMPDIR = TMP;
process.env.SKILL_EVAL_CLAUDE = repo('tests', 'fixtures', 'skills-bench', 'engine', 'fake-claude.mjs');

const STUB = { id: 'stub', needsCheck: true };
const FILE = '/checks/adapter-checks.json';
const ARM = { finished: true, skillStarted: true, followed: true };
/** A valid passing record for the stub and model m1, with `patch` over it. */
const rec = (patch = {}) => ({
  adapter: 'stub', agentVersion: '1.2.3', model: 'm1', date: '2026-11-01T10:00:00.000Z', pass: true, chargedMicros: 41000,
  with: { ...ARM }, without: { ...ARM, skillStarted: false }, ...patch,
});
const gate = (checks, extra = {}) => gateOf({ adapter: STUB, model: 'm1', checks, file: FILE, installedVersion: '1.2.3', ...extra });
const COMMAND = 'node apps/skills-bench/engine.mjs adapter-check --adapter stub --model m1 --max-usd <x> --runs <dir>';
let made = 0;
function checksFile(data) {
  const file = join(TMP, `checks-${++made}.json`);
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  return file;
}

test('an adapter that needs no check gets no problem, no warning and no record', () => {
  const none = { problem: null, warning: null, record: null };
  assert.deepEqual(gateOf({ adapter: { id: 'stub', needsCheck: false }, model: 'm1', checks: [], file: FILE, installedVersion: '1' }), none);
  assert.deepEqual(gateOf({ adapter: { id: 'stub', needsCheck: false }, model: 'm1', checks: [rec({ pass: false })], file: FILE, installedVersion: '9' }), none);
});

test('no record for the adapter and model is a problem that names them, the file and the adapter-check command', () => {
  const g = gate([]);
  assert.equal(g.record, null);
  for (const part of ['stub', 'm1', FILE, COMMAND]) assert.ok(g.problem.includes(part), `${part} in ${g.problem}`);
});

test('a pass for another model or another adapter does not count', () => {
  for (const other of [rec({ model: 'm2' }), rec({ adapter: 'other' })]) {
    const g = gate([other]);
    assert.ok(g.problem.includes(COMMAND), g.problem);
    assert.equal(g.record, null);
  }
});

test('a newest record that failed is a problem naming its date, also after an older pass', () => {
  const failed = rec({ pass: false, date: '2026-11-02T10:00:00.000Z' });
  for (const checks of [[failed], [rec(), failed]]) {
    const g = gate(checks);
    assert.equal(g.record, null);
    assert.ok(g.problem.includes('2026-11-02T10:00:00.000Z'), g.problem);
    assert.ok(g.problem.includes('failed'), g.problem);
  }
});

test('the newest record decides by its date, not by its place in the list', () => {
  const newPass = rec({ date: '2026-11-03T00:00:00.000Z' });
  const oldFail = rec({ pass: false, date: '2026-11-01T00:00:00.000Z' });
  assert.equal(gate([newPass, oldFail]).record, newPass);
  assert.equal(gate([newPass, oldFail]).problem, null);
  const newFail = rec({ pass: false, date: '2026-11-03T00:00:00.000Z' });
  const oldPass = rec({ date: '2026-11-01T00:00:00.000Z' });
  assert.match(gate([newFail, oldPass]).problem, /2026-11-03T00:00:00\.000Z/);
  assert.equal(gate([newFail, oldPass]).record, null);
});

test('on a date tie the later record in the list decides', () => {
  const pass = rec();
  const fail = rec({ pass: false });
  assert.equal(gate([fail, pass]).record, pass);
  assert.equal(gate([pass, fail]).record, null);
  assert.ok(gate([pass, fail]).problem);
});

test('a passing newest record is returned, with a warning only when the installed version differs', () => {
  const r = rec();
  assert.deepEqual(gate([r]), { problem: null, warning: null, record: r });
  const g = gate([r], { installedVersion: '1.3.0' });
  assert.equal(g.problem, null);
  assert.equal(g.record, r);
  assert.ok(g.warning.includes('1.3.0') && g.warning.includes('1.2.3') && g.warning.includes('stub'), g.warning);
});

test('checkProblem takes a whole record and names each field of the wrong type', () => {
  assert.equal(checkProblem(rec()), null);
  assert.equal(checkProblem(rec({ pass: false, chargedMicros: 0, model: 'vendor/m:1@x[2]' })), null);
  const bad = {
    adapter: ['', 'Codex', 'a b', 3], agentVersion: ['', 1, null], model: ['bad id', '', 7], pass: ['true', 1, null],
    chargedMicros: [-1, 1.5, '3', null], date: ['2026-11-01T10:00:00Z', '2026-02-30T00:00:00.000Z', '2026-11-01T10:00:00.000+01:00', '2026-11-01', 5],
    with: [null, [], { finished: true, skillStarted: true }, { ...ARM, followed: 'yes' }, { ...ARM, account: 'x' }],
    without: [undefined, { ...ARM, finished: 1 }],
  };
  for (const [k, values] of Object.entries(bad)) {
    for (const v of values) {
      const why = checkProblem(rec({ [k]: v }));
      assert.ok(why && why.includes(k), `${k} ${JSON.stringify(v)}: ${why}`);
    }
  }
  for (const k of ['adapter', 'pass', 'date']) {
    const r = rec();
    delete r[k];
    assert.ok(checkProblem(r)?.includes(k), k);
  }
  for (const v of [null, [], 'x']) assert.ok(checkProblem(v));
});

test('checkProblem refuses a field a record does not have, so no account data rides in', () => {
  const why = checkProblem(rec({ account: 'sam@example.com' }));
  assert.ok(why.includes('account'), why);
  assert.ok(!why.includes('sam@example.com'), 'the value is never shown');
});

test('loadChecks: a missing file is an empty list; the records of a good file are returned', () => {
  assert.deepEqual(loadChecks(join(TMP, 'none.json')), []);
  const r = rec();
  assert.deepEqual(loadChecks(checksFile({ format: CHECKS_FORMAT, checks: [r] })), [r]);
  // The tracked file holds the live check records; each must pass checkProblem, or loadChecks throws.
  const tracked = loadChecks(repo('apps', 'skills-bench', 'engine', 'adapter-checks.json'));
  assert.ok(tracked.every((t) => checkProblem(t) === null));
});

test('loadChecks throws on bad JSON, a wrong format and a bad record, with every problem listed', () => {
  assert.throws(() => loadChecks(checksFile('{ nope')), /is not readable JSON/);
  assert.throws(() => loadChecks(checksFile('[]')), /is a JSON object/);
  assert.throws(() => loadChecks(checksFile({ format: 'x', checks: [] })), /format must be "skills-bench-adapter-checks\/1"/);
  assert.throws(() => loadChecks(checksFile({ format: CHECKS_FORMAT })), /checks must be a list/);
  assert.throws(() => loadChecks(checksFile({ format: CHECKS_FORMAT, checks: [], who: 'x' })), /who is not a key/);
  const file = checksFile({ format: 'x', checks: [rec(), rec({ account: 'a' }), rec({ pass: 'no' })] });
  assert.throws(() => loadChecks(file), (e) => /has 3 problems/.test(e.message) && /format must be/.test(e.message)
    && /check 2: .*account/.test(e.message) && /check 3: .*pass/.test(e.message));
});

test('keptCheckProblem: a resumed experiment of an adapter that needs a check keeps a valid passing record for it', () => {
  assert.equal(keptCheckProblem({ id: 'stub', needsCheck: false }, 'm1', null), null);
  assert.equal(keptCheckProblem({ id: 'stub', needsCheck: false }, 'm1', undefined), null);
  assert.equal(keptCheckProblem(STUB, 'm1', rec()), null);
  for (const r of [null, undefined, rec({ pass: false }), rec({ model: 'm2' }), rec({ adapter: 'other' }), rec({ account: 'x' }), rec({ date: 'x' })]) {
    assert.ok(keptCheckProblem(STUB, 'm1', r), JSON.stringify(r));
  }
});
