// The Skills Bench letters show no Skill call: one fake round (n 1) through run, judge and owner-sheet. The fake's
// "with" runs start their skill (tdd or bug-fix) and the others start verify; no blind file and no file of the owner
// sheet has a Skill step, while result.json still records that the skill started.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runRound, bench, readState, readResult, scratch, PASS } from './skills-bench-runner.helpers.mjs';

const made = runRound({ extra: ['--n', '1'] });
const round = made.round;
const judged = bench(['judge', '--round', round, '--judge-model', 'fake-judge', ...PASS]);
const sheet = join(scratch(), 'sheet');
const owner = bench(['owner-sheet', '--round', round, '--out', sheet, '--seed', '7']);
const SKILL_LINE = /^\d+\. Skill:/m;

const files = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(join(dir, f)).isFile());
const withName = (text, skill) => new RegExp(`(?<![\\w-])${skill}(?![\\w-])`).test(text);

describe('Skill calls in the Skills Bench letters', () => {
  test('the round, the judge and the owner sheet ran', () => {
    assert.equal(made.code, 0, made.stderr);
    assert.equal(judged.code, 0, judged.stderr);
    assert.equal(owner.code, 0, owner.stderr);
  });

  test('no file under blind/ and no file of the owner sheet has a Skill step', () => {
    const blind = files(join(round, 'blind'));
    assert.ok(blind.filter((f) => /[A-Z]\.md$/.test(f)).length >= 12, 'every task has its letters');
    for (const f of blind) assert.doesNotMatch(readFileSync(join(round, 'blind', f), 'utf8'), SKILL_LINE, f);
    const owned = files(sheet);
    assert.equal(owned.length, 14);
    for (const f of owned) assert.doesNotMatch(readFileSync(join(sheet, f), 'utf8'), SKILL_LINE, f);
  });

  test('the with runs still record that the skill started, and their letters do not name it', () => {
    const s = readState(round);
    let checked = 0;
    for (const id of s.planned) {
      const t = s.tasks[id];
      const x = readResult(round, t.skill, id, 'with');
      assert.equal(x.skillStarted, true, `${id} with`);
      assert.equal(readResult(round, t.skill, id, 'without').skillStarted, false, `${id} without`);
      const letter = readFileSync(join(round, 'blind', id, `${x.judgeLetter}.md`), 'utf8');
      assert.ok(!withName(letter, t.skill), `${id}: the with letter ${x.judgeLetter} names ${t.skill}`);
      checked++;
    }
    assert.equal(checked, 6);
    const map = JSON.parse(readFileSync(join(round, 'owner', 'map.json'), 'utf8'));
    const withLetters = Object.entries(map).filter(([, m]) => m.variant === 'with');
    assert.ok(withLetters.length >= 2);
    for (const [L, m] of withLetters) {
      const text = readFileSync(join(sheet, `${L}.txt`), 'utf8');
      assert.ok(!withName(text, m.skill), `owner letter ${L} names ${m.skill}`);
    }
  });
});
