// The Skills Bench engine tasks (apps/skills-bench/engine/tasks.mjs): a registry skill's tasks in the Q45 format, with
// the rules contract 1 kept, the pilot's rules it dropped (apps/skills-bench/engine/REGISTRY.md), and task ids checked
// across the registry. Every test works on a copy of the fixture tasks in a temporary folder.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, cpSync, rmSync, renameSync, symlinkSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { repo, tempDir } from './helpers.mjs';
import { loadRegistry } from '../apps/skills-bench/engine/registry.mjs';
import { loadTasks, loadAllTasks } from '../apps/skills-bench/engine/tasks.mjs';

const FIX = repo('tests', 'fixtures', 'skills-bench', 'engine', 'registry');
const SKILL = { folder: join(FIX, 'skills', 'kettle') };

function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
/** A copy of the fixture's kettle tasks in <root>/tasks/kettle with patch(dir) applied: { root, dir }. */
function copyTasks(patch = () => {}) {
  const root = tempDir('kettle-');
  const dir = join(root, 'tasks', 'kettle');
  cpSync(join(FIX, 'tasks', 'kettle'), dir, { recursive: true });
  patch(dir);
  return { root, dir };
}
const entry = (tasksDir, name = 'kettle') => ({ name, from: SKILL, tasksDir });
const TASK = 'brew-time';
const patchTask = (change) => (dir) => {
  const f = join(dir, TASK, 'task.json');
  writeFileSync(f, JSON.stringify(change(JSON.parse(readFileSync(f, 'utf8'))), null, 2));
};
const set = (fields) => patchTask((t) => ({ ...t, ...fields }));
const prompt = (text) => (dir) => writeFileSync(join(dir, TASK, 'prompt.txt'), text);
const startFile = (rel, text = 'x = 1\n') => (dir) => write(join(dir, TASK, 'start', rel), text);
const both = (...patches) => (dir) => { for (const p of patches) p(dir); };

function load(patch, { name = 'kettle', root } = {}) {
  const c = copyTasks(patch);
  return loadTasks(entry(c.dir, name), { root: root ?? c.root });
}
function accepts(patch, opts) {
  const r = load(patch, opts);
  assert.deepEqual(r.problems, []);
  assert.equal(r.tasks.length, 1);
  return r;
}
function refuses(patch, re, opts) {
  const r = load(patch, opts);
  assert.ok(r.problems.some((p) => re.test(p)), `no problem matches ${re}: ${JSON.stringify(r.problems)}`);
  return r;
}

describe('loadTasks', () => {
  test('loads the fixture task with every field, the grader and the rubric', () => {
    const dir = join(FIX, 'tasks', 'kettle');
    const r = loadTasks(entry(dir));
    assert.deepEqual(r, {
      tasks: [{
        id: 'brew-time', skill: 'kettle', difficulty: 'simple', slug: 'tea-timer',
        summary: 'Make brew_seconds in brewer/timer.py return the steeping time for green tea.',
        allowTools: ['Bash(python3 *)'], allowWords: [], timeoutMin: 15,
        dir: join(dir, TASK), startDir: join(dir, TASK, 'start'), promptFile: join(dir, TASK, 'prompt.txt'),
        prompt: 'Green tea comes out bitter: brew_seconds in brewer/timer.py gives 300 for it. It should be 120. Please fix it.',
        grader: join(dir, 'grade.mjs'), rubric: join(dir, 'rubric.md'),
      }],
      problems: [],
      warnings: [],
    });
  });

  test('rubric.md is optional: rubric is null without one', () => {
    const r = accepts((dir) => rmSync(join(dir, 'rubric.md')));
    assert.equal(r.tasks[0].rubric, null);
  });

  test('a skill with no task folders gives a warning, not a problem', () => {
    const r = load((dir) => rmSync(join(dir, TASK), { recursive: true }));
    assert.deepEqual(r.problems, []);
    assert.equal(r.tasks.length, 0);
    assert.match(r.warnings.join('\n'), /kettle has no task folders in /);
  });

  test('a missing tasks folder is a problem', () => {
    const r = loadTasks(entry(join(tempDir('kettle-'), 'gone')));
    assert.match(r.problems.join('\n'), /kettle: tasks folder .*gone is missing/);
  });
});

