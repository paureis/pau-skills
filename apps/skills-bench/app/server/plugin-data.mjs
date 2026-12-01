// Skills Bench app: the input an exporter plug-in gets, built only from what the app already reads. One experiment,
// or one task of one skill; skills in name order by code unit, each with its own summary.skills[<name>] only, so no
// field compares or pools two skills (decision 39). apps/skills-bench/app/PLUGINS.md is the contract.
import { summarizeExperiment } from '../../engine/summary.mjs';
import { findExperiment, taskOf, taskRuns, promptOf } from './data.mjs';
import { hasPlainFile, listFiles, readDiff, readRunFileText, runFolder } from './files.mjs';
import { CONTRACT } from './plugins.mjs';
import { byCodeUnit } from './format.mjs';

const MB = 1024 * 1024;
export const INPUT_LIMITS = { files: 200, total: 256 * MB };
// The money of the experiment is over every skill at once: a note about one skill must not carry it.
const POOLED = ['spentMicros', 'estimateMicros', 'capMicros'];
const RECORD_DROP = ['finalText', 'truncated', 'hasDiff', 'hasFiles'];

/**
 * The exporter input of a scope { experiment, skill, task } (skill and task both null for the whole experiment).
 * ctx is the app's { runs, results, settings, running }. Throws the HttpError of findExperiment or taskOf for a scope
 * that is not there. Past limits.total bytes of diff and file text, files are left out (counted in filesOmitted) and
 * truncated is true.
 */
export function exportInput(ctx, scope, limits = INPUT_LIMITS) {
  const e = findExperiment(ctx, scope.experiment);
  const skill = scope.skill ?? null;
  const task = scope.task ?? null;
  if (skill !== null || task !== null) taskOf(e, skill, task);
  const summary = summarizeExperiment(e.read);
  const facts = Object.fromEntries(Object.entries(summary.experiment).filter(([k]) => !POOLED.includes(k)));
  let total = 0;
  let truncated = false;
  const fits = (bytes) => {
    if (total + bytes > limits.total) { truncated = true; return false; }
    total += bytes;
    return true;
  };
  const runOf = (name, t, r) => {
    const record = Object.fromEntries(Object.entries(r).filter(([k]) => !RECORD_DROP.includes(k)));
    const run = { arm: r.arm, n: r.n, record, finalText: r.finalText, finalTextTruncated: r.truncated, hasTranscript: false, diff: null, files: [], filesOmitted: 0 };
    if (e.kind === 'pilot') return run;
    const dir = runFolder(e.dir, name, t, r.arm, r.n);
    run.hasTranscript = hasPlainFile(dir, 'transcript.jsonl');
    const diff = readDiff(dir);
    // A diff is cut at 1 MB and always kept; it counts toward the total that leaves files out.
    if (diff) { total += Buffer.byteLength(diff.text, 'utf8'); run.diff = diff; }
    const listed = listFiles(dir);
    for (const path of listed.slice(0, limits.files)) {
      const f = readRunFileText(dir, path);
      if (f.text !== null && !fits(Buffer.byteLength(f.text, 'utf8'))) { run.filesOmitted += 1; continue; }
      run.files.push({ path, ...f });
    }
    run.filesOmitted += Math.max(0, listed.length - limits.files);
    return run;
  };
  const names = skill !== null ? [skill] : Object.keys(summary.skills).sort(byCodeUnit);
  const skills = names.map((name) => ({
    name,
    summary: summary.skills[name],
    tasks: summary.skills[name].tasks.filter((t) => task === null || t.task === task).map((t) => ({
      task: t.task, prompt: promptOf(e, name, t.task), runs: taskRuns(e, name, t.task).map((r) => runOf(name, t.task, r)),
    })),
  }));
  return {
    contract: CONTRACT, scope: { experiment: e.id, skill, task }, truncated,
    experiment: { id: e.id, kind: e.kind, notes: [...e.notes], facts }, skills,
  };
}
