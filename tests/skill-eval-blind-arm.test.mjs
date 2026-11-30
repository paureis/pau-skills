// What a blind reader sees of a run's Skill calls: nothing. The letters, bundle.md and `actions` leave out every Skill
// step, every Skill denial and the offered skills, and number the steps left from 1 with no gap; `actions --all` and
// extractActions keep the full view. The runs use the stand-in for `claude` with FAKE_CLAUDE_SKILL set.
import { SCRIPT, FIX, GOOD_RUBRIC, scratch, setup, plan, runFake } from './skill-eval.helpers.mjs';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runNode } from './helpers.mjs';
import { extractActions, parseArgs, findMetaWords } from '../skills/verification/skill-eval/skill-eval.mjs';
import { blindView } from '../skills/verification/skill-eval/skill-eval-blind.mjs';

// Names that occur nowhere else in the fixture: the skill under test and the one the runs without it start.
const SKILL = 'larkspur-lines';
const OTHER = 'fennel-check';
const SKILL_LINE = /^\d+\. Skill:/m;

/** A lab with one variant that installs SKILL and one with none, run with the stand-in; returns { lab, out, ran }. */
function blindLab() {
  const dir = join(scratch(), SKILL);
  mkdirSync(dir);
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${SKILL}\ndescription: "Clean up a plain text list. Use when a list needs cleaning."\n---\n\n# Lines\n\nSort the lines.\n`);
  const s = setup({ prompt: 'my shopping list in notes.txt is a mess, please clean it up', variants: [`alpha=${dir}`, 'bravo=none'] });
  assert.equal(s.code, 0, s.stderr);
  assert.equal(plan(s.lab).skill, SKILL);
  const r = runFake(s.lab, { extra: ['--pass-env', 'FAKE_CLAUDE_SKILL'], env: { FAKE_CLAUDE_SKILL: OTHER, FAKE_CLAUDE_DENY: '1' } });
  assert.equal(r.code, 0, r.stderr);
  writeFileSync(join(s.lab, 'rubric.md'), GOOD_RUBRIC);
  const out = join(scratch(), 'b');
  const b = runNode(SCRIPT, { args: ['blind', s.lab, '--out', out, '--seed', '3'] });
  assert.equal(b.code, 0, b.stderr);
  return { lab: s.lab, out, ran: r.stdout + r.stderr };
}