describe('contract 1 rules the engine no longer applies', () => {
  test('timeoutMin is any whole number from 1 to 120, whatever the difficulty', () => {
    for (const timeoutMin of [1, 15, 30, 45, 120]) {
      for (const difficulty of ['simple', 'complex']) accepts(set({ timeoutMin, difficulty }));
    }
  });

  test('allowWords is any subset of META_WORDS, used for the prompt and the start/ names', () => {
    accepts(both(set({ allowWords: ['score'] }), prompt('Keep the score of each brew.\n'), startFile('scores.py')));
    accepts(both(set({ allowWords: ['test', 'eval'] }), prompt('Run the tests, then eval the timer.\n'), startFile('timer_test.py')));
    accepts(set({ allowWords: [...['eval', 'test', 'judge', 'rubric', 'benchmark', 'candidate', 'experiment', 'score', 'compare', 'arena']] }));
  });

  test('the Node base tools are not required: allowTools is any list of non-empty strings', () => {
    accepts(set({ allowTools: [] }));
    accepts(set({ allowTools: ['Bash(cargo build)', 'Bash(go vet ./...)'] }));
  });

  test('a skill named tdd needs neither "test" in allowWords nor interface', () => {
    const r = accepts(set({ skill: 'tdd', allowWords: [] }), { name: 'tdd' });
    assert.equal(r.tasks[0].skill, 'tdd');
  });

  test('a skill named bug-fix needs no Bash(npm test *), and maxFixLines is not read', () => {
    accepts(set({ skill: 'bug-fix', allowTools: ['Bash(python3 *)'], maxFixLines: 'many' }), { name: 'bug-fix' });
  });

  test('start/ needs no package.json, and one with dependencies is allowed', () => {
    accepts();
    accepts(startFile('package.json', JSON.stringify({ scripts: { test: 'jest' }, dependencies: { leftpad: '1.0.0' } })));
  });

  test('no control field, no 2/2/1 count warning', () => {
    const r = accepts(set({ control: 'sometimes' }));
    assert.deepEqual(r.warnings, []);
  });
});

