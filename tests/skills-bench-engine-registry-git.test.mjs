// The Skills Bench engine registry's git source (apps/skills-bench/engine/registry.mjs): a repository made in a
// temporary folder and registered by its path, cloned into a cache and checked out at a commit. Nothing reaches the
// network, and git here never reads the real HOME.
import { test, describe } from 'node:test';
import { writeFileSync, mkdirSync, readFileSync, existsSync, chmodSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { tempDir } from './helpers.mjs';
import { git, write, skillMd, commit, makeRepo, refused, real, sha12, GLOBAL_CONFIG } from './fixtures/skills-bench/engine/registry/helpers.mjs';
import { resolveSkill, gitCommand } from '../apps/skills-bench/engine/registry.mjs';

describe('resolveSkill: git', () => {
  const entryFor = (url, commitId, path = 'skills/kettle') => ({ name: 'kettle', from: { git: url, commit: commitId, path }, tasksDir: '/srv/t' });

  test('clones into <cacheDir>/<12 hex of sha256(url)>/ and checks the commit out, HEAD equal to it', () => {
    const { dir: url, head } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle', 'First.') });
    const cacheDir = tempDir('kettle-cache-');
    const r = resolveSkill(entryFor(url, head), { cacheDir });
    const clone = join(cacheDir, sha12(url));
    assert.equal(real(r.dir), join(real(clone), 'skills', 'kettle'));
    assert.equal(r.source, `${url} at ${head} path skills/kettle`);
    assert.equal(git(clone, 'rev-parse', 'HEAD'), head);
    assert.match(readFileSync(join(r.dir, 'SKILL.md'), 'utf8'), /First\./);
  });

  test('checks out an older commit, a newer one already cloned, and one made after the clone', () => {
    const { dir: url, head: first } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle', 'First.') });
    const second = commit(url, { 'skills/kettle/SKILL.md': skillMd('kettle', 'Second.') });
    const cacheDir = tempDir('kettle-cache-');
    const clone = join(cacheDir, sha12(url));
    const body = (c) => readFileSync(join(resolveSkill(entryFor(url, c), { cacheDir }).dir, 'SKILL.md'), 'utf8');
    assert.match(body(first), /First\./);
    assert.equal(git(clone, 'rev-parse', 'HEAD'), first);
    assert.match(body(second), /Second\./);
    assert.equal(git(clone, 'rev-parse', 'HEAD'), second);
    const third = commit(url, { 'skills/kettle/SKILL.md': skillMd('kettle', 'Third.') });
    assert.match(body(third), /Third\./);
    assert.equal(git(clone, 'rev-parse', 'HEAD'), third);
  });

  test('puts back a cached clone that was edited', () => {
    const { dir: url, head } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle', 'First.') });
    const cacheDir = tempDir('kettle-cache-');
    const r = resolveSkill(entryFor(url, head), { cacheDir });
    writeFileSync(join(r.dir, 'SKILL.md'), skillMd('kettle', 'Edited.'));
    write(join(r.dir, 'left.md'), 'left behind\n');
    resolveSkill(entryFor(url, head), { cacheDir });
    assert.match(readFileSync(join(r.dir, 'SKILL.md'), 'utf8'), /First\./);
    assert.equal(existsSync(join(r.dir, 'left.md')), false);
  });

  test('refuses a skill folder or a SKILL.md in the clone that is a link', () => {
    const outside = join(tempDir('kettle-outside-'), 'SKILL.md');
    write(outside, skillMd('kettle'));
    const { dir: url } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle'), 'skills/pot/notes.md': 'Stir.\n' });
    symlinkSync('kettle', join(url, 'skills', 'alias'));
    symlinkSync(outside, join(url, 'skills', 'pot', 'SKILL.md'));
    const head = commit(url, {});
    const cacheDir = tempDir('kettle-cache-');
    refused(() => resolveSkill(entryFor(url, head, 'skills/alias'), { cacheDir }), /kettle: .*skills\/alias is a link/);
    refused(() => resolveSkill(entryFor(url, head, 'skills/pot'), { cacheDir }), /kettle: .*skills\/pot\/SKILL\.md is a link/);
  });

  test('every git command turns off background upkeep and git LFS', () => {
    const { args, env } = gitCommand(['status']);
    assert.deepEqual(args, ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process=',
      '-c', 'filter.lfs.required=false', 'status']);
    assert.equal(env.GIT_LFS_SKIP_SMUDGE, '1');
  });

  test('a checkout runs no lfs filter that the global git config sets', () => {
    const marker = join(tempDir('kettle-lfs-'), 'smudged');
    const { dir: url, head } = makeRepo({ '.gitattributes': '* filter=lfs\n', 'skills/kettle/SKILL.md': skillMd('kettle') });
    writeFileSync(GLOBAL_CONFIG, `[filter "lfs"]\n\tsmudge = "touch '${marker}' && cat"\n\trequired = true\n`);
    try {
      const r = resolveSkill(entryFor(url, head), { cacheDir: tempDir('kettle-cache-') });
      assert.match(readFileSync(join(r.dir, 'SKILL.md'), 'utf8'), /^name: kettle$/m);
    } finally {
      writeFileSync(GLOBAL_CONFIG, '');
    }
    assert.equal(existsSync(marker), false, 'the smudge filter ran');
  });

  test('refuses a skill path that leads out of the clone through a link above it', () => {
    const outside = tempDir('kettle-outside-');
    write(join(outside, 'kettle', 'SKILL.md'), skillMd('kettle'));
    const { dir: url } = makeRepo({ 'notes/plan.txt': 'one\n' });
    symlinkSync(outside, join(url, 'skills'));
    const head = commit(url, {});
    refused(() => resolveSkill(entryFor(url, head), { cacheDir: tempDir('kettle-cache-') }), /kettle \(.*\): skills\/kettle leads out of the clone/);
  });

  test('fetches a commit that is on no branch when the cached clone lacks it', () => {
    const { dir: url, head: first } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle', 'First.') });
    const cacheDir = tempDir('kettle-cache-');
    resolveSkill(entryFor(url, first), { cacheDir });
    const loose = commit(url, { 'skills/kettle/SKILL.md': skillMd('kettle', 'Loose.') });
    git(url, 'update-ref', 'refs/pull/7/head', loose);
    git(url, 'reset', '-q', '--hard', first);
    const r = resolveSkill(entryFor(url, loose), { cacheDir });
    assert.match(readFileSync(join(r.dir, 'SKILL.md'), 'utf8'), /Loose\./);
    assert.equal(git(join(cacheDir, sha12(url)), 'rev-parse', 'HEAD'), loose);
  });

  test('refuses a checkout that leaves HEAD on another commit', () => {
    const { dir: url, head: first } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle', 'First.') });
    const second = commit(url, { 'skills/kettle/SKILL.md': skillMd('kettle', 'Second.') });
    const cacheDir = tempDir('kettle-cache-');
    resolveSkill(entryFor(url, first), { cacheDir });
    const hook = join(cacheDir, sha12(url), '.git', 'hooks', 'post-checkout');
    write(hook, `#!/bin/sh\n[ -n "$KETTLE_INNER" ] || KETTLE_INNER=1 git checkout -q --detach ${first}\n`);
    chmodSync(hook, 0o755);
    refused(() => resolveSkill(entryFor(url, second), { cacheDir }), new RegExp(`HEAD is ${first} after the checkout, not ${second}`));
  });

  test('refuses a commit that is not in the repository, no cacheDir, a wrong SKILL.md name and a folder in the way', () => {
    const { dir: url, head } = makeRepo({ 'skills/kettle/SKILL.md': skillMd('kettle'), 'skills/ladle/SKILL.md': skillMd('spoon') });
    const cacheDir = tempDir('kettle-cache-');
    refused(() => resolveSkill(entryFor(url, 'b'.repeat(40)), { cacheDir }), new RegExp(`commit ${'b'.repeat(40)} is not in that repository`));
    refused(() => resolveSkill(entryFor(url, head), {}), /kettle: a git source needs a cacheDir/);
    refused(() => resolveSkill(entryFor(url, head, 'skills/ladle'), { cacheDir }), /names the skill "spoon", not kettle/);
    const other = tempDir('kettle-cache-');
    mkdirSync(join(other, sha12(url)));
    refused(() => resolveSkill(entryFor(url, head), { cacheDir: other }), /is in the way: it is not a clone/);
  });
});