const stepNumbers = (md) => {
  const part = md.split('## What it did')[1].split('## What it changed')[0];
  return [...part.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
};

describe('blind leaves out Skill calls', () => {
  const { lab, out, ran } = blindLab();
  const p = plan(lab);
  const key = JSON.parse(readFileSync(join(lab, 'key.json'), 'utf8'));
  const variantOf = (letter) => p.runs.find((r) => r.id === key.labels[letter]).variant;
  const transcript = (letter) => readFileSync(join(lab, 'runs', `${key.labels[letter]}.jsonl`), 'utf8');
  const letters = Object.keys(key.labels).sort();

  test('the names are neutral: no word a run must not see, and not in the prompt', () => {
    assert.deepEqual(findMetaWords(`${SKILL} ${OTHER}`), []);
    for (const prompt of Object.values(p.prompts)) assert.ok(!prompt.includes(SKILL));
    assert.deepEqual([...new Set(letters.map(variantOf))].sort(), ['alpha', 'bravo']);
  });

  test('what run prints names no Skill call and no skill, and still lists the other refusals', () => {
    // run's output may be read before my-read.md, and ties each line to a run id.
    assert.ok(!ran.includes('Skill:'), ran);
    assert.ok(!ran.includes(SKILL), ran);
    assert.ok(!ran.includes(OTHER), ran);
    const refused = ran.split('\n').filter((l) => l.includes('refused by permissions: Bash: rm -rf build'));
    assert.equal(refused.length, p.runs.length, ran);
  });

  test('no letter and not bundle.md holds a Skill step, a Skill denial or either skill name', () => {
    const files = readdirSync(out).filter((f) => f.endsWith('.md') && f !== 'rubric.md');
    assert.deepEqual(files.sort(), [...letters.map((l) => `${l}.md`), 'bundle.md'].sort());
    for (const f of files) {
      const md = readFileSync(join(out, f), 'utf8');
      assert.doesNotMatch(md, SKILL_LINE, f);
      assert.doesNotMatch(md, /Skill: /, f);
      assert.ok(!md.includes(SKILL), `${f} names the skill`);
      assert.ok(!md.includes(OTHER), `${f} names the other skill`);
    }
  });

  test('each letter numbers its steps 1 to k with no gap, and keeps the other steps and denials', () => {
    for (const l of letters) {
      const md = readFileSync(join(out, `${l}.md`), 'utf8');
      const full = extractActions(transcript(l));
      const kept = full.steps.filter((s) => s.tool !== 'Skill');
      assert.ok(kept.length < full.steps.length, `${l} had a Skill step to hide`);
      assert.deepEqual(stepNumbers(md), kept.map((_, i) => i + 1), l);
      assert.match(md, /^1\. Read: <project>\/notes\.txt$/m, l);
      assert.match(md, new RegExp(`^${kept.length}\\. Bash: ls <home>$`, 'm'), `${l}: the step after the Skill call is renumbered`);
      if (variantOf(l) === 'alpha') assert.match(md, /^2\. Agent: general-purpose: look at the list$/m, l);
      assert.match(md, /^Refused by permissions: Bash: rm -rf build$/m, `${l}: the other denial stays`);
    }
  });

  test('extractActions on the same transcript still lists every Skill step and denial', () => {
    const withSkill = letters.find((l) => variantOf(l) === 'alpha');
    const x = extractActions(transcript(withSkill));
    const skills = x.steps.filter((s) => s.tool === 'Skill');
    assert.deepEqual(skills.map((s) => s.target), [SKILL, `kit:${SKILL} notes.txt`, `${SKILL} again`, SKILL]);
    assert.ok(skills[3].bySubagent);
    assert.ok(skills[2].failed);
    assert.deepEqual(x.denials, [`Skill: ${SKILL} again`, 'Bash: rm -rf build']);
    const without = extractActions(transcript(letters.find((l) => variantOf(l) === 'bravo')));
    assert.deepEqual(without.steps.map((s) => `${s.n} ${s.tool}`), ['1 Read', '2 Skill', '3 Bash']);
  });

  test('actions leaves out the Skill steps, the denial and the offered skills; --all shows them', () => {
    const withSkill = letters.find((l) => variantOf(l) === 'alpha');
    const file = join(lab, 'runs', `${key.labels[withSkill]}.jsonl`);
    const r = runNode(SCRIPT, { args: ['actions', file] });
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, SKILL_LINE);
    assert.ok(!r.stdout.includes(SKILL));
    assert.doesNotMatch(r.stdout, /skills offered/);
    assert.match(r.stdout, /^Refused by permissions: Bash: rm -rf build$/m);
    assert.match(r.stdout, /^3\. Bash: ls /m);
    const all = runNode(SCRIPT, { args: ['actions', file, '--all'] });
    assert.equal(all.code, 0, all.stderr);
    assert.match(all.stdout, new RegExp(`^2\\. Skill: ${SKILL}$`, 'm'));
    assert.match(all.stdout, new RegExp(`Refused by permissions: Skill: ${SKILL} again; Bash: rm -rf build`));
    assert.match(all.stdout, new RegExp(`skills offered: ${SKILL}, verify`));
  });
});

describe('actions and blindView on the fixture transcript', () => {
  const file = join(FIX, 'transcript.jsonl');

  test('the default view renumbers past the Skill step and lists no offered skills', () => {
    const r = runNode(SCRIPT, { args: ['actions', file] });
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, SKILL_LINE);
    assert.doesNotMatch(r.stdout, /tidy-notes|skills offered/);
    assert.match(r.stdout, /^6\. Edit: .*README\.md/m);
    assert.match(r.stdout, /cost \$0\.12/);
  });

  test('--all shows the Skill step in place and the offered skills', () => {
    const r = runNode(SCRIPT, { args: ['actions', file, '--all'] });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^6\. Skill: tidy-notes notes\.txt$/m);
    assert.match(r.stdout, /^7\. Edit: .*README\.md/m);
    assert.match(r.stdout, /skills offered: tidy-notes, verify, debug/);
  });

  test('blindView returns a copy and leaves the extracted actions as they were', () => {
    const x = extractActions(readFileSync(file, 'utf8'));
    x.denials.push('Skill: tidy-notes');
    const v = blindView(x);
    assert.deepEqual(v.steps.map((s) => `${s.n} ${s.tool}`), ['1 Read', '2 Bash', '3 Write', '4 Agent', '5 Grep', '6 Edit']);
    assert.deepEqual(v.denials, ['Bash: cp notes.txt notes.txt.bak']);
    assert.equal(x.steps.length, 7);
    assert.equal(x.steps[6].n, 7);
    assert.equal(x.denials.length, 2);
    assert.equal(v.finalText, x.finalText);
  });

  test('--all is an actions option only', () => {
    assert.equal(parseArgs(['actions', 'x.jsonl', '--all']).all, true);
    assert.equal(parseArgs(['actions', 'x.jsonl']).all, false);
    assert.throws(() => parseArgs(['blind', 'lab', '--all']), /unknown option --all/);
  });
});