describe('contract 1 rules the engine keeps', () => {
  test('the id equals the folder name, with lowercase letters, digits and -', () => {
    refuses(set({ id: 'brew-tea' }), /task kettle\/brew-time: task\.json id is "brew-tea", not the folder name/);
    refuses(both(set({ id: 'Brew_Time' }), (dir) => renameSync(join(dir, TASK), join(dir, 'Brew_Time'))), /task kettle\/Brew_Time: a task id has only lowercase letters, digits and -/);
  });

  test('task.json is a readable JSON object', () => {
    refuses((dir) => rmSync(join(dir, TASK, 'task.json')), /task\.json is missing or not JSON/);
    refuses((dir) => writeFileSync(join(dir, TASK, 'task.json'), '{ not json'), /task\.json is missing or not JSON/);
    refuses((dir) => writeFileSync(join(dir, TASK, 'task.json'), '[]'), /task\.json must be a JSON object/);
  });

  test('skill equals the registry name', () => {
    refuses(set({ skill: 'ladle' }), /task\.json skill is "ladle", not kettle/);
  });

  test('difficulty is simple, medium or complex', () => {
    for (const difficulty of ['simple', 'medium', 'complex']) accepts(set({ difficulty }));
    refuses(set({ difficulty: 'hard' }), /difficulty must be one of simple, medium, complex/);
  });

  test('slug has letters, digits and - only, and no META_WORDS, whatever allowWords says', () => {
    accepts(set({ slug: 'Tea-Timer2' }));
    refuses(set({ slug: 'tea timer' }), /slug has only letters, digits and -/);
    refuses(set({ slug: 7 }), /slug has only letters, digits and -/);
    refuses(set({ slug: 'score-board', allowWords: ['score'] }), /slug score-board has a word a run must not see \(score\)/);
  });

  test('summary is one line', () => {
    refuses(set({ summary: 'one\ntwo' }), /summary must be one line/);
    refuses(set({ summary: ' ' }), /summary must be one line/);
  });

  test('allowTools is a list of non-empty strings', () => {
    for (const allowTools of [[''], [' '], [3], 'Bash(node *)', undefined]) {
      refuses(set({ allowTools }), /allowTools must be a list of tool rules, each a non-empty string/);
    }
  });

  test('allowWords is a list of META_WORDS', () => {
    for (const allowWords of [['kettle'], 'test', undefined]) refuses(set({ allowWords }), /allowWords must be a list of words from eval, test/);
  });

  test('timeoutMin outside 1 to 120 or not whole is refused', () => {
    for (const timeoutMin of [0, 121, 1.5, '15', undefined]) refuses(set({ timeoutMin }), /timeoutMin must be a whole number from 1 to 120/);
  });

  test('prompt.txt is not empty, does not start with / and holds no META_WORDS outside allowWords', () => {
    refuses((dir) => rmSync(join(dir, TASK, 'prompt.txt')), /prompt\.txt is missing or empty/);
    refuses(prompt(' \n'), /prompt\.txt is missing or empty/);
    refuses(prompt('/kettle fix the timer\n'), /prompt\.txt starts with \/, a slash command/);
    refuses(prompt('Fix the timer and run the tests.\n'), /prompt\.txt has test; only the words in allowWords \(none\) may be in it/);
    refuses(both(set({ allowWords: ['test'] }), prompt('Keep the score and run the tests.\n')), /prompt\.txt has score; only the words in allowWords \(test\) may be in it/);
  });

  test('start/ exists, with no link, no inherited config and no META_WORD name outside allowWords', () => {
    refuses((dir) => rmSync(join(dir, TASK, 'start'), { recursive: true }), /task kettle\/brew-time: start\/ is missing/);
    refuses((dir) => symlinkSync('brewer/timer.py', join(dir, TASK, 'start', 'alias.py')), /start\/alias\.py is a link/);
    for (const name of ['.git', '.claude', 'CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md']) {
      refuses(startFile(`brewer/${name}`), new RegExp(`start/brewer/${name.replace('.', '\\.')} may not be in a task`));
    }
    refuses(startFile('brewer/timer_test.py'), /start\/brewer\/timer_test\.py has a name with test/);
    refuses(startFile('judging/notes.md'), /start\/judging has a name with judge/);
    refuses(both(set({ allowWords: ['test'] }), startFile('scoreboard.py')), /start\/scoreboard\.py has a name with score/);
  });

  test('start/ itself is not a link, and nothing behind such a link is read', () => {
    const outside = tempDir('kettle-outside-');
    write(join(outside, 'judge.py'), 'x = 1\n');
    const r = refuses((dir) => {
      rmSync(join(dir, TASK, 'start'), { recursive: true });
      symlinkSync(outside, join(dir, TASK, 'start'));
    }, /task kettle\/brew-time: start is a link/);
    assert.equal(r.tasks.length, 0);
    assert.ok(!r.problems.some((p) => /judge/.test(p)), JSON.stringify(r.problems));
  });

  test('no file or folder of a task folder is a link: task.json, prompt.txt, hidden files', () => {
    // Read through the link, each outside file would add a problem of its own: a word a run must not see, two lines.
    const outside = tempDir('kettle-outside-');
    write(join(outside, 'prompt.txt'), 'Judge the kettle.\n');
    const task = JSON.parse(readFileSync(join(FIX, 'tasks', 'kettle', TASK, 'task.json'), 'utf8'));
    write(join(outside, 'task.json'), JSON.stringify({ ...task, summary: 'one\ntwo' }));
    const swap = (rel) => (dir) => { rmSync(join(dir, TASK, rel)); symlinkSync(join(outside, rel), join(dir, TASK, rel)); };
    assert.deepEqual(load(swap('prompt.txt')).problems, ['task kettle/brew-time: prompt.txt is a link']);
    assert.deepEqual(load(swap('task.json')).problems, ['task kettle/brew-time: task.json is a link']);
    refuses((dir) => { mkdirSync(join(dir, TASK, 'hidden')); symlinkSync(join(outside, 'prompt.txt'), join(dir, TASK, 'hidden', 'notes.md')); }, /task kettle\/brew-time: hidden\/notes\.md is a link/);
  });

  test('no entry of the tasks folder is a link: a task folder, grade.mjs, rubric.md', () => {
    const outside = tempDir('kettle-outside-');
    cpSync(join(FIX, 'tasks', 'kettle'), outside, { recursive: true });
    const swap = (rel) => (dir) => { rmSync(join(dir, rel), { recursive: true }); symlinkSync(join(outside, rel), join(dir, rel)); };
    let r = refuses(swap(TASK), /kettle: .*brew-time is a link/);
    assert.equal(r.tasks.length, 0);
    refuses(swap('grade.mjs'), /kettle: .*grade\.mjs is a link/);
    r = refuses(swap('rubric.md'), /kettle: .*rubric\.md is a link/);
    assert.equal(r.tasks.length, 1);
  });

  test('grade.mjs exists in the tasks folder', () => {
    refuses((dir) => rmSync(join(dir, 'grade.mjs')), /kettle: .*grade\.mjs is missing/);
  });

  test('rubric.md, when present, has 3 to 6 criteria and only numbered criteria lines and HTML comments', () => {
    refuses((dir) => writeFileSync(join(dir, 'rubric.md'), '1. One.\n2. Two.\n3. Three.\nA stray line.\n'), /rubric\.md: only numbered criteria lines and HTML comments may be in it, not: A stray line\./);
    refuses((dir) => writeFileSync(join(dir, 'rubric.md'), '<!-- note -->\n1. One.\n2. Two.\n'), /rubric\.md: the rubric has 2 numbered criteria; it needs 3 to 6/);
  });

  test('inside the repository, every file of a task and the grader and rubric are under 20,000 bytes', () => {
    const big = 'x'.repeat(20_001);
    refuses(startFile('brewer/big.py', big), /task kettle\/brew-time: start\/brewer\/big\.py is 20001 bytes, over 20000/);
    refuses((dir) => write(join(dir, TASK, 'hidden', 'big.txt'), big), /hidden\/big\.txt is 20001 bytes, over 20000/);
    refuses((dir) => writeFileSync(join(dir, 'grade.mjs'), `// ${big}\n`), /grade\.mjs is 20005 bytes, over 20000/);
    refuses((dir) => writeFileSync(join(dir, 'rubric.md'), `<!-- ${big} -->\n1. One.\n2. Two.\n3. Three.\n`), /rubric\.md is 20037 bytes, over 20000/);
    refuses(startFile('brewer/edge.py', 'x'.repeat(20_000)), /start\/brewer\/edge\.py is 20000 bytes, at 20000; a file must be under 20000/);
    accepts(startFile('brewer/edge.py', 'x'.repeat(19_999)));
  });

  test('outside the repository the size rule does not apply', () => {
    accepts(startFile('brewer/big.py', 'x'.repeat(20_001)), { root: tempDir('kettle-elsewhere-') });
  });

  test('a task with a problem is left out of tasks, and every problem is listed', () => {
    const r = load(set({ difficulty: 'hard', slug: 'tea timer', timeoutMin: 0 }));
    assert.equal(r.tasks.length, 0);
    assert.equal(r.problems.length, 3);
  });
});

