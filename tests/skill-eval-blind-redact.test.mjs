// What a blind reader sees of a skill name a run wrote outside its Skill calls: [removed]. The letters, bundle.md,
// what `run` prints and `actions` replace the name of the skill under test and of every skill a run started, drop
// the reads of .claude/skills/, and keep every other word. A run that stopped with nothing left once its hidden steps
// are out is a dropout. The runs use the stand-in for `claude` with FAKE_CLAUDE_TALK or FAKE_CLAUDE_HALT set.
import { SCRIPT, FIX, GOOD_RUBRIC, scratch, setup, plan, runFake } from './skill-eval.helpers.mjs';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runNode } from './helpers.mjs';
import { extractActions, targetOf } from '../skills/verification/skill-eval/skill-eval.mjs';
import * as blindMod from '../skills/verification/skill-eval/skill-eval-blind.mjs';
import * as redactMod from '../skills/verification/skill-eval/skill-eval-redact.mjs';

const SKILL = 'larkspur-lines';
const OTHER = 'fennel-check';
const R = '[removed]';

/** A lab with SKILL (or `skill`) in alpha and none in bravo, run with the stand-in and made blind. */
function lab({ skill = SKILL, other = OTHER, env = { FAKE_CLAUDE_TALK: '1' }, gitignore = false } = {}) {
  const dir = join(scratch(), skill);
  mkdirSync(dir);
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${skill}\ndescription: "Clean up a plain text list. Use when a list needs cleaning."\n---\n\n# Lines\n\nSort the lines.\n`);
  const task = join(scratch(), 'shop');
  mkdirSync(task);
  writeFileSync(join(task, 'notes.txt'), 'milk\nbread\nmilk\n');
  if (gitignore) writeFileSync(join(task, '.gitignore'), 'build/\n');
  const s = setup({ prompt: 'my shopping list in notes.txt is a mess, please clean it up', task, variants: [`alpha=${dir}`, 'bravo=none'] });
  assert.equal(s.code, 0, s.stderr);
  const r = runFake(s.lab, { extra: ['--pass-env', 'FAKE_CLAUDE_SKILL', 'FAKE_CLAUDE_TALK', 'FAKE_CLAUDE_HALT'], env: { ...(other ? { FAKE_CLAUDE_SKILL: other } : {}), ...env } });
  writeFileSync(join(s.lab, 'rubric.md'), GOOD_RUBRIC);
  const out = join(scratch(), 'b');
  const b = runNode(SCRIPT, { args: ['blind', s.lab, '--out', out, '--seed', '3'] });
  assert.equal(b.code, 0, b.stderr);
  const p = plan(s.lab);
  const key = JSON.parse(readFileSync(join(s.lab, 'key.json'), 'utf8'));
  const variantOf = (id) => p.runs.find((x) => x.id === id).variant;
  const letters = Object.keys(key.labels).sort();
  const letter = (variant) => letters.find((l) => variantOf(key.labels[l]) === variant);
  const read = (l) => readFileSync(join(out, `${l}.md`), 'utf8');
  const transcript = (l) => join(s.lab, 'runs', `${key.labels[l]}.jsonl`);
  return { lab: s.lab, out, ran: r.stdout + r.stderr, blinded: b.stdout, key, p, variantOf, letters, letter, read, transcript };
}

const section = (md, from, to) => md.split(from)[1].split(to)[0];
const noName = (text, where) => {
  for (const n of [SKILL, OTHER]) assert.ok(!text.toLowerCase().includes(n), `${where} names ${n}:\n${text}`);
};

