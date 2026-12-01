#!/usr/bin/env node
/**
 * Skills Bench engine: runs an experiment from the command line, with no UI. It picks skills and tasks from the
 * registry, runs each task with and without its skill n times through an adapter from engine/adapters/ (claude, the
 * default) in throwaway run folders, within a cap, grades every run with the task's code grader, writes the
 * experiment folder (E4) and reports the with minus without differences per skill. Nothing compares one skill with
 * another, and nothing compares runs of one adapter with runs of another.
 *
 *   node apps/skills-bench/engine.mjs list
 *   node apps/skills-bench/engine.mjs plan --model <id> [--skill <name>]... [--task <id>]... [--n <n>] [--max-usd <x>] [--price <difficulty>=<usd>]...
 *   node apps/skills-bench/engine.mjs run --model <id> --runs <dir> --max-usd <x> [--adapter <id>] [--auth login|api-key] [--skill <name>]...
 *       [--task <id>]... [--n <n>] [--parallel <k>] [--seed <s>] [--price <difficulty>=<usd>]... [--pass-env <NAME>...]
 *   node apps/skills-bench/engine.mjs run --resume <experiment folder> --max-usd <x> [--adapter <id>] [--pass-env <NAME>...]
 *   node apps/skills-bench/engine.mjs report <experiment folder> [--write]
 *   node apps/skills-bench/engine.mjs adapter-check --adapter <id> --model <id> --max-usd <x> --runs <dir> [--timeout-min <m>]
 *       [--pass-env <NAME>...]
 *
 * Every command but run --resume takes [--settings <file>] (default apps/skills-bench/engine.json); a resume uses the
 * settings the experiment recorded. The runbook is apps/skills-bench/engine/ENGINE.md; adapter-check is in
 * engine/CODEX.md. SKILL_EVAL_CLAUDE and SKILL_BENCH_CODEX name the commands to run instead of claude and codex; the
 * tests use them.
 * Exit codes: 0 done; 1 refused or failed; 2 usage. Node 20+, standard library only.
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, UsageError, USAGE } from './engine/args.mjs';
import { Refused, listCommand, planCommand } from './engine/plan.mjs';
import { runCommand } from './engine/experiment.mjs';
import { resumeCommand } from './engine/resume.mjs';
import { adapterCheckCommand } from './engine/canary.mjs';
import { readExperiment } from './engine/results.mjs';
import { summarizeExperiment } from './engine/summary.mjs';
import { renderExperimentReport } from './engine/report.mjs';

export const SEPARATOR = '\n----- summary.json -----\n';

/** report: the report and summary of one experiment folder, printed, or written into it with --write. */
function reportCommand(o, out, err) {
  const dir = resolve(o.dir);
  let read;
  try {
    read = readExperiment(dir);
  } catch (e) {
    err(`report: ${e.message}`);
    return 1;
  }
  const summary = summarizeExperiment(read);
  const report = renderExperimentReport(summary);
  const json = `${JSON.stringify(summary, null, 2)}\n`;
  if (!o.write) {
    out(`${report}${SEPARATOR}${json}`);
    return 0;
  }
  for (const [name, text] of [['REPORT.md', report], ['summary.json', json]]) {
    writeFileSync(join(dir, name), text);
    out(`wrote ${join(dir, name)}\n`);
  }
  return 0;
}

export async function main(argv, out = (s) => process.stdout.write(s), err = (s) => process.stderr.write(s)) {
  const line = (s) => out(`${s}\n`);
  const eline = (s) => err(`${s}\n`);
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    err(`${e.message ? `${e.message}\n` : ''}${USAGE}\n`);
    return 2;
  }
  try {
    if (o.cmd === 'list') return listCommand(o, line, eline);
    if (o.cmd === 'plan') return planCommand(o, line, eline);
    if (o.cmd === 'run') return await (o.resume === undefined ? runCommand : resumeCommand)(o, line, eline);
    if (o.cmd === 'adapter-check') return await adapterCheckCommand(o, line, eline);
    return reportCommand(o, out, eline);
  } catch (e) {
    if (e instanceof Refused) {
      for (const l of e.lines) eline(`refused: ${l}`);
      return 1;
    }
    eline(`failed: ${e.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
