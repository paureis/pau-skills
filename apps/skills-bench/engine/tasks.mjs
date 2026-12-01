// Skills Bench engine: the tasks of a registry skill, in the Q45 task format (contract 1 of ../FORMAT.md) with the
// engine's rule changes (REGISTRY.md), checked before any setup, and task ids checked across the whole registry.
import { readdirSync, readFileSync, existsSync, statSync, realpathSync } from 'node:fs';
import { join, basename } from 'node:path';
import { REPO, DIFFICULTIES, MAX_BYTES, readJson, withoutComments } from '../lib/run/common.mjs';
import { findMetaWords, META_WORDS, validateRubric } from '../../../skills/verification/skill-eval/skill-eval-core.mjs';
import { isInside } from '../../../skills/verification/skill-eval/skill-eval-files.mjs';
import { NAME, walk, isLink } from './registry.mjs';
import { ADAPTERS } from './adapters/index.mjs';

/** Names an agent reads as its own config; a start folder holds none, nor any registered adapter's projectDirs. */
const CONFIG_NAMES = ['.git', 'CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'AGENTS.override.md'];
const MAX_MINUTES = 120;

const isDir = (p) => existsSync(p) && statSync(p).isDirectory();
/** A problem when a file is not under MAX_BYTES ("Every file is under 20,000 bytes", FORMAT.md). */
function tooBig(file, label) {
  const size = statSync(file).size;
  if (size < MAX_BYTES) return [];
  return [`${label} is ${size} bytes, ${size > MAX_BYTES ? 'over' : 'at'} ${MAX_BYTES}; a file must be under ${MAX_BYTES}`];
}

/** The problems of a rubric.md: skill-eval's rubric check, and only numbered criteria lines and HTML comments. */
export function rubricProblems(file) {
  const text = readFileSync(file, 'utf8');
  const problems = validateRubric(text).map((p) => `${file}: ${p}`);
  for (const line of withoutComments(text).split(/\r?\n/)) {
    const l = line.trim();
    if (l && !/^\d+\.\s+\S/.test(l)) problems.push(`${file}: only numbered criteria lines and HTML comments may be in it, not: ${l.slice(0, 80)}`);
  }
  return problems;
}

// Links are found by the walk of the whole task folder; a start/ that is one is never read through.
function checkStart(start, where, allow, problems) {
  if (isLink(start)) return;
  if (!isDir(start)) { problems.push(`${where}: start/ is missing`); return; }
  // Built here, not at load: an adapter module may lead back to this one, and the registry is read only once all load.
  const forbidden = [...CONFIG_NAMES, ...[...ADAPTERS.values()].flatMap((a) => a.projectDirs)];
  for (const e of walk(start)) {
    const name = e.rel.split('/').pop();
    if (forbidden.includes(name)) problems.push(`${where}: start/${e.rel} may not be in a task`);
    const hits = findMetaWords(name, { allow });
    if (hits.length) problems.push(`${where}: start/${e.rel} has a name with ${hits.join(', ')}`);
  }
}

/** One task folder: the task, or null with its problems added. */
function loadTask(dir, skill, { inRepo, grader, rubric }, problems) {
  const id = basename(dir);
  const where = `task ${skill}/${id}`;
  const before = problems.length;
  if (!NAME.test(id)) problems.push(`${where}: a task id has only lowercase letters, digits and -`);
  // A link could lead out of the task folder: no file or folder in it is one, and none is read through.
  const entries = walk(dir);
  for (const e of entries) if (e.kind === 'link') problems.push(`${where}: ${e.rel} is a link`);
  if (isLink(join(dir, 'task.json'))) return null;
  let t;
  try { t = readJson(join(dir, 'task.json')); } catch { problems.push(`${where}: task.json is missing or not JSON`); return null; }
  if (!t || typeof t !== 'object' || Array.isArray(t)) { problems.push(`${where}: task.json must be a JSON object`); return null; }
  if (t.id !== id) problems.push(`${where}: task.json id is ${JSON.stringify(t.id)}, not the folder name`);
  if (t.skill !== skill) problems.push(`${where}: task.json skill is ${JSON.stringify(t.skill)}, not ${skill}`);
  if (!DIFFICULTIES.includes(t.difficulty)) problems.push(`${where}: difficulty must be one of ${DIFFICULTIES.join(', ')}`);
  if (typeof t.slug !== 'string' || !/^[A-Za-z0-9-]+$/.test(t.slug)) problems.push(`${where}: slug has only letters, digits and -`);
  else if (findMetaWords(t.slug).length) problems.push(`${where}: slug ${t.slug} has a word a run must not see (${findMetaWords(t.slug).join(', ')})`);
  if (typeof t.summary !== 'string' || !t.summary.trim() || /[\r\n]/.test(t.summary)) problems.push(`${where}: summary must be one line`);
  const tools = Array.isArray(t.allowTools) && t.allowTools.every((x) => typeof x === 'string' && x.trim()) ? t.allowTools : null;
  if (!tools) problems.push(`${where}: allowTools must be a list of tool rules, each a non-empty string`);
  const words = Array.isArray(t.allowWords) && t.allowWords.every((w) => META_WORDS.includes(w)) ? t.allowWords : null;
  if (!words) problems.push(`${where}: allowWords must be a list of words from ${META_WORDS.join(', ')}`);
  if (!Number.isInteger(t.timeoutMin) || t.timeoutMin < 1 || t.timeoutMin > MAX_MINUTES) {
    problems.push(`${where}: timeoutMin must be a whole number from 1 to ${MAX_MINUTES}: ${JSON.stringify(t.timeoutMin)}`);
  }
  const allow = words || [];
  const promptFile = join(dir, 'prompt.txt');
  const linkedPrompt = isLink(promptFile);
  const prompt = !linkedPrompt && existsSync(promptFile) ? readFileSync(promptFile, 'utf8').trim() : '';
  if (!prompt && !linkedPrompt) problems.push(`${where}: prompt.txt is missing or empty`);
  if (prompt.startsWith('/')) problems.push(`${where}: prompt.txt starts with /, a slash command`);
  const hits = findMetaWords(prompt, { allow });
  if (hits.length) problems.push(`${where}: prompt.txt has ${hits.join(', ')}; only the words in allowWords (${allow.join(', ') || 'none'}) may be in it`);
  checkStart(join(dir, 'start'), where, allow, problems);
  if (inRepo) for (const e of entries) if (e.kind === 'file') problems.push(...tooBig(e.abs, `${where}: ${e.rel}`));
  if (problems.length > before) return null;
  return {
    id, skill, difficulty: t.difficulty, slug: t.slug, summary: t.summary.trim(), allowTools: tools, allowWords: words,
    timeoutMin: t.timeoutMin, dir, startDir: join(dir, 'start'), promptFile, prompt, grader, rubric,
  };
}

/**
 * The tasks of one registry entry ({ name, tasksDir }): { tasks, problems, warnings }. A task with a problem is left
 * out of tasks; nothing may run while problems is not empty. The size rule applies when tasksDir is inside `root`.
 */
export function loadTasks(entry, { root = REPO } = {}) {
  const { name, tasksDir } = entry;
  const tasks = [];
  const problems = [];
  const warnings = [];
  if (!isDir(tasksDir)) return { tasks, problems: [`${name}: tasks folder ${tasksDir} is missing`], warnings };
  const inRepo = isInside(realpathSync(tasksDir), realpathSync(root));
  const grader = join(tasksDir, 'grade.mjs');
  const rubricFile = join(tasksDir, 'rubric.md');
  // No entry of the tasks folder is a link (a task folder, grade.mjs, rubric.md), and none is read through.
  const entries = readdirSync(tasksDir).sort();
  for (const n of entries) if (isLink(join(tasksDir, n))) problems.push(`${name}: ${join(tasksDir, n)} is a link`);
  const rubric = existsSync(rubricFile) && !isLink(rubricFile) ? rubricFile : null;
  if (!isLink(grader)) {
    if (!existsSync(grader)) problems.push(`${name}: ${grader} is missing`);
    else if (inRepo) problems.push(...tooBig(grader, `${name}: ${grader}`));
  }
  if (rubric) {
    problems.push(...rubricProblems(rubric));
    if (inRepo) problems.push(...tooBig(rubric, `${name}: ${rubric}`));
  }
  const dirs = entries.filter((n) => !isLink(join(tasksDir, n)) && isDir(join(tasksDir, n)));
  if (!dirs.length) warnings.push(`${name} has no task folders in ${tasksDir}`);
  for (const n of dirs) {
    const t = loadTask(join(tasksDir, n), name, { inRepo, grader, rubric }, problems);
    if (t) tasks.push(t);
  }
  return { tasks, problems, warnings };
}

/** The tasks of every skill in a registry: { tasks, problems, warnings }, with task ids checked across skills. */
export function loadAllTasks(registry, opts = {}) {
  const out = { tasks: [], problems: [], warnings: [] };
  for (const entry of registry.skills) {
    const r = loadTasks(entry, opts);
    out.tasks.push(...r.tasks);
    out.problems.push(...r.problems);
    out.warnings.push(...r.warnings);
  }
  const owner = new Map();
  for (const t of out.tasks) {
    if (owner.has(t.id)) out.problems.push(`task id ${t.id} is used by ${owner.get(t.id)} and ${t.skill}; ids name the lab folders, so they must differ`);
    else owner.set(t.id, t.skill);
  }
  return out;
}
