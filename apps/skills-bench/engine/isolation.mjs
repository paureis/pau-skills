// Skills Bench engine: throwaway run folders. makeRunFolder builds one under the temp folder, saveProduced keeps what a
// run made in it, removeRunFolder deletes only a folder made here. Why each check exists:
// skills/verification/skill-eval/ISOLATION.md, and ADAPTERS.md next to this file.
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { tmpdir, devNull } from 'node:os';
import { findMetaWords } from '../../../skills/verification/skill-eval/skill-eval-core.mjs';
import { inheritedConfig, git, gitEnv, isInside, realOrPlanned } from '../../../skills/verification/skill-eval/skill-eval-files.mjs';

const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const COMMIT = /^[0-9a-f]{40,64}$/;
const TRIES = 20;
// No background maintenance in a run folder, no signing and no hooks.
const GIT_C = ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${devNull}`];
// The identity and steps of buildRun in skill-eval-files.mjs.
const INIT_STEPS = [['init', '-q'], ['symbolic-ref', 'HEAD', 'refs/heads/main'], ['config', 'user.name', 'Sam Rivera'],
  ['config', 'user.email', 'sam@example.com'], ['config', 'commit.gpgsign', 'false'], ['add', '-A'],
  ['commit', '-q', '--allow-empty', '-m', 'Initial commit']];

/** The real paths of the roots this process made and has not removed: removeRunFolder deletes only these. */
const made = new Set();

/**
 * gitEnv without the user's and the system's git config (excludes, hooks, signing), and without the GIT_CONFIG_*
 * variables that add config from the environment: a run folder's git sees only its own .git/config and GIT_C.
 */
function isolatedGitEnv(extra = {}) {
  const env = Object.fromEntries(Object.entries(gitEnv()).filter(([k]) => !k.startsWith('GIT_CONFIG')));
  return { ...env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1', ...extra };
}

function gitOk(cwd, args, env = isolatedGitEnv()) {
  const r = git(cwd, [...GIT_C, ...args], env);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${String(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout;
}

/** Why a run may not have this working folder path, or null. A run sees the path in its system prompt. */
function pathProblem(path) {
  const hits = findMetaWords(path);
  if (hits.length) return `the working folder path ${path} contains ${hits.map((h) => `"${h}"`).join(', ')}, and every run sees it`;
  // Refused, not warned about: a dry run mistyped such a part and was refused its own folder.
  if (path.split(sep).some((part) => part.startsWith('-'))) return `the working folder path ${path} has a part that starts with -, which a run may mistype`;
  return null;
}

/**
 * A new run folder: { root, project, home, base }. root is a new folder under the temp folder, project is
 * <root>/<slug> with startDir copied in (without .git), home is an empty <root>/home (home-folder when the slug is
 * home). install(project), synchronous, runs before the initial commit; base is that commit. forceAdd lists paths
 * (relative, with /) committed even when a .gitignore of the start folder lists them: the installed skill. `mkdtemp`
 * is the name source, there so a test can give a name with a meta word.
 */
export function makeRunFolder({ startDir = null, slug, install = null, forceAdd = [], mkdtemp = mkdtempSync } = {}) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) {
    throw new Error(`refused: the folder name ${slug} may hold only letters, digits, dot, underscore and -, and starts with a letter or digit`);
  }
  const tmp = realpathSync(tmpdir());
  const early = pathProblem(join(tmp, slug));
  if (early) throw new Error(`refused: ${early}. Pick a temp folder and a folder name a user might pick`);
  let root = null;
  for (let i = 0; i < TRIES && !root; i++) {
    const d = realpathSync(mkdtemp(join(tmp, 'r-')));
    if (pathProblem(join(d, slug))) rmSync(d, { recursive: true, force: true });
    else root = d;
  }
  if (!root) throw new Error(`could not make a run folder with a neutral name in ${TRIES} tries`);
  made.add(root);
  try {
    const inherited = inheritedConfig(root);
    if (inherited.length) {
      throw new Error(`refused: a run in ${root} would read ${inherited.join(', ')}; use a temp folder with no CLAUDE.md, CLAUDE.local.md, AGENTS.md or .claude in it or above it`);
    }
    const project = join(root, slug);
    const home = join(root, slug === 'home' ? 'home-folder' : 'home');
    mkdirSync(home);
    if (startDir) cpSync(startDir, project, { recursive: true, filter: (src) => basename(src) !== '.git' });
    else mkdirSync(project);
    const pending = install ? install(project) : null;
    if (typeof pending?.then === 'function') {
      pending.then(null, () => {});
      throw new Error('refused: install returned a promise; it must finish before the initial commit, so it must be synchronous');
    }
    for (const st of INIT_STEPS) {
      if (st[0] === 'commit' && forceAdd.length) gitOk(project, ['add', '-f', '--', ...forceAdd]);
      gitOk(project, st);
    }
    return { root, project, home, base: gitOk(project, ['rev-parse', 'HEAD']).trim() };
  } catch (e) {
    removeRunFolder(root);
    throw e;
  }
}

/**
 * Keeps what a run made: dest/changes.diff (everything since base, commits and new files included) and dest/files/
 * (the working tree), both without .git and the `exclude` paths (relative, with /). The diff is made in a temporary
 * index, so the run folder's own index is never changed.
 */
export function saveProduced({ project, base, dest, exclude = [] }) {
  if (!COMMIT.test(String(base))) throw new Error(`refused: base ${base} is not a commit ID`);
  const proj = realpathSync(project);
  const out = realOrPlanned(dest);
  if (isInside(out, proj)) throw new Error(`refused: ${dest} is inside the run folder ${project}`);
  const ex = exclude.map((p) => String(p).split(/[\\/]+/).filter(Boolean).join('/'));
  const spec = ['--', '.', ...ex.map((p) => `:(exclude)${p}`)];
  const idx = mkdtempSync(join(tmpdir(), 'idx-'));
  let diff;
  try {
    const env = isolatedGitEnv({ GIT_INDEX_FILE: join(idx, 'index') });
    gitOk(proj, ['read-tree', 'HEAD'], env);
    // Everything goes into the temporary index; the diff leaves the excluded paths out. An exclude in `add` would
    // fail on a path a .gitignore lists.
    gitOk(proj, ['add', '-A', '--', '.'], env);
    diff = gitOk(proj, ['diff', '--cached', '--no-color', '--no-ext-diff', '--binary', base, ...spec], env);
  } finally {
    rmSync(idx, { recursive: true, force: true });
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'changes.diff'), diff);
  const skip = (rel) => rel.split('/').includes('.git') || ex.some((p) => rel === p || rel.startsWith(`${p}/`));
  cpSync(proj, join(out, 'files'), { recursive: true, filter: (src) => !skip(relative(proj, src).split(sep).join('/')) });
}

/** Deletes a root makeRunFolder made in this process; refuses any other folder, one inside a root included. */
export function removeRunFolder(root) {
  let real;
  try { real = realpathSync(root); } catch { real = resolve(String(root)); }
  if (!made.has(real)) throw new Error(`refused: ${root} is a folder makeRunFolder did not make, or has removed`);
  rmSync(real, { recursive: true, force: true });
  made.delete(real);
}
