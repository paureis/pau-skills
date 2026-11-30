// The Skills Bench engine's throwaway run folders (apps/skills-bench/engine/isolation.mjs): how one is made, what is
// kept of it, and that only a folder made here is ever removed. Every folder is made under a private temp folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, rmSync, realpathSync, cpSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeRunFolder, saveProduced, removeRunFolder } from '../apps/skills-bench/engine/isolation.mjs';
import { findMetaWords } from '../skills/verification/skill-eval/skill-eval-core.mjs';
import { gitEnv } from '../skills/verification/skill-eval/skill-eval-files.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, 'fixtures', 'skills-bench', 'engine', 'adapter');
const START = join(FIX, 'start');
const SKILL = join(FIX, 'skill');
const SKILL_REL = '.claude/skills/tidy-notes';
const saved = process.env.TMPDIR;
let TMP;

before(() => {
  TMP = realpathSync(mkdtempSync(join(tmpdir(), 'q-')));
  process.env.TMPDIR = TMP;
});
after(() => {
  if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved;
  rmSync(TMP, { recursive: true, force: true });
});

const gitIn = (cwd, args) => spawnSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'commit.gpgsign=false', ...args], { cwd, env: gitEnv(), encoding: 'utf8' });
const install = (project) => cpSync(SKILL, join(project, SKILL_REL), { recursive: true });
const make = (o = {}) => makeRunFolder({ startDir: START, slug: 'notes', install, ...o });

/** Runs fn with TMPDIR pointed at a new folder `name` under the private temp folder, removed afterwards. */
function underTemp(name, fn) {
  const dir = join(TMP, name);
  mkdirSync(dir, { recursive: true });
  process.env.TMPDIR = dir;
  try { return fn(dir); } finally { process.env.TMPDIR = TMP; rmSync(join(TMP, name.split('/')[0]), { recursive: true, force: true }); }
}

test('makeRunFolder: a root under the temp folder, the project and HOME in it, the skill in the base commit', () => {
  const r = make();
  try {
    assert.equal(dirname(r.root), TMP);
    assert.equal(r.project, join(r.root, 'notes'));
    assert.equal(r.home, join(r.root, 'home'));
    assert.deepEqual(readdirSync(r.home), []);
    assert.deepEqual(findMetaWords(r.project), []);
    assert.match(r.base, /^[0-9a-f]{40,64}$/);
    assert.equal(gitIn(r.project, ['rev-parse', 'HEAD']).stdout.trim(), r.base);
    const files = gitIn(r.project, ['ls-tree', '-r', '--name-only', r.base]).stdout.split('\n').filter(Boolean);
    assert.deepEqual(files.sort(), [`${SKILL_REL}/SKILL.md`, 'notes.txt', 'src/one.js']);
    assert.equal(gitIn(r.project, ['status', '--porcelain']).stdout, '');
    assert.equal(gitIn(r.project, ['symbolic-ref', 'HEAD']).stdout.trim(), 'refs/heads/main');
    assert.equal(gitIn(r.project, ['log', '-1', '--format=%an <%ae>']).stdout.trim(), 'Sam Rivera <sam@example.com>');
  } finally { removeRunFolder(r.root); }
  assert.equal(existsSync(r.root), false);
});

test('makeRunFolder: a project named home gets home-folder for its HOME; no start folder makes an empty project', () => {
  const r = makeRunFolder({ slug: 'home' });
  try {
    assert.equal(r.home, join(r.root, 'home-folder'));
    assert.deepEqual(readdirSync(r.project), ['.git']);
    assert.match(r.base, /^[0-9a-f]{40,64}$/);
  } finally { removeRunFolder(r.root); }
});

test('makeRunFolder retries a temp name that holds a meta word, through the injected name source', () => {
  const tried = [];
  const mkdtemp = (prefix) => {
    const d = tried.length === 0 ? `${prefix}test01` : mkdtempSync(prefix);
    if (tried.length === 0) mkdirSync(d);
    tried.push(d);
    return d;
  };
  const r = make({ mkdtemp });
  try {
    assert.equal(tried.length, 2);
    assert.equal(existsSync(tried[0]), false);
    assert.equal(r.root, realpathSync(tried[1]));
    assert.deepEqual(findMetaWords(r.project), []);
  } finally { removeRunFolder(r.root); }
});

test('makeRunFolder gives up after a number of meta word names and leaves none behind', () => {
  let i = 0;
  const mkdtemp = (prefix) => { const d = `${prefix}score${i++}`; mkdirSync(d); return d; };
  assert.throws(() => make({ mkdtemp }), /neutral/);
  assert.ok(i > 1);
  assert.deepEqual(readdirSync(TMP), []);
});

test('makeRunFolder refuses a meta word anywhere in the path: the slug or the temp folder', () => {
  assert.throws(() => make({ slug: 'fix-tests' }), /"test"/);
  underTemp('judge-room', (dir) => {
    assert.throws(() => make(), /"judge"/);
    assert.deepEqual(readdirSync(dir), []);
  });
});

