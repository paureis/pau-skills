// The Skills Bench engine registry (apps/skills-bench/engine/registry.mjs): registry.json checked, and each skill
// resolved from this repository or a local folder, and every from kind through loadRegistry. The git source is in
// skills-bench-engine-registry-git.test.mjs. Nothing reaches the network, and git here never reads the real HOME.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, cpSync, existsSync, renameSync, symlinkSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { repo, tempDir } from './helpers.mjs';
import { FIX, git, write, skillMd, commit, makeRepo, writeRegistry, refused, HEX40 } from './fixtures/skills-bench/engine/registry/helpers.mjs';
import { loadRegistry, resolveSkill } from '../apps/skills-bench/engine/registry.mjs';

const problemCount = (fn) => {
  try { fn(); } catch (e) { return e.message.split('\n').filter((l) => l.startsWith('- ')).length; }
  return 0;
};

describe('loadRegistry', () => {
  test('makes a relative folder source absolute against the registry file, and tasks against the repository root', () => {
    const r = loadRegistry(join(FIX, 'registry.json'));
    assert.equal(r.file, join(FIX, 'registry.json'));
    assert.deepEqual(r.skills, [{ name: 'kettle', from: { folder: join(FIX, 'skills', 'kettle') }, tasksDir: join(FIX, 'tasks', 'kettle') }]);
  });

  test('keeps a repo path, an absolute tasks folder and a clone URL, and makes a relative clone path absolute', () => {
    const dir = tempDir('kettle-reg-');
    const f = writeRegistry([
      { name: 'tdd', from: { repo: 'skills/verification/tdd' }, tasks: '/srv/tasks/tdd' },
      { name: 'kettle', from: { git: 'https://example.com/kettle.git', commit: HEX40, path: 'skills/kettle' }, tasks: 'tasks/kettle' },
      { name: 'ladle', from: { git: '../ladle', commit: HEX40, path: '.' }, tasks: 'tasks/ladle' },
    ], { dir });
    const root = tempDir('kettle-root-');
    const r = loadRegistry(f, { root });
    assert.deepEqual(r.skills, [
      { name: 'tdd', from: { repo: 'skills/verification/tdd' }, tasksDir: '/srv/tasks/tdd' },
      { name: 'kettle', from: { git: 'https://example.com/kettle.git', commit: HEX40, path: 'skills/kettle' }, tasksDir: join(root, 'tasks', 'kettle') },
      { name: 'ladle', from: { git: join(dirname(dir), 'ladle'), commit: HEX40, path: '.' }, tasksDir: join(root, 'tasks', 'ladle') },
    ]);
  });

  test('refuses a name that is not lowercase letters, digits and -', () => {
    for (const name of ['Kettle', 'ket_tle', 'ket tle', '-kettle', '', 7]) {
      refused(() => loadRegistry(writeRegistry([{ name, from: { repo: 'skills/kettle' }, tasks: 't' }])), /skills\[0\]: name must be lowercase letters, digits and -/);
    }
  });

  test('refuses a duplicate name', () => {
    const f = writeRegistry([
      { name: 'kettle', from: { repo: 'skills/kettle' }, tasks: 't' },
      { name: 'kettle', from: { repo: 'skills/other' }, tasks: 'u' },
    ]);
    refused(() => loadRegistry(f), /skills\[1\]: name kettle is listed more than once/);
  });

  test('refuses a commit that is not 40 lowercase hex characters', () => {
    for (const commit of ['a'.repeat(39), 'a'.repeat(41), 'A'.repeat(40), `${'a'.repeat(39)}g`, 'main', 40]) {
      const f = writeRegistry([{ name: 'kettle', from: { git: '/srv/kettle', commit, path: 'skills/kettle' }, tasks: 't' }]);
      refused(() => loadRegistry(f), /skills\[0\] \(kettle\): from\.commit must be 40 lowercase hex characters/);
    }
  });

  test('refuses a from that is not exactly one kind, and paths that leave their folder', () => {
    const cases = [
      [{ repo: 'skills/kettle', folder: '/srv/kettle' }, /from must be exactly one of/],
      [{ git: '/srv/kettle', commit: HEX40 }, /from must be exactly one of/],
      [{}, /from must be exactly one of/],
      ['skills/kettle', /from must be an object/],
      [{ repo: '/srv/kettle' }, /from\.repo must be a path relative to the repository root/],
      [{ repo: '../kettle' }, /from\.repo must be a path relative to the repository root/],
      [{ folder: '' }, /from\.folder must be a folder path/],
      [{ git: '--upload-pack=touch', commit: HEX40, path: 'x' }, /from\.git must be a clone URL or a local path/],
      [{ git: '/srv/kettle', commit: HEX40, path: '../x' }, /from\.path must be a folder inside that repository/],
    ];
    for (const [from, re] of cases) refused(() => loadRegistry(writeRegistry([{ name: 'kettle', from, tasks: 't' }])), re);
  });

  test('lists every problem in one error', () => {
    const f = writeRegistry([
      { name: 'Kettle', from: { repo: 'skills/kettle' }, tasks: 't' },
      { name: 'ladle', from: { git: '/srv/ladle', commit: 'abc', path: 'x' }, tasks: 't' },
      { name: 'ladle', from: { repo: 'skills/ladle' } },
    ], { format: 'skills-bench-registry/0' });
    refused(() => loadRegistry(f), /has 5 problems:\n- format must be "skills-bench-registry\/1"\n- skills\[0\]: name must be/);
    assert.equal(problemCount(() => loadRegistry(f)), 5);
    refused(() => loadRegistry(f), /skills\[1\] \(ladle\): from\.commit must be/);
    refused(() => loadRegistry(f), /skills\[2\]: name ladle is listed more than once/);
    refused(() => loadRegistry(f), /skills\[2\] \(ladle\): tasks must be a folder path/);
  });

  test('refuses a file that is not JSON, and a registry with no skills', () => {
    const dir = tempDir('kettle-reg-');
    writeFileSync(join(dir, 'registry.json'), '{ not json');
    refused(() => loadRegistry(join(dir, 'registry.json')), /is not readable JSON/);
    refused(() => loadRegistry(writeRegistry([])), /skills must be a list with at least one skill/);
  });

  test('the real registry lists tdd and bug-fix from this repository with their tasks', () => {
    const r = loadRegistry(repo('apps', 'skills-bench', 'registry.json'));
    assert.deepEqual(r.skills, [
      { name: 'tdd', from: { repo: 'skills/verification/tdd' }, tasksDir: repo('apps', 'skills-bench', 'tasks', 'tdd') },
      { name: 'bug-fix', from: { repo: 'skills/verification/bug-fix' }, tasksDir: repo('apps', 'skills-bench', 'tasks', 'bug-fix') },
    ]);
  });
});