describe('loadAllTasks', () => {
  test('finds a task id used by two skills', () => {
    const one = copyTasks();
    const ladle = join(one.root, 'tasks', 'ladle');
    cpSync(one.dir, ladle, { recursive: true });
    patchTask((t) => ({ ...t, skill: 'ladle' }))(ladle);
    const registry = { file: join(one.root, 'registry.json'), skills: [entry(one.dir), entry(ladle, 'ladle')] };
    const r = loadAllTasks(registry, { root: one.root });
    assert.equal(r.tasks.length, 2);
    assert.deepEqual(r.problems, ['task id brew-time is used by kettle and ladle; ids name the lab folders, so they must differ']);
  });

  test('gathers the problems and warnings of every skill', () => {
    const one = copyTasks(set({ difficulty: 'hard' }));
    const empty = join(one.root, 'tasks', 'ladle');
    mkdirSync(empty);
    writeFileSync(join(empty, 'grade.mjs'), '');
    const r = loadAllTasks({ skills: [entry(one.dir), entry(empty, 'ladle')] }, { root: one.root });
    assert.equal(r.tasks.length, 0);
    assert.match(r.problems.join('\n'), /task kettle\/brew-time: difficulty must be one of/);
    assert.match(r.warnings.join('\n'), /ladle has no task folders/);
  });

  test('the real registry gives the 10 real tasks with no problems and no warnings', () => {
    const r = loadAllTasks(loadRegistry(repo('apps', 'skills-bench', 'registry.json')));
    assert.deepEqual(r.problems, []);
    assert.deepEqual(r.warnings, []);
    assert.equal(r.tasks.length, 10);
    const folders = (skill) => readdirSync(repo('apps', 'skills-bench', 'tasks', skill), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `${skill}/${e.name}`);
    assert.deepEqual(r.tasks.map((t) => `${t.skill}/${t.id}`).sort(), [...folders('tdd'), ...folders('bug-fix')].sort());
    for (const t of r.tasks) {
      assert.equal(t.grader, repo('apps', 'skills-bench', 'tasks', t.skill, 'grade.mjs'));
      assert.equal(t.rubric, repo('apps', 'skills-bench', 'tasks', t.skill, 'rubric.md'));
    }
  });
});
