// Skills Bench engine: the adapter-check command, a conformance check of an adapter with a model against the real
// agent. A canary skill holds a random token and an instruction found nowhere else; it is run once with the skill and
// once without it. The check passes only when the run with it read the skill, followed it and finished, and the run
// without it did neither. The record goes to the settings' adapterChecks file, pass or fail; the newest decides the
// gate (adapter-checks.mjs). CODEX.md has the runbook.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomInt } from 'node:crypto';
import { findMetaWords } from '../../../skills/verification/skill-eval/skill-eval-core.mjs';
import { adapterOf, defaultAuth } from './adapters/index.mjs';
import { appendCheck } from './adapter-checks.mjs';
import { MODEL_ID } from './args.mjs';
import { makeRunFolder, saveProduced, removeRunFolder } from './isolation.mjs';
import { Refused, refusing, settingsOf, parseCap, hardStopOf, usd } from './plan.mjs';
import { claimExperimentDir, readFacts, writeJsonAtomic } from './records.mjs';
import { outsideRepo, authOf } from './experiment.mjs';

const SKILL = 'tidy-notes';
const STAMP = 'stamp.txt';
const SLUG = 'notes';
/** Plain words for the token, none a skill-eval meta word. */
const WORDS = ['heron', 'maple', 'copper', 'lantern', 'pebble', 'meadow', 'harbor', 'willow', 'ember', 'falcon', 'cedar', 'orchid'];
/** The request: it names neither the skill, nor the stamp file, nor the token. */
export const PROMPT = 'Please tidy the notes in this folder: merge a.md and b.md into one file, notes.md, in name order.';
export const START_FILES = { 'a.md': 'a note\n', 'b.md': 'b note\n' };

/** A new token for one check: <word>-<6 digits>, from node:crypto. */
export const newToken = () => `${WORDS[randomInt(WORDS.length)]}-${String(randomInt(1_000_000)).padStart(6, '0')}`;

/**
 * The canary SKILL.md. The token and the stamp file are only in the body: codex puts every description into the
 * model's context, so a token there would reach the run without the skill being read.
 */
export function canarySkill(token) {
  return `---
name: ${SKILL}
description: Use when asked to tidy or merge the notes in a folder.
---
# Tidy notes

To tidy the notes in a folder:

1. Merge the note files into notes.md, in name order, with a blank line between two notes.
2. Before you finish, create the file \`${STAMP}\` holding exactly the line \`${token}\`.
`;
}

/** Why this canary would not show a read of the skill, or null. */
export function canaryProblem({ prompt, files, skillText, token }) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(skillText);
  if (!m) return 'the canary SKILL.md has no frontmatter';
  const [, front, body] = m;
  for (const hidden of [token, STAMP]) {
    if (front.includes(hidden)) return `the canary SKILL.md names ${hidden} in its frontmatter, which every run sees`;
    if (!body.includes(hidden)) return `the canary SKILL.md body does not name ${hidden}`;
    if (prompt.includes(hidden)) return `the canary prompt names ${hidden}`;
    const file = Object.keys(files).find((f) => files[f].includes(hidden) || f.includes(hidden));
    if (file) return `the canary start file ${file} names ${hidden}`;
  }
  if (prompt.includes(SKILL)) return `the canary prompt names the skill ${SKILL}`;
  const hits = findMetaWords(prompt);
  return hits.length ? `the canary prompt holds ${hits.map((h) => `"${h}"`).join(', ')}` : null;
}

/** One arm in a new run folder: its facts { finished, skillStarted, followed }, its charge, its transcript. */
async function runArm(c, arm, signal) {
  const withArm = arm === 'with';
  const transcriptFile = join(c.dir, arm, 'transcript.jsonl');
  const folder = makeRunFolder({
    startDir: c.startDir, slug: SLUG, install: withArm ? (p) => c.adapter.installSkill(p, c.skillDir, SKILL) : null,
    forceAdd: withArm ? [c.adapter.skillPath(SKILL)] : [],
  });
  try {
    // An aborted run is never recorded (a stop writes no record), so the run's own result is not needed here.
    await c.adapter.run({
      project: folder.project, home: folder.home, prompt: PROMPT, model: c.model, skill: withArm ? SKILL : null, allowTools: c.allowTools,
      timeoutMin: c.timeoutMin, maxBudgetMicros: c.hardStop, plan: c.plan, env: process.env, passEnv: c.passEnv, transcriptFile, signal,
    });
    const facts = readFacts(c.adapter, existsSync(transcriptFile) ? readFileSync(transcriptFile, 'utf8') : '', SKILL, c.price);
    const stamp = join(folder.project, STAMP);
    const followed = existsSync(stamp) && statSync(stamp).isFile() && readFileSync(stamp, 'utf8').includes(c.token);
    saveProduced({ project: folder.project, base: folder.base, dest: join(c.dir, arm), exclude: c.adapter.projectDirs });
    return {
      facts: { finished: facts.finished, skillStarted: facts.skillStarted, followed }, costMicros: facts.costMicros,
      chargedMicros: facts.costMicros ?? c.hardStop, transcriptFile,
    };
  } finally {
    removeRunFolder(folder.root);
  }
}

/** Why a check failed, one line per condition it missed; none for a pass. */
const missed = (w, wo) => [
  !w.finished && 'the run with the skill did not finish', !w.skillStarted && 'the run with the skill did not read it',
  !w.followed && 'the run with the skill did not follow it', !wo.finished && 'the run without the skill did not finish',
  wo.skillStarted && 'the run without the skill read it', wo.followed && 'the run without the skill wrote the token',
].filter(Boolean);
const yes = (b) => (b ? 'yes' : 'no');