describe('resolveSkill: repo', () => {
  test('resolves a skill of this repository with the 12 hex of HEAD', () => {
    const [tdd] = loadRegistry(repo('apps', 'skills-bench', 'registry.json')).skills;
    const r = resolveSkill(tdd);
    const head = git(repo(), 'rev-parse', 'HEAD');
    assert.equal(r.name, 'tdd');
    assert.equal(r.dir, repo('skills', 'verification', 'tdd'));
    assert.match(r.source, new RegExp(`^skills/verification/tdd at ${head.slice(0, 12)}( with uncommitted changes)?$`));
  });

  test('says "with uncommitted changes" when there are any under its path, and only then', () => {
    const { dir: root, head } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle'), 'notes/plan.txt': 'one\n' });
    const entry = loadRegistry(writeRegistry([{ name: 'kettle', from: { repo: 'skills/kettle' }, tasks: 't' }]), { root }).skills[0];
    const source = () => resolveSkill(entry, { root }).source;
    assert.equal(source(), `skills/kettle at ${head.slice(0, 12)}`);
    writeFileSync(join(root, 'notes', 'plan.txt'), 'two\n');
    write(join(root, 'notes', 'new.txt'), 'new\n');
    assert.equal(source(), `skills/kettle at ${head.slice(0, 12)}`, 'changes outside the skill path do not count');
    write(join(root, 'skills', 'kettle', 'extra.md'), 'new\n');
    assert.equal(source(), `skills/kettle at ${head.slice(0, 12)} with uncommitted changes`, 'an untracked file counts');
    const next = commit(root, {});
    assert.equal(source(), `skills/kettle at ${next.slice(0, 12)}`);
    writeFileSync(join(root, 'skills', 'kettle', 'SKILL.md'), skillMd('kettle', 'Boil it twice.'));
    assert.equal(source(), `skills/kettle at ${next.slice(0, 12)} with uncommitted changes`, 'an edited file counts');
  });
});

describe('resolveSkill: repo, links and ignored files', () => {
  const entry = (name) => ({ name, from: { repo: `skills/${name}` }, tasksDir: '/srv/t' });

  test('refuses a skill folder or a SKILL.md that is a link', () => {
    const outside = tempDir('kettle-outside-');
    write(join(outside, 'kettle', 'SKILL.md'), skillMd('kettle'));
    write(join(outside, 'ladle.md'), skillMd('ladle'));
    const { dir: root } = makeRepo({ 'skills/ladle/notes.md': 'Stir.\n' });
    symlinkSync(join(outside, 'kettle'), join(root, 'skills', 'kettle'));
    symlinkSync(join(outside, 'ladle.md'), join(root, 'skills', 'ladle', 'SKILL.md'));
    commit(root, {});
    refused(() => resolveSkill(entry('kettle'), { root }), /kettle: .*skills\/kettle is a link/);
    refused(() => resolveSkill(entry('ladle'), { root }), /ladle: .*skills\/ladle\/SKILL\.md is a link/);
  });

  test('counts an ignored file under its path as an uncommitted change, and only there', () => {
    const { dir: root, head } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle'), '.gitignore': '*.log\n' });
    write(join(root, 'notes', 'run.log'), 'outside\n');
    assert.equal(resolveSkill(entry('kettle'), { root }).source, `skills/kettle at ${head.slice(0, 12)}`);
    write(join(root, 'skills', 'kettle', 'run.log'), 'inside\n');
    assert.equal(resolveSkill(entry('kettle'), { root }).source, `skills/kettle at ${head.slice(0, 12)} with uncommitted changes`);
  });
});