test('makeRunFolder refuses a root under a folder with CLAUDE.md, AGENTS.md or .claude, and leaves nothing behind', () => {
  for (const [name, put] of [['CLAUDE.md', writeFileSync], ['AGENTS.md', writeFileSync], ['.claude', mkdirSync]]) {
    underTemp('up/inner', (dir) => {
      put(join(TMP, 'up', name), ...(put === writeFileSync ? ['x\n'] : []));
      assert.throws(() => make(), new RegExp(name.replace('.', '\\.')));
      assert.deepEqual(readdirSync(dir), []);
    });
  }
});

test('makeRunFolder refuses a path part that starts with -, and a slug that is not a plain name', () => {
  underTemp('-home-user', (dir) => {
    assert.throws(() => make(), /starts with -/);
    assert.deepEqual(readdirSync(dir), []);
  });
  for (const slug of ['-x', '../up', 'a/b', '', '.']) assert.throws(() => make({ slug }), /folder name/);
});

test('makeRunFolder removes the root when install fails', () => {
  assert.throws(() => make({ install: () => { throw new Error('no such skill'); } }), /no such skill/);
  assert.deepEqual(readdirSync(TMP), []);
});

test('saveProduced: the diff and the files hold new files and commits, never .git or the skill, and the index is untouched', () => {
  const r = make();
  const dest = join(TMP, 'kept');
  try {
    appendFileSync(join(r.project, 'notes.txt'), 'c\n');
    writeFileSync(join(r.project, 'committed.txt'), 'made in a commit\n');
    assert.equal(gitIn(r.project, ['add', 'committed.txt']).status, 0);
    assert.equal(gitIn(r.project, ['commit', '-q', '-m', 'Add a file']).status, 0);
    writeFileSync(join(r.project, 'new.txt'), 'brand new\n');
    appendFileSync(join(r.project, SKILL_REL, 'SKILL.md'), 'changed by the run\n');
    const index = () => createHash('sha256').update(readFileSync(join(r.project, '.git', 'index'))).digest('hex');
    const before = [index(), gitIn(r.project, ['status', '--porcelain']).stdout];

    saveProduced({ project: r.project, base: r.base, dest, exclude: [SKILL_REL] });

    assert.deepEqual([index(), gitIn(r.project, ['status', '--porcelain']).stdout], before);
    const diff = readFileSync(join(dest, 'changes.diff'), 'utf8');
    for (const f of ['notes.txt', 'committed.txt', 'new.txt']) assert.match(diff, new RegExp(`b/${f.replace('.', '\\.')}`));
    assert.match(diff, /\+c\n/);
    assert.doesNotMatch(diff, /tidy-notes|changed by the run/);
    const files = join(dest, 'files');
    // The skill's parent folders stay, empty.
    assert.deepEqual(readdirSync(files).sort(), ['.claude', 'committed.txt', 'new.txt', 'notes.txt', 'src']);
    assert.deepEqual(readdirSync(join(files, '.claude', 'skills')), []);
    assert.equal(readFileSync(join(files, 'notes.txt'), 'utf8'), 'b\n\na\nc\n');
    assert.equal(existsSync(join(files, '.git')), false);
  } finally { removeRunFolder(r.root); rmSync(dest, { recursive: true, force: true }); }
});

test('saveProduced refuses a destination inside the run folder and a base that is not a commit ID', () => {
  const r = make();
  try {
    assert.throws(() => saveProduced({ project: r.project, base: r.base, dest: join(r.project, 'out') }), /inside/);
    assert.throws(() => saveProduced({ project: r.project, base: '--output=x', dest: join(TMP, 'kept') }), /commit/);
    assert.equal(existsSync(join(TMP, 'kept')), false);
  } finally { removeRunFolder(r.root); }
});

test('removeRunFolder refuses a folder it did not make, a folder inside one it made, and one it already removed', () => {
  const other = mkdtempSync(join(TMP, 'r-'));
  const r = make();
  try {
    assert.throws(() => removeRunFolder(other), /did not make/);
    assert.ok(existsSync(other));
    assert.throws(() => removeRunFolder(r.project), /did not make/);
    assert.ok(existsSync(r.project));
    removeRunFolder(r.root);
    assert.throws(() => removeRunFolder(r.root), /did not make/);
  } finally { rmSync(other, { recursive: true, force: true }); rmSync(r.root, { recursive: true, force: true }); }
});

test('makeRunFolder refuses an install that returns a promise, and removes the root', () => {
  assert.throws(() => make({ install: async () => {} }), /promise/);
  assert.deepEqual(readdirSync(TMP), []);
});

