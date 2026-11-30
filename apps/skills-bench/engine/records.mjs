// Skills Bench engine: the records of one experiment, split from experiment.mjs to keep each file small. The E4
// formats, the checks the engine makes before it writes (readExperiment does not make them), atomic writes, the
// experiment folder's id, and the result record of one run, from the run or from what its folder holds.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { lastResult } from '../lib/run/collect.mjs';
import { claude } from './adapters/claude.mjs';
import { experimentProblem } from './results.mjs';
import { Refused } from './plan.mjs';

export const EXPERIMENT_FORMAT = 'skills-bench-experiment/1';
export const RUN_FORMAT = 'skills-bench-engine-run/1';
export const STATUSES = ['planned', 'running', 'done', 'partial', 'not run (cap)', 'failed'];
export const NOT_FINISHED = 'the run did not finish';
export const STOPPED = 'the experiment stopped before this run was graded';
const LAST_ID = 9999;
// What read() gives for a run folder with a missing or empty transcript.
const NO_FACTS = { finished: false, modelReported: null, costMicros: null, turns: 0, toolCalls: 0, failedToolCalls: 0, denials: 0, skillStarted: false, resultSubtype: null };

/** Writes JSON through a temp file in the same folder and a rename, so a reader never sees half a file. */
export function writeJsonAtomic(file, data) {
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.tmp`);
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(tmp, file);
}

/** Why the engine may not write this result record, or null. readExperiment does not check these. */
export function recordProblem(r) {
  if (typeof r.skillStarted !== 'boolean') return `skillStarted ${JSON.stringify(r.skillStarted)} is not true or false`;
  if (!Number.isSafeInteger(r.denials) || r.denials < 0) return `denials ${JSON.stringify(r.denials)} is not a whole number`;
  if (r.grade === null && typeof r.gradeError !== 'string') return `gradeError ${JSON.stringify(r.gradeError)} is not a string, and grade is null`;
  return null;
}

/** Writes a result.json after its own checks; throws, writing nothing, on a problem. */
export function writeResult(file, r) {
  const why = recordProblem(r);
  if (why) throw new Error(`the engine will not write ${file}: ${why}`);
  writeJsonAtomic(file, r);
}

/** Writes experiment.json after readExperiment's check and the task status check; throws, writing nothing, on a problem. */
export function writeExperiment(dir, x) {
  const bad = x.tasks.find((t) => !STATUSES.includes(t.status));
  const why = bad ? `task ${bad.skill}/${bad.task} has status ${JSON.stringify(bad.status)}, not one of ${STATUSES.join(', ')}` : experimentProblem(x);
  if (why) throw new Error(`the engine will not write ${join(dir, 'experiment.json')}: ${why}`);
  writeJsonAtomic(join(dir, 'experiment.json'), x);
}

/** A new experiment folder <runs>/<yyyy-mm-dd> (the UTC date), else the first free -2 to -9999: { id, dir }. */
export function claimExperimentDir(runs, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  for (let i = 1; i <= LAST_ID; i++) {
    const id = i === 1 ? day : `${day}-${i}`;
    try {
      mkdirSync(join(runs, id));
      return { id, dir: join(runs, id) };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  throw new Refused(`${runs} holds experiments ${day} to ${day}-${LAST_ID} already`);
}

export const runDir = (ctx, r) => join(ctx.dir, r.task.skill, r.task.id, r.arm, String(r.n));

/** One result.json record. f holds what this run gave: facts from read(), the money, the grade and the process. */
export function record(ctx, r, f) {
  const { x } = ctx;
  const hardStopMicros = ctx.hardStop(r.task);
  return {
    format: RUN_FORMAT, experiment: x.id, skill: r.task.skill, task: r.task.id, arm: r.arm, n: r.n, difficulty: r.task.difficulty,
    adapter: claude.id, auth: x.auth, isolation: x.isolation, model: x.model, modelReported: f.facts.modelReported ?? null,
    startedAt: f.startedAt, seconds: f.seconds, finished: f.finished, exit: f.exit ?? null, signal: f.signal ?? null,
    timedOut: !!f.timedOut, aborted: !!f.aborted, resultSubtype: f.facts.resultSubtype ?? null,
    costMicros: f.costMicros, chargedMicros: f.costMicros ?? hardStopMicros, hardStopMicros,
    turns: f.facts.turns, toolCalls: f.facts.toolCalls, failedToolCalls: f.facts.failedToolCalls, denials: f.facts.denials,
    skillStarted: f.facts.skillStarted, grade: f.grade, gradeError: f.gradeError,
  };
}

/**
 * What read() says of a transcript. An empty one, or one read() cannot take (a line such as `null`), gives the facts
 * of a run that did not finish, marked unreadable, so it is charged its hard stop and never blocks a resume.
 */
export function readFacts(text, skill) {
  if (!text.trim()) return NO_FACTS;
  try {
    return claude.read(text, { skill });
  } catch {
    return { ...NO_FACTS, unreadable: true };
  }
}

/**
 * The record of a run from what its <n>/ folder holds, for a run the engine could not finish recording: a missing or
 * empty transcript is a run that did not finish; otherwise read() says. It is never graded.
 */
export function folderRecord(ctx, r, gradeError = STOPPED) {
  const dir = runDir(ctx, r);
  const file = join(dir, 'transcript.jsonl');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const facts = readFacts(text, r.task.skill);
  const ms = facts.finished ? lastResult(text)?.duration_ms : null;
  return record(ctx, r, {
    facts, finished: facts.finished, startedAt: statSync(dir).mtime.toISOString(),
    seconds: facts.finished ? (typeof ms === 'number' ? Math.round(ms / 1000) : 0) : null,
    costMicros: facts.costMicros ?? (facts.finished ? ctx.hardStop(r.task) : null), grade: null, gradeError,
  });
}