describe('resolveSkill: folder', () => {
  const copy = () => {
    const dir = join(tempDir('kettle-folder-'), 'kettle');
    cpSync(join(FIX, 'skills', 'kettle'), dir, { recursive: true });
    write(join(dir, 'notes', 'steps.md'), 'Pour.\n');
    return dir;
  };
  const resolveDir = (dir) => resolveSkill({ name: 'kettle', from: { folder: dir }, tasksDir: '/srv/t' });
  const hashOf = (dir) => /^folder (.+) sha256 ([0-9a-f]{12})$/.exec(resolveDir(dir).source)[2];

  test('resolves to the folder with a sha256 over its relative paths and contents', () => {
    const dir = copy();
    const r = resolveDir(dir);
    assert.equal(r.dir, dir);
    assert.match(r.source, new RegExp(`^folder ${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} sha256 [0-9a-f]{12}$`));
    assert.equal(hashOf(copy()), hashOf(dir), 'the same files in another folder hash the same');
  });

  test('the hash changes when one file changes, with the names and the size unchanged', () => {
    const dir = copy();
    const before = hashOf(dir);
    writeFileSync(join(dir, 'notes', 'steps.md'), 'Stir.\n');
    assert.notEqual(hashOf(dir), before);
  });

  test('the hash changes when a file is renamed, with the contents unchanged', () => {
    const dir = copy();
    const before = hashOf(dir);
    renameSync(join(dir, 'notes', 'steps.md'), join(dir, 'notes', 'pour.md'));
    assert.notEqual(hashOf(dir), before);
  });

  test('the hash leaves out a .git folder', () => {
    const dir = copy();
    const before = hashOf(dir);
    write(join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    assert.equal(hashOf(dir), before);
  });

  test('refuses a folder or a SKILL.md that is a link', () => {
    const dir = copy();
    const alias = join(dirname(dir), 'alias');
    symlinkSync(dir, alias);
    refused(() => resolveDir(alias), /kettle: .*alias is a link/);
    const outside = join(tempDir('kettle-outside-'), 'SKILL.md');
    write(outside, skillMd('kettle'));
    rmSync(join(dir, 'SKILL.md'));
    symlinkSync(outside, join(dir, 'SKILL.md'));
    refused(() => resolveDir(dir), /kettle: .*SKILL\.md is a link/);
  });

  test('refuses a SKILL.md whose name differs from the entry, a folder without one, and a missing folder', () => {
    const dir = copy();
    writeFileSync(join(dir, 'SKILL.md'), skillMd('ladle'));
    refused(() => resolveDir(dir), /kettle: .*SKILL\.md names the skill "ladle", not kettle/);
    const bare = tempDir('kettle-bare-');
    refused(() => resolveDir(bare), /kettle: .* has no SKILL\.md/);
    refused(() => resolveDir(join(bare, 'gone')), /kettle: .*gone is not a folder/);
  });
});

describe('every from kind resolves through loadRegistry', () => {
  test('repo, folder and git entries of one registry each resolve to a folder holding SKILL.md', () => {
    const { dir: root } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle') });
    const regDir = tempDir('kettle-reg-');
    cpSync(join(FIX, 'skills', 'kettle'), join(regDir, 'local', 'ladle'), { recursive: true });
    writeFileSync(join(regDir, 'local', 'ladle', 'SKILL.md'), skillMd('ladle'));
    const { dir: url, head } = makeRepo({ 'pot/SKILL.md': skillMd('pot') });
    const f = writeRegistry([
      { name: 'kettle', from: { repo: 'skills/kettle' }, tasks: 't/kettle' },
      { name: 'ladle', from: { folder: 'local/ladle' }, tasks: 't/ladle' },
      { name: 'pot', from: { git: url, commit: head, path: 'pot' }, tasks: 't/pot' },
    ], { dir: regDir });
    const cacheDir = tempDir('kettle-cache-');
    const got = loadRegistry(f, { root }).skills.map((e) => resolveSkill(e, { cacheDir, root }));
    assert.deepEqual(got.map((r) => r.name), ['kettle', 'ladle', 'pot']);
    for (const r of got) assert.ok(existsSync(join(r.dir, 'SKILL.md')), r.dir);
    assert.equal(got[1].dir, join(regDir, 'local', 'ladle'));
    assert.match(got[0].source, /^skills\/kettle at [0-9a-f]{12}$/);
    assert.match(got[1].source, /^folder .+ sha256 [0-9a-f]{12}$/);
    assert.equal(got[2].source, `${url} at ${head} path pot`);
  });
});