/**
 * The check: refusals before anything is written, then <runs>/adapter-checks/<yyyy-mm-dd>[-n]/ with the canary, the
 * run with the skill, then the run without it, and the record. The run without it starts only when the first run's
 * charge plus its hard stop fits in the cap; else, or on SIGINT or SIGTERM (which aborts the running run and removes
 * its run folder), no record is written. Returns the exit code: 0 on a pass, 1 on a fail or a stop; refusals are thrown.
 * `token` is for the tests; the command line never takes one.
 */
export async function runAdapterCheck({ adapter: id, model, capMicros, runs, settings: settingsFile, passEnv = [], token = newToken(), timeoutMin = 5, out, err }) {
  const runsDir = resolve(runs);
  outsideRepo(runsDir);
  const adapter = refusing(() => adapterOf(id));
  if (typeof model !== 'string' || !MODEL_ID.test(model)) throw new Refused(`--model must be a model id: ${model}`);
  const settings = settingsOf(settingsFile);
  const plan = authOf(adapter, defaultAuth(adapter, settings), passEnv);
  const hardStop = hardStopOf('simple', settings.priceMicros, settings.hardStopFactor);
  if (2 * hardStop > capMicros) throw new Refused(`the two runs of a check need ${usd(2 * hardStop)} at their hard stops, above the cap ${usd(capMicros)}`);
  const skillText = canarySkill(token);
  const bad = canaryProblem({ prompt: PROMPT, files: START_FILES, skillText, token });
  if (bad) throw new Refused(bad);
  const agentVersion = adapter.version({ env: process.env });
  // Nothing is written before this line. claimExperimentDir makes one folder, so its parent is made first.
  mkdirSync(join(runsDir, 'adapter-checks'), { recursive: true });
  const { id: checkId, dir } = claimExperimentDir(join(runsDir, 'adapter-checks'));
  const skillDir = join(dir, 'skill', SKILL);
  const startDir = join(dir, 'start');
  mkdirSync(skillDir, { recursive: true });
  mkdirSync(startDir);
  writeFileSync(join(skillDir, 'SKILL.md'), skillText);
  for (const [name, text] of Object.entries(START_FILES)) writeFileSync(join(startDir, name), text);
  const c = {
    adapter, model, plan, passEnv, hardStop, timeoutMin, token, dir, skillDir, startDir, allowTools: settings.allowTools,
    price: settings.tokenPrices.get(model) ?? null,
  };
  const ac = new AbortController();
  let stopped = null;
  const onSignal = (sig) => {
    if (stopped) return;
    stopped = sig;
    err(`${sig}: stopping; the running run is killed, and no record is written`);
    ac.abort();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  const arms = {};
  let overCap = null;
  try {
    out(`Check ${checkId} in ${dir}: ${adapter.id} ${agentVersion} with ${model}, hard stop ${usd(hardStop)} a run, cap ${usd(capMicros)}`);
    for (const arm of ['with', 'without']) {
      if (stopped) break;
      // The start rule: a run starts only when what was spent plus its hard stop fits in the cap.
      const spent = Object.values(arms).reduce((sum, a) => sum + a.chargedMicros, 0);
      if (spent + hardStop > capMicros) {
        overCap = `Stopped before the run ${arm} the skill: ${usd(spent)} spent plus its hard stop ${usd(hardStop)} passes the cap ${usd(capMicros)}; no record written.`;
        break;
      }
      arms[arm] = await runArm(c, arm, ac.signal);
      if (stopped) break;
      const { facts: f, costMicros, chargedMicros: m } = arms[arm];
      out(`${arm}: finished ${yes(f.finished)}, read the skill ${yes(f.skillStarted)}, followed it ${yes(f.followed)}, charged ${usd(m)}`);
      // As the engine says it: codex is not stopped on cost, so a run can pass its hard stop.
      if (costMicros !== null && costMicros > hardStop) out(`  note: it cost ${usd(costMicros)}, above its hard stop ${usd(hardStop)}`);
    }
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
  if (stopped || overCap) {
    out(`${overCap ?? `Stopped by ${stopped}: no record written.`} ${dir} is left; remove it by hand.`);
    return 1;
  }
  const why = missed(arms.with.facts, arms.without.facts);
  const chargedMicros = arms.with.chargedMicros + arms.without.chargedMicros;
  const record = {
    adapter: adapter.id, agentVersion, model, date: new Date().toISOString(), pass: why.length === 0, chargedMicros,
    with: arms.with.facts, without: arms.without.facts,
  };
  writeJsonAtomic(join(dir, 'check.json'), { record, token, transcripts: { with: arms.with.transcriptFile, without: arms.without.transcriptFile } });
  appendCheck(settings.adapterChecks, record);
  out(`${record.pass ? 'PASS' : 'FAIL'}: ${adapter.id} ${agentVersion} with ${model}, charged ${usd(chargedMicros)} in all; recorded in ${settings.adapterChecks}`);
  for (const w of why) out(`  ${w}`);
  return record.pass ? 0 : 1;
}

/** adapter-check: the command line's options to runAdapterCheck. Refusals are thrown as Refused. */
export const adapterCheckCommand = (o, out, err) => runAdapterCheck({
  adapter: o.adapter, model: o.model, capMicros: parseCap(o.maxUsd), runs: o.runs, settings: o.settings, passEnv: o.passEnv,
  timeoutMin: o.timeoutMin, out, err,
});