/** Runs fn with HOME at a temp folder whose .gitconfig ignores .claude/ and sets a hooks folder with a pre-commit hook. */
function withUserGitConfig(fn) {
  const user = join(TMP, 'user');
  const marker = join(user, 'hook-ran');
  mkdirSync(join(user, 'hooks'), { recursive: true });
  writeFileSync(join(user, 'ignore'), '.claude/\n');
  writeFileSync(join(user, 'hooks', 'pre-commit'), `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o755 });
  writeFileSync(join(user, '.gitconfig'), `[core]\n\texcludesFile = ${join(user, 'ignore')}\n\thooksPath = ${join(user, 'hooks')}\n`);
  const keep = Object.fromEntries(['HOME', 'XDG_CONFIG_HOME', 'GIT_CONFIG_GLOBAL'].map((k) => [k, process.env[k]]));
  process.env.HOME = user;
  delete process.env.XDG_CONFIG_HOME;
  delete process.env.GIT_CONFIG_GLOBAL;
  try { return fn(marker); } finally {
    for (const [k, v] of Object.entries(keep)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    rmSync(user, { recursive: true, force: true });
  }
}

test('makeRunFolder and saveProduced never use the user\'s git config: its excludes and hooks', () => {
  withUserGitConfig((marker) => {
    const r = make();
    const dest = join(TMP, 'kept');
    try {
      const files = gitIn(r.project, ['ls-tree', '-r', '--name-only', r.base]).stdout.split('\n');
      assert.ok(files.includes(`${SKILL_REL}/SKILL.md`), files.join(', '));
      writeFileSync(join(r.project, 'new.txt'), 'brand new\n');
      saveProduced({ project: r.project, base: r.base, dest, exclude: [SKILL_REL] });
      assert.match(readFileSync(join(dest, 'changes.diff'), 'utf8'), /b\/new\.txt/);
      assert.equal(existsSync(marker), false, 'the user\'s pre-commit hook ran in the run folder');
    } finally { removeRunFolder(r.root); rmSync(dest, { recursive: true, force: true }); }
  });
});

/** Runs fn with the given environment variables set (undefined removes one), restored afterwards. */
function withEnv(vars, fn) {
  const keep = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const put = (o) => { for (const [k, v] of Object.entries(o)) if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  put(vars);
  try { return fn(); } finally { put(keep); }
}

test('no hook runs in a run folder, not even one a git template puts in .git/hooks', () => {
  const tpl = join(TMP, 'template');
  const marker = join(TMP, 'hook-ran');
  mkdirSync(join(tpl, 'hooks'), { recursive: true });
  writeFileSync(join(tpl, 'hooks', 'pre-commit'), `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o755 });
  try {
    withEnv({ GIT_TEMPLATE_DIR: tpl }, () => removeRunFolder(make().root));
    assert.equal(existsSync(marker), false, 'a hook ran in the run folder');
  } finally { rmSync(tpl, { recursive: true, force: true }); rmSync(marker, { force: true }); }
});

test('git config set through GIT_CONFIG_COUNT in the environment never reaches a run folder', () => {
  const ignore = join(TMP, 'ignore');
  writeFileSync(ignore, '.claude/\n');
  try {
    withEnv({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.excludesFile', GIT_CONFIG_VALUE_0: ignore, GIT_CONFIG_KEY_1: undefined, GIT_CONFIG_VALUE_1: undefined, GIT_CONFIG_KEY_2: undefined, GIT_CONFIG_VALUE_2: undefined }, () => {
      const r = make();
      try {
        const files = gitIn(r.project, ['ls-tree', '-r', '--name-only', r.base]).stdout.split('\n');
        assert.ok(files.includes(`${SKILL_REL}/SKILL.md`), files.join(', '));
      } finally { removeRunFolder(r.root); }
    });
  } finally { rmSync(ignore, { force: true }); }
});

test('a start folder whose .gitignore lists .claude/: forceAdd puts the skill in the base, and saveProduced works', () => {
  const start = join(TMP, 'start');
  cpSync(START, start, { recursive: true });
  writeFileSync(join(start, '.gitignore'), '.claude/\n');
  const dest = join(TMP, 'kept');
  const r = make({ startDir: start, forceAdd: [SKILL_REL] });
  try {
    const files = gitIn(r.project, ['ls-tree', '-r', '--name-only', r.base]).stdout.split('\n').filter(Boolean);
    assert.deepEqual(files.sort(), [`${SKILL_REL}/SKILL.md`, '.gitignore', 'notes.txt', 'src/one.js']);
    writeFileSync(join(r.project, 'new.txt'), 'brand new\n');
    appendFileSync(join(r.project, SKILL_REL, 'SKILL.md'), 'changed by the run\n');
    saveProduced({ project: r.project, base: r.base, dest, exclude: [SKILL_REL] });
    const diff = readFileSync(join(dest, 'changes.diff'), 'utf8');
    assert.match(diff, /b\/new\.txt/);
    assert.doesNotMatch(diff, /tidy-notes/);
    assert.equal(existsSync(join(dest, 'files', 'new.txt')), true);
  } finally { removeRunFolder(r.root); rmSync(dest, { recursive: true, force: true }); rmSync(start, { recursive: true, force: true }); }
});

test('no test leaves a folder behind in the temp folder', () => {
  assert.deepEqual(readdirSync(TMP), []);
});
