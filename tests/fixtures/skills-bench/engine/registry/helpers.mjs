// Shared setup for the engine registry tests (tests/skills-bench-engine-registry*.test.mjs): git repositories in
// temporary folders, registry files and the error check. Importing it points HOME and git's global config at an empty
// temporary folder, so git in these tests never reads the real HOME.
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { repo, tempDir } from '../../../../helpers.mjs';

export const HOME = tempDir('kettle-home-');
export const GLOBAL_CONFIG = join(HOME, '.gitconfig');
writeFileSync(GLOBAL_CONFIG, '');
Object.assign(process.env, { HOME, XDG_CONFIG_HOME: HOME, GIT_CONFIG_GLOBAL: GLOBAL_CONFIG, GIT_CONFIG_NOSYSTEM: '1' });

export const FIX = repo('tests', 'fixtures', 'skills-bench', 'engine', 'registry');
const G = ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'commit.gpgsign=false'];

export function git(cwd, ...args) {
  const r = spawnSync('git', [...G, ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
export function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
export const skillMd = (name, body = 'Boil the water first.') => `---\nname: ${name}\ndescription: A stand-in skill.\n---\n\n${body}\n`;

/** Writes files ({ rel: text }) into a repository and commits them; returns the new HEAD. */
export function commit(dir, files) {
  for (const [rel, text] of Object.entries(files)) write(join(dir, rel), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Change the kettle');
  return git(dir, 'rev-parse', 'HEAD');
}
/** A git repository in a temporary folder holding files: { dir, head }. */
export function makeRepo(files) {
  const dir = tempDir('kettle-repo-');
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.name', 'Sam Rivera');
  git(dir, 'config', 'user.email', 'sam@example.com');
  return { dir, head: commit(dir, files) };
}
export function writeRegistry(skills, { format = 'skills-bench-registry/1', dir = tempDir('kettle-reg-') } = {}) {
  const f = join(dir, 'registry.json');
  writeFileSync(f, JSON.stringify({ format, skills }, null, 2));
  return f;
}
export const refused = (fn, re) => assert.throws(fn, (e) => { assert.match(e.message, re); return true; });
export const real = (p) => realpathSync(p);
export const sha12 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
export const HEX40 = 'a'.repeat(40);