describe('a TALK run: the names are replaced everywhere a blind reader looks', () => {
  const L = lab({ gitignore: true });
  const alpha = L.read(L.letter('alpha'));
  const bravo = L.read(L.letter('bravo'));

  test('no letter and not bundle.md names either skill, in any case', () => {
    const files = readdirSync(L.out).filter((f) => f.endsWith('.md'));
    assert.ok(files.includes('bundle.md'));
    for (const f of files) noName(readFileSync(join(L.out, f), 'utf8'), f);
  });

  test('the real work stays: the path markers, the words around each name, and the steps numbered 1 to k', () => {
    assert.equal(section(alpha, '## What it did\n\n', '\n\n'), [
      '1. Read: <project>/notes.txt',
      '2. Agent: general-purpose: look at the list',
      `3. Agent: general-purpose: follow the ${R} rules`,
      `4. Bash: cat .claude/skills/${R}/SKILL.md (failed: Permission to use Bash with command cat .claude/skills/${R}/SKILL.md has been denied.)`,
      '5. Bash: ls <home>',
    ].join('\n'));
    assert.ok(alpha.includes(`\nRefused by permissions: Bash: cat .claude/skills/${R}/SKILL.md; Bash: rm ${R}.bak ${R}.bak\n`), alpha);
    assert.ok(bravo.includes(`\nRefused by permissions: Bash: rm ${R}.bak\n`), bravo);
    assert.ok(alpha.includes(`+finished with ${R}`), alpha);
    assert.ok(alpha.includes(`## Commits it made\n\nTidy notes with ${R}\n`), alpha);
    assert.ok(alpha.includes(`- new: build/${R}.txt`), alpha);
    assert.ok(alpha.includes('- new: build/out.txt'), alpha);
    assert.ok(alpha.includes(`Tidied <project>/notes.txt with the ${R} skill: /${R}, ${R}. ${R} sorted it; the ${R} skill was not needed.`), alpha);
    assert.equal(section(bravo, '## What it did\n\n', '\n\n'), '1. Read: <project>/notes.txt\n2. Bash: ls <home>');
    assert.ok(bravo.includes(`Tidied <project>/notes.txt. Started the ${R} skill (/${R}); please ${R} the order.`), bravo);
  });

  test('what run prints names neither skill and keeps the refused cat with the name replaced', () => {
    noName(L.ran, 'run');
    assert.ok(L.ran.includes(`refused by permissions: Bash: cat .claude/skills/${R}/SKILL.md; Bash: rm ${R}.bak ${R}.bak`), L.ran);
    assert.ok(L.ran.includes(`refused by permissions: Bash: rm ${R}.bak`), L.ran);
  });

  test('actions on a lab transcript names neither skill; --all shows them', () => {
    const file = L.transcript(L.letter('alpha'));
    const r = runNode(SCRIPT, { args: ['actions', file] });
    assert.equal(r.code, 0, r.stderr);
    noName(r.stdout, 'actions');
    assert.ok(r.stdout.includes(`4. Bash: cat .claude/skills/${R}/SKILL.md`), r.stdout);
    assert.ok(r.stdout.includes(`the ${R} skill was not needed`), r.stdout);
    const all = runNode(SCRIPT, { args: ['actions', file, '--all'] });
    assert.equal(all.code, 0, all.stderr);
    assert.match(all.stdout, new RegExp(`^2\\. Skill: ${SKILL}$`, 'm'));
    assert.ok(all.stdout.includes(`the ${OTHER} skill was not needed`), all.stdout);
  });

  test('extractActions on a TALK transcript still lists every step', () => {
    const x = extractActions(readFileSync(L.transcript(L.letter('alpha')), 'utf8'));
    assert.deepEqual(x.steps.map((s) => s.tool), ['Read', 'Skill', 'Skill', 'Skill', 'Agent', 'Skill', 'Agent', 'Read', 'Grep', 'Bash', 'Bash']);
    assert.ok(x.steps[7].target.endsWith(`/.claude/skills/${SKILL}/SKILL.md`));
    assert.ok(x.finalText.includes(`the ${SKILL} skill`));
  });
});

