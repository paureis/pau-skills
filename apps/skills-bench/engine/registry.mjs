// Skills Bench engine: registry.json, the skills to test and where each comes from (this repository, a local folder or
// a git repository at a commit), checked, and each skill resolved to a folder with a one-line source record.
// The formats and the API are in REGISTRY.md next to this file.
import { readFileSync, existsSync, statSync, lstatSync, readdirSync, readlinkSync, mkdirSync, realpathSync } from 'node:fs';
import { join, resolve, dirname, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { REPO } from '../lib/run/common.mjs';
import { skillNameOf } from '../../../skills/verification/skill-eval/skill-eval-core.mjs';
import { git as gitRaw, gitEnv, isInside } from '../../../skills/verification/skill-eval/skill-eval-files.mjs';

export const FORMAT = 'skills-bench-registry/1';
/** A skill or task name: lowercase letters and digits, words joined by single -. */
export const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COMMIT = /^[0-9a-f]{40}$/;
// No background upkeep in a repository this module reads or clones.
const NO_UPKEEP = ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0'];

// No git LFS filter from the owner's config: a source with filter=lfs and an .lfsconfig URL would reach the network.
const NO_LFS = ['-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.required=false'];
/** The arguments and environment every git command of this module runs with. */
export const gitCommand = (args) => ({ args: [...NO_UPKEEP, ...NO_LFS, ...args], env: gitEnv({ GIT_LFS_SKIP_SMUDGE: '1' }) });
const git = (cwd, args) => {
  const c = gitCommand(args);
  return gitRaw(cwd, c.args, c.env);
};
function gitOk(cwd, args, what) {
  const r = git(cwd, args);
  if (r.status !== 0) throw new Error(`${what}: git ${args.join(' ')} failed in ${cwd}: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout.trim();
}
const isDir = (p) => existsSync(p) && statSync(p).isDirectory();
/** True when p is a symbolic link, whether or not its target exists. */
export function isLink(p) {
  try { return lstatSync(p).isSymbolicLink(); } catch { return false; }
}
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const filled = (v) => typeof v === 'string' && v.trim() !== '';
/** A relative path that stays in its folder: not absolute, no .. part. */
const staysInside = (p) => filled(p) && !isAbsolute(p) && !p.split(/[\\/]/).includes('..');
/** A clone URL (scheme://... or user@host:path) rather than a local path. */
const isUrl = (s) => /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(s) || /^[^/\\]+@[^/\\]+:/.test(s);

/** Every file, folder and link under dir as { rel, abs, kind, size }, rel with /. Never follows a link. */
export function walk(dir, { skip = [] } = {}, rel = '') {
  const out = [];
  for (const name of readdirSync(join(dir, rel)).sort()) {
    if (skip.includes(name)) continue;
    const r = rel ? `${rel}/${name}` : name;
    const abs = join(dir, r);
    const st = lstatSync(abs);
    const kind = st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other';
    out.push({ rel: r, abs, kind, size: st.size });
    if (kind === 'dir') out.push(...walk(dir, { skip }, r));
  }
  return out;
}

/** The checked `from` of one entry, local paths made absolute; null after a problem. */
function fromOf(from, base, problem) {
  if (!isObject(from)) { problem('from must be an object'); return null; }
  const keys = Object.keys(from).sort().join(',');
  if (keys === 'repo') {
    if (staysInside(from.repo)) return { repo: from.repo.replace(/\\/g, '/') };
    problem(`from.repo must be a path relative to the repository root, without ..: ${JSON.stringify(from.repo)}`);
    return null;
  }
  if (keys === 'folder') {
    if (filled(from.folder)) return { folder: resolve(base, from.folder) };
    problem(`from.folder must be a folder path: ${JSON.stringify(from.folder)}`);
    return null;
  }
  if (keys === 'commit,git,path') {
    const before = [];
    if (!filled(from.git) || from.git.startsWith('-')) before.push(`from.git must be a clone URL or a local path: ${JSON.stringify(from.git)}`);
    if (typeof from.commit !== 'string' || !COMMIT.test(from.commit)) before.push(`from.commit must be 40 lowercase hex characters: ${JSON.stringify(from.commit)}`);
    if (!staysInside(from.path)) before.push(`from.path must be a folder inside that repository, without ..: ${JSON.stringify(from.path)}`);
    before.forEach(problem);
    if (before.length) return null;
    return { git: isUrl(from.git) ? from.git : resolve(base, from.git), commit: from.commit, path: from.path.replace(/\\/g, '/') };
  }
  problem('from must be exactly one of { "repo" }, { "folder" } or { "git", "commit", "path" }');
  return null;
}

/**
 * registry.json, checked: { file, skills: [{ name, from, tasksDir }] }. A relative folder source or local clone path
 * is made absolute against the registry file's folder; tasks against `root` (this repository). Throws one Error that
 * lists every problem.
 */
export function loadRegistry(file, { root = REPO } = {}) {
  const where = resolve(file);
  let r;
  try { r = JSON.parse(readFileSync(where, 'utf8')); } catch (e) { throw new Error(`${where} is not readable JSON (${e.message})`); }
  const problems = [];
  const skills = [];
  if (!isObject(r)) throw new Error(`${where}: a registry is a JSON object`);
  if (r.format !== FORMAT) problems.push(`format must be "${FORMAT}"`);
  const list = Array.isArray(r.skills) ? r.skills : [];
  if (!list.length) problems.push('skills must be a list with at least one skill');
  const seen = new Set();
  list.forEach((s, i) => {
    const at = `skills[${i}]`;
    if (!isObject(s)) { problems.push(`${at} must be an object`); return; }
    const name = typeof s.name === 'string' && NAME.test(s.name) ? s.name : null;
    if (!name) problems.push(`${at}: name must be lowercase letters, digits and -: ${JSON.stringify(s.name)}`);
    else if (seen.has(name)) problems.push(`${at}: name ${name} is listed more than once`);
    seen.add(name);
    const label = name ? `${at} (${name})` : at;
    const from = fromOf(s.from, dirname(where), (p) => problems.push(`${label}: ${p}`));
    if (!filled(s.tasks)) problems.push(`${label}: tasks must be a folder path: ${JSON.stringify(s.tasks)}`);
    if (name && from && filled(s.tasks)) skills.push({ name, from, tasksDir: resolve(root, s.tasks) });
  });
  if (problems.length) {
    throw new Error(`${where} has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  }
  return { file: where, skills };
}

/** sha256 in hex over the sorted relative paths and contents of every file and link under dir, .git left out. */
export function folderHash(dir) {
  const h = createHash('sha256');
  const entries = walk(dir, { skip: ['.git'] }).filter((e) => e.kind !== 'dir').sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  for (const e of entries) {
    if (e.kind === 'other') throw new Error(`${e.abs} is not a file, folder or link`);
    const body = e.kind === 'link' ? Buffer.from(readlinkSync(e.abs)) : readFileSync(e.abs);
    h.update(`${e.kind} ${e.rel}\0${body.length}\0`);
    h.update(body);
  }
  return h.digest('hex');
}

/** The clone of a git source in <cacheDir>/<12 hex of sha256(url)>/, at the commit; returns the skill folder. */
function checkout({ name, from }, cacheDir) {
  if (!filled(cacheDir)) throw new Error(`${name}: a git source needs a cacheDir`);
  const clone = join(resolve(cacheDir), createHash('sha256').update(from.git).digest('hex').slice(0, 12));
  const what = `${name} (${from.git})`;
  if (!existsSync(clone)) {
    mkdirSync(dirname(clone), { recursive: true });
    gitOk(dirname(clone), ['clone', '-q', '--no-checkout', '--', from.git, clone], what);
  } else if (!existsSync(join(clone, '.git'))) {
    throw new Error(`${what}: ${clone} is in the way: it is not a clone; remove it`);
  }
  const has = () => git(clone, ['cat-file', '-e', `${from.commit}^{commit}`]).status === 0;
  if (!has()) git(clone, ['fetch', '-q', '--tags', 'origin']);
  if (!has()) git(clone, ['fetch', '-q', 'origin', from.commit]);
  if (!has()) throw new Error(`${what}: commit ${from.commit} is not in that repository`);
  gitOk(clone, ['-c', 'advice.detachedHead=false', 'checkout', '-q', '-f', '--detach', from.commit], what);
  gitOk(clone, ['clean', '-q', '-ffdx'], what);
  const head = gitOk(clone, ['rev-parse', 'HEAD'], what);
  if (head !== from.commit) throw new Error(`${what}: HEAD is ${head} after the checkout, not ${from.commit}`);
  const dir = resolve(clone, from.path);
  if (existsSync(dir) && !isInside(realpathSync(dir), realpathSync(clone))) throw new Error(`${what}: ${from.path} leads out of the clone`);
  return dir;
}

/**
 * One registry entry as { name, dir, source }: dir holds a SKILL.md with the entry's name, and source says in one line
 * which files those are. `root` is this repository; cacheDir holds the clones of git sources. Throws on a problem.
 */
export function resolveSkill(entry, { cacheDir, root = REPO } = {}) {
  const { name, from } = entry;
  // A link could lead out of the repository, the folder or the clone: the skill folder and SKILL.md are never one.
  const plainFolder = (dir) => {
    if (isLink(dir)) throw new Error(`${name}: ${dir} is a link`);
    if (!isDir(dir)) throw new Error(`${name}: ${dir} is not a folder`);
    return dir;
  };
  let dir;
  let source;
  if (from.repo !== undefined) {
    dir = plainFolder(resolve(root, from.repo));
    const head = gitOk(root, ['rev-parse', 'HEAD'], name);
    const changed = gitOk(root, ['--no-optional-locks', '--literal-pathspecs', 'status', '--porcelain', '--ignored', '--', from.repo], name);
    source = `${from.repo} at ${head.slice(0, 12)}${changed ? ' with uncommitted changes' : ''}`;
  } else if (from.folder !== undefined) {
    dir = plainFolder(from.folder);
    source = `folder ${dir} sha256 ${folderHash(dir).slice(0, 12)}`;
  } else {
    dir = plainFolder(checkout(entry, cacheDir));
    source = `${from.git} at ${from.commit} path ${from.path}`;
  }
  const md = join(dir, 'SKILL.md');
  if (isLink(md)) throw new Error(`${name}: ${md} is a link`);
  if (!existsSync(md)) throw new Error(`${name}: ${dir} has no SKILL.md`);
  const found = skillNameOf(readFileSync(md, 'utf8'));
  if (found !== name) throw new Error(`${name}: ${md} names the skill ${JSON.stringify(found)}, not ${name}`);
  return { name, dir, source };
}