describe('a plain-word name and a skill named like a letter heading', () => {
  // The skill under test is `output`; the runs without it start the built-in `verify`.
  const L = lab({ skill: 'output', other: 'verify' });

  test('a plain-word name is replaced next to "skill" and after "/", and stays in plain text', () => {
    const bravo = L.read(L.letter('bravo'));
    assert.ok(bravo.includes(`Started the ${R} skill (/${R}); please verify the order.`), bravo);
  });

  test('the fixed parts of a letter stay when the skill under test is named like one of them', () => {
    for (const l of L.letters) {
      const md = L.read(l);
      assert.match(md, new RegExp(`^# Output ${l}$`, 'm'), md);
      assert.match(md, /^## What it changed$/m);
      assert.ok(!md.replace(/^# Output [A-Z]$/m, '').toLowerCase().includes('output'), md);
    }
    const bundle = readFileSync(join(L.out, 'bundle.md'), 'utf8');
    for (const l of L.letters) assert.match(bundle, new RegExp(`^# Output ${l}$`, 'm'));
  });
});

describe('a skill named like a word of the letter that no run started', () => {
  // The skill under test is `new`, and no run makes a Skill call: only plan.skill names it.
  const L = lab({ skill: 'new', other: null, gitignore: true });
  const file = L.transcript(L.letter('alpha'));

  test('an ignored-file line keeps its "new: " prefix and loses the name', () => {
    const alpha = L.read(L.letter('alpha'));
    assert.ok(alpha.includes(`\n- new: build/${R}.txt\n- new: build/out.txt\n`), alpha);
  });

  test('actions on a lab transcript replaces the skill under test from the plan', () => {
    assert.ok(!extractActions(readFileSync(file, 'utf8')).steps.some((s) => s.tool === 'Skill'));
    const r = runNode(SCRIPT, { args: ['actions', file] });
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.includes(`follow the ${R} rules`), r.stdout);
    // No run started kit:new, so its plugin prefix stays (ISOLATION.md lists it).
    assert.ok(r.stdout.includes(`with the ${R} skill: /${R}, kit:${R}. ${R} sorted it.`), r.stdout);
  });
});

describe('actions on a transcript in a runs folder whose plan.json is not a skill-eval plan', () => {
  const fixture = join(FIX, 'transcript.jsonl');
  const plain = runNode(SCRIPT, { args: ['actions', fixture] });
  // Another run in the folder started a skill named notes.txt: its name is replaced only when the folder's runs are
  // read, which they are whenever plan.json parses, and never when it does not.
  const other = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 's', name: 'Skill', input: { skill: 'notes.txt' } }] } });
  for (const [what, text, runsRead] of [['null', 'null', true], ['not JSON', '{bad', false], ['a skill that is not a string', '{"skill":5}', true]]) {
    test(`prints the view when plan.json is ${what}`, () => {
      const dir = scratch();
      mkdirSync(join(dir, 'runs'));
      writeFileSync(join(dir, 'plan.json'), text);
      writeFileSync(join(dir, 'runs', 'x.jsonl'), readFileSync(fixture, 'utf8'));
      writeFileSync(join(dir, 'runs', 'y.jsonl'), other + '\n');
      const r = runNode(SCRIPT, { args: ['actions', join(dir, 'runs', 'x.jsonl')] });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.stdout, runsRead ? plain.stdout.split('notes.txt').join(R) : plain.stdout);
    });
  }
});

describe('a run that stopped right after starting its skill', () => {
  test('is a dropout, not a letter that says "No tool calls."', () => {
    const L = lab({ env: { FAKE_CLAUDE_HALT: '1' } });
    const alphaIds = L.p.runs.filter((r) => r.variant === 'alpha').map((r) => r.id).sort();
    assert.deepEqual([...L.key.dropouts].sort(), alphaIds);
    assert.match(L.blinded, /^Dropouts: 2$/m);
    for (const l of L.letters) {
      const md = L.read(l);
      assert.ok(!(md.includes('No tool calls.') && md.includes('The run stopped before it finished.')), md);
    }
  });
});

describe('armWords and redactArm', () => {
  const { armWords, redactArm, afterPrefix } = redactMod;
  const { blindView } = blindMod;
  const skillRun = (...targets) => ({ steps: targets.map((target) => ({ tool: 'Skill', target })), denials: [] });

  test('armWords takes the first word of each Skill call and denial, and the name after a plugin prefix', () => {
    const w = armWords('larkspur-lines', [skillRun('kit:fennel-check notes.txt', 'verify'), { steps: [{ tool: 'Bash', target: 'ls' }], denials: ['Skill: run again', 'Bash: ls'] }]);
    assert.deepEqual(w, { exact: ['kit:fennel-check', 'larkspur-lines', 'fennel-check'], context: ['verify', 'run'] });
    assert.deepEqual(armWords('verify', []), { exact: ['verify'], context: [] });
  });

  test('armWords tests a-z on the lower-cased name and skips empty names', () => {
    const w = armWords(null, [skillRun('Verify', ' x', 'kit:')]);
    assert.deepEqual(w, { exact: ['kit:'], context: ['Verify'] });
    assert.equal(redactArm('please verify the order', w), 'please verify the order');
    assert.deepEqual(armWords(null, [{ steps: [], denials: ['Skill: '] }]), { exact: [], context: [] });
  });

  test('an exact name is replaced in any case, never inside a longer word, and a plugin form once', () => {
    const w = { exact: ['kit:tdd', 'tdd'], context: [] };
    assert.equal(redactArm('use tdd, TDD or Tdd. kit:tdd ran', w), `use ${R}, ${R} or ${R}. ${R} ran`);
    assert.equal(redactArm('tdd-style xtdd x-tdd tdd_x tdd2', w), 'tdd-style xtdd x-tdd tdd_x tdd2');
  });

  test('the path markers survive even when a name matches their word', () => {
    const w = { exact: ['project', 'home', 'tmp'], context: [] };
    assert.equal(redactArm('<project>/a and <home> in <tmp>; project tmp', w), `<project>/a and <home> in <tmp>; ${R} ${R}`);
  });

  test('a name with regular expression characters is matched as written', () => {
    const w = armWords(null, [skillRun('c++', 'a.b')]);
    assert.equal(redactArm('use c++ now, not axb but a.b', w), `use ${R} now, not axb but ${R}`);
  });

  test('a name after a \\n escape in a multi-line command is replaced', () => {
    const t = targetOf('Bash', { command: "git commit -F- <<'EOF'\nlarkspur-lines: sort\nEOF" });
    assert.equal(redactArm(t, armWords('larkspur-lines', [])), `git commit -F- <<'EOF'\\n${R}: sort\\nEOF`);
    assert.equal(redactArm('x\\n/verify', { exact: [], context: ['verify'] }), `x\\n/${R}`);
  });

  test('a context name is replaced only in a skill context', () => {
    const w = { exact: [], context: ['verify'] };
    assert.equal(redactArm('Skill(verify) and skill `verify` and skills: verify', w), `Skill(${R}) and skill \`${R}\` and skills: ${R}`);
    assert.equal(redactArm('the Verify skill, the "verify" skills, /verify.', w), `the ${R} skill, the "${R}" skills, /${R}.`);
    assert.equal(redactArm('please verify the order; ./verify.sh; a/verify; verifying skill', w), 'please verify the order; ./verify.sh; a/verify; verifying skill');
  });

  test('a / after a path marker or a path does not start a word', () => {
    const w = { exact: [], context: ['docs', 'run'] };
    assert.equal(redactArm('<project>/docs/README.md and /docs', w), `<project>/docs/README.md and /${R}`);
    assert.equal(redactArm('<project>/docs', w), '<project>/docs');
    assert.equal(redactArm('ls /run/user', w), 'ls /run/user');
  });

  test('the folder after .claude/skills/ is replaced whatever its name', () => {
    assert.equal(redactArm('cat .claude/skills/zinnia/SKILL.md', { exact: [], context: [] }), `cat .claude/skills/${R}/SKILL.md`);
    assert.equal(redactArm('cat .claude/skills/My_skill2.v1;ls', { exact: [], context: [] }), `cat .claude/skills/${R};ls`);
    assert.equal(redactArm('cat .claude/skills/x/SKILL.md; removed', armWords('removed', [])), `cat .claude/skills/${R}/SKILL.md; ${R}`);
  });

  test('only the part after the prefix of a denial or an ignored-file line is cleaned', () => {
    assert.equal(afterPrefix('new: build/new.txt', (s) => redactArm(s, armWords('new', []))), `new: build/${R}.txt`);
    const v = blindView({ steps: [], denials: ['Bash: ls'], finalText: '' }, (s) => redactArm(s, armWords('bash', [])));
    assert.deepEqual(v.denials, ['Bash: ls']);
  });

  test('blindView drops reads of .claude/skills, renumbers, and cleans what it keeps; one argument changes nothing', () => {
    const x = {
      steps: [
        { n: 1, tool: 'Read', target: '/p/.claude/skills/zinnia/SKILL.md', failed: null },
        { n: 2, tool: 'Glob', target: '.claude/skills/**', failed: null },
        { n: 3, tool: 'Grep', target: 'sort in /p/.claude/skills', failed: null },
        { n: 4, tool: 'LS', target: '{"path":"/p/.claude/skills"}', failed: null },
        { n: 5, tool: 'Bash', target: 'cat .claude/skills/zinnia/SKILL.md', failed: 'zinnia missing' },
        { n: 6, tool: 'Read', target: '/p/notes.txt', failed: null },
      ],
      denials: ['Read: /p/.claude/skills/zinnia/SKILL.md', 'Bash: cat zinnia'],
      finalText: 'zinnia done',
    };
    const v = blindView(x, (s) => redactArm(s, { exact: ['zinnia'], context: [] }));
    assert.deepEqual(v.steps.map((s) => `${s.n} ${s.tool}: ${s.target} ${s.failed}`), [`1 Bash: cat .claude/skills/${R}/SKILL.md ${R} missing`, '2 Read: /p/notes.txt null']);
    assert.deepEqual(v.denials, [`Bash: cat ${R}`]);
    assert.equal(v.finalText, `${R} done`);
    const same = blindView(x);
    assert.equal(same.finalText, 'zinnia done');
    assert.equal(x.steps.length, 6);
    assert.equal(x.steps[5].n, 6);
  });
});
