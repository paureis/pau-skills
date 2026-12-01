// The Skills Bench engine's adapter-check command (apps/skills-bench/engine/canary.mjs): the canary skill with a
// random token, run once with it and once without it through the adapter, and the check record it appends to the
// settings' adapterChecks file. Only a run that reads the skill, follows it and finishes, with neither in the run
// without it, passes. Every run goes to the fake codex (SKILL_BENCH_CODEX, set below before anything runs) and every
// check is asserted on the fake's log, so a run of the real codex fails the test. Nothing calls a model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from './helpers.mjs';
import { runAdapterCheck, canarySkill, canaryProblem, newToken, PROMPT, START_FILES } from '../apps/skills-bench/engine/canary.mjs';
import { appendCheck, loadChecks } from '../apps/skills-bench/engine/adapter-checks.mjs';
import { parseArgs } from '../apps/skills-bench/engine/args.mjs';
import { findMetaWords } from '../skills/verification/skill-eval/skill-eval-core.mjs';
import {
  FAKE, FAKE_CODEX, CODEX_ENV, KEY, FAKE_RUN_MICROS, sandbox, startEngine, runLogs, readJson, filesUnder, until, leftRoots,
  codexRecord, codexSettings, codexArgs, codexEngine,
} from './fixtures/skills-bench/engine/experiment/helpers.mjs';

process.env.SKILL_BENCH_CODEX = FAKE_CODEX;
process.env.SKILL_EVAL_CLAUDE = FAKE;
process.env.TMPDIR = tempDir('q-');
const T = { timeout: 60000 };
const TRACKED = repo('apps', 'skills-bench', 'engine', 'adapter-checks.json');
const TRACKED_BYTES = readFileSync(TRACKED);
const PASS_ENV = ['--pass-env', 'FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE'];
const checkArgs = (s, settings, ...extra) => ['adapter-check', '--adapter', 'codex', '--model', 'fake-model', '--max-usd', '1', '--runs', s.runs,
  '--settings', settings, ...extra, ...PASS_ENV];
/** The one check folder of a sandbox. */
function checkDir(s) {
  const ids = readdirSync(join(s.runs, 'adapter-checks'));
  assert.equal(ids.length, 1, ids.join(', '));
  return join(s.runs, 'adapter-checks', ids[0]);
}
/** One check through the command line in a new sandbox: { s, settings, r, checks (the records file after it) }. */
function check(mode) {
  const s = sandbox();
  const settings = codexSettings(s, { checks: [] });
  const r = codexEngine(s, checkArgs(s, settings), { FAKE_ENGINE_MODE: mode });
  return { s, settings, r, checks: loadChecks(readJson(settings).adapterChecks) };
}
const ARM = (finished, skillStarted, followed) => ({ finished, skillStarted, followed });

test('a fake that reads the skill, follows it and finishes passes: exit 0, PASS and a pass record appended', T, () => {
  const { s, settings, r, checks } = check('canary-follow');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(runLogs(s).length, 2, 'the fake codex ran both arms');
  assert.deepEqual(runLogs(s).map((l) => l.skill), ['tidy-notes', null]);
  assert.match(r.stdout, /^with: finished yes, read the skill yes, followed it yes, charged \$0\.004275$/m);
  assert.match(r.stdout, /^without: finished yes, read the skill no, followed it no, charged \$0\.004275$/m);
  assert.match(r.stdout, /^PASS: codex codex-cli 9\.9\.9 with fake-model, charged \$0\.00855/m);
  assert.equal(checks.length, 1);
  const [rec] = checks;
  assert.deepEqual({ ...rec, date: 'x' }, {
    adapter: 'codex', agentVersion: 'codex-cli 9.9.9', model: 'fake-model', date: 'x', pass: true, chargedMicros: 2 * FAKE_RUN_MICROS,
    with: ARM(true, true, true), without: ARM(true, false, false),
  });
  // The check folder: the record, the token and the transcripts; what each arm made, without .agents and .codex.
  const dir = checkDir(s);
  const kept = readJson(join(dir, 'check.json'));
  assert.deepEqual(kept.record, rec);
  assert.match(kept.token, /^[a-z]+-\d{6}$/);
  assert.equal(readFileSync(join(dir, 'with', 'files', 'stamp.txt'), 'utf8'), `${kept.token}\n`);
  for (const arm of ['with', 'without']) assert.ok(existsSync(kept.transcripts[arm]), arm);
  const files = filesUnder(dir).map((f) => f.slice(dir.length));
  assert.ok(!files.some((f) => /\/files\/\.(agents|codex)\//.test(f)), files.join(', '));
  for (const f of filesUnder(dir)) assert.ok(!readFileSync(f, 'utf8').includes(KEY), `${f} holds the key`);
  assert.deepEqual(leftRoots(s), []);
  // The record opens the gate for a run of codex with this model.
  const run = codexEngine(s, codexArgs(s, settings));
  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(readJson(join(s.runs, readdirSync(s.runs).find((n) => /^\d{4}-/.test(n)), 'experiment.json')).adapterCheck, rec);
  // A later failing check is appended too, and it closes the gate again.
  const again = codexEngine(s, checkArgs(s, settings), { FAKE_ENGINE_MODE: 'canary-ignore' });
  assert.equal(again.code, 1, again.stdout + again.stderr);
  const both = loadChecks(readJson(settings).adapterChecks);
  assert.deepEqual(both.map((c) => c.pass), [true, false]);
  const refused = codexEngine(s, codexArgs(s, settings));
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /refused: the newest check of adapter codex with model fake-model .* failed/);
});

test('every fake that misses one pass condition fails, with a fail record that says which', T, () => {
  const cases = {
    '': [ARM(true, true, false), ARM(true, false, false)],
    'canary-read': [ARM(true, true, false), ARM(true, false, false)],
    'canary-ignore': [ARM(true, false, false), ARM(true, false, false)],
    'canary-silent': [ARM(true, false, true), ARM(true, false, false)],
    'canary-wrong': [ARM(true, true, false), ARM(true, false, false)],
    'canary-unfinished-with': [ARM(false, true, true), ARM(true, false, false)],
    'canary-unfinished-without': [ARM(true, true, true), ARM(false, false, false)],
    'canary-peek': [ARM(true, true, true), ARM(true, true, false)],
  };
  for (const [mode, [w, wo]] of Object.entries(cases)) {
    const { s, r, checks } = check(mode);
    assert.equal(r.code, 1, `${mode}: ${r.stdout}${r.stderr}`);
    assert.equal(runLogs(s).length, 2, mode);
    assert.match(r.stdout, /^FAIL: codex codex-cli 9\.9\.9 with fake-model, charged \$/m, mode);
    assert.equal(checks.length, 1, mode);
    assert.deepEqual([checks[0].pass, checks[0].with, checks[0].without], [false, w, wo], mode);
    // An unfinished fake run prints no usage, so it is charged its hard stop.
    const charge = (arm) => (arm.finished ? FAKE_RUN_MICROS : 300_000);
    assert.equal(checks[0].chargedMicros, charge(w) + charge(wo), mode);
  }
});

test('a without run that writes the token fails the check (runAdapterCheck with a known token)', T, async () => {
  const s = sandbox();
  const settings = codexSettings(s, { checks: [] });
  const token = 'heron-123456';
  const { code, lines } = await inProcess(s, settings, { FAKE_ENGINE_MODE: 'canary-leak', FAKE_CANARY_TOKEN: token }, { token });
  assert.equal(code, 1, lines.join('\n'));
  assert.equal(runLogs(s).length, 2);
  assert.ok(lines.some((l) => l.startsWith('FAIL: ')), lines.join('\n'));
  const [rec] = loadChecks(readJson(settings).adapterChecks);
  assert.deepEqual([rec.pass, rec.with, rec.without], [false, ARM(true, true, true), ARM(true, false, true)]);
  assert.equal(readJson(join(checkDir(s), 'check.json')).token, token);
  assert.deepEqual(leftRoots(s), []);
});

/** runAdapterCheck in this process with the fake codex: { code, lines }. `set` goes into process.env for the call. */
async function inProcess(s, settings, set, opts = {}) {
  const all = { TMPDIR: s.tmp, CODEX_API_KEY: KEY, FAKE_ENGINE_LOG: s.log, ...set };
  const was = Object.fromEntries(Object.keys(all).map((k) => [k, process.env[k]]));
  Object.assign(process.env, all);
  const lines = [];
  try {
    const code = await runAdapterCheck({
      adapter: 'codex', model: 'fake-model', capMicros: 1_000_000, runs: s.runs, settings, timeoutMin: 1,
      passEnv: ['FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE', 'FAKE_CANARY_TOKEN'], out: (l) => lines.push(l), err: (l) => lines.push(l), ...opts,
    });
    return { code, lines };
  } finally {
    for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

test('the time limit reaches both runs: a short one stops two runs that hang, and the check fails', T, async () => {
  const s = sandbox();
  const settings = codexSettings(s, { checks: [] });
  const started = Date.now();
  const { code, lines } = await inProcess(s, settings, { FAKE_ENGINE_MODE: 'hang' }, { timeoutMin: 0.005 });
  const took = Date.now() - started;
  assert.equal(code, 1, lines.join('\n'));
  assert.equal(runLogs(s).length, 2);
  // Both got SIGTERM at the limit; a fake left alone exits by itself after 6 s and gets none.
  assert.equal(readdirSync(s.log).filter((n) => n.startsWith('term-')).length, 2);
  assert.ok(took < 11000, `the check took ${took} ms`);
  const [rec] = loadChecks(readJson(settings).adapterChecks);
  assert.deepEqual([rec.pass, rec.with.finished, rec.without.finished], [false, false, false]);
});

test('a run that costs more than its hard stop gets a note; the run without the skill starts only within the cap', T, () => {
  // Output at $3,000 per million tokens: the fake's run costs $0.901275, above its $0.3 hard stop.
  const price = { input: '1.25', cachedInput: '0.125', output: '3000' };
  const s = sandbox();
  const settings = codexSettings(s, { checks: [], price });
  const r = codexEngine(s, checkArgs(s, settings), { FAKE_ENGINE_MODE: 'canary-follow' });
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(runLogs(s).length, 1, 'the run without the skill never started');
  assert.match(r.stdout, /^with: finished yes, read the skill yes, followed it yes, charged \$0\.901275$/m);
  assert.match(r.stdout, /^ {2}note: it cost \$0\.901275, above its hard stop \$0\.3$/m);
  assert.match(r.stdout, /^Stopped before the run without the skill: \$0\.901275 spent plus its hard stop \$0\.3 passes the cap \$1; no record written\./m);
  assert.doesNotMatch(r.stdout, /^(PASS|FAIL)/m);
  assert.deepEqual(loadChecks(readJson(settings).adapterChecks), []);
  assert.ok(!existsSync(join(checkDir(s), 'check.json')));
  assert.deepEqual(leftRoots(s), []);
  // With room in the cap both run, each with its note, and the check records its real cost.
  const t = sandbox();
  const room = codexSettings(t, { checks: [], price });
  const ok = codexEngine(t, checkArgs(t, room).map((a) => (a === '1' ? '5' : a)), { FAKE_ENGINE_MODE: 'canary-follow' });
  assert.equal(ok.code, 0, ok.stdout + ok.stderr);
  assert.equal(ok.stdout.split('  note: it cost $0.901275, above its hard stop $0.3\n').length, 3, ok.stdout);
  assert.equal(loadChecks(readJson(room).adapterChecks)[0].chargedMicros, 1_802_550);
});

test('a check with no token price charges each run its hard stop', T, () => {
  const s = sandbox();
  const settings = codexSettings(s, { checks: [], price: null });
  const r = codexEngine(s, checkArgs(s, settings), { FAKE_ENGINE_MODE: 'canary-follow' });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(loadChecks(readJson(settings).adapterChecks)[0].chargedMicros, 600_000);
});

test('a cap below two hard stops, or a runs folder inside the repository, is refused with nothing written', T, () => {
  for (const [args, pattern] of [
    [(s, st) => checkArgs(s, st).map((a) => (a === '1' ? '0.599999' : a)), /refused: .*\$0\.6.*\$0\.599999/],
    [(s, st) => checkArgs(s, st).map((a) => (a === s.runs ? repo('tests', 'runs-here') : a)), /refused: the runs folder .* is inside the repository/],
  ]) {
    const s = sandbox();
    const settings = codexSettings(s, { checks: [] });
    const r = codexEngine(s, args(s, settings), { FAKE_ENGINE_MODE: 'canary-follow' });
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.match(r.stderr, pattern);
    assert.ok(!existsSync(s.runs) && !existsSync(repo('tests', 'runs-here')), 'nothing is written');
    assert.equal(runLogs(s).length, 0);
    assert.deepEqual(loadChecks(readJson(settings).adapterChecks), []);
  }
});

test('adapter-check takes --adapter, --model, --max-usd and --runs, and --timeout-min from 1 to 30 (5 by default)', () => {
  const base = ['adapter-check', '--adapter', 'codex', '--model', 'm', '--max-usd', '1', '--runs', '/r'];
  assert.equal(parseArgs(base).timeoutMin, 5);
  assert.equal(parseArgs([...base, '--timeout-min', '30']).timeoutMin, 30);
  for (const bad of [[...base, '--timeout-min', '0'], [...base, '--timeout-min', '31'], [...base, '--token', 'x'], base.slice(0, 7), base.filter((a) => a !== '--model' && a !== 'm')]) {
    assert.throws(() => parseArgs(bad), (e) => e.constructor.name === 'UsageError', bad.join(' '));
  }
  const s = sandbox();
  assert.equal(codexEngine(s, ['adapter-check', '--adapter', 'codex']).code, 2);
});

test('the canary: the token only in the skill body, never in the prompt, the start files or the description', () => {
  const token = newToken();
  assert.match(token, /^[a-z]+-\d{6}$/);
  assert.deepEqual(findMetaWords(token), []);
  assert.notEqual(newToken(), newToken(), 'two tokens in a row differ (one in a million they would not)');
  const skill = canarySkill(token);
  const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(skill);
  assert.match(front, /^name: tidy-notes$/m);
  assert.match(front, /^description: .*(tidy|merg)/m);
  for (const hidden of [token, 'stamp.txt']) {
    assert.ok(!front.includes(hidden), `${hidden} in the frontmatter`);
    assert.ok(body.includes(hidden), `${hidden} not in the body`);
    assert.ok(!PROMPT.includes(hidden), `${hidden} in the prompt`);
    for (const text of Object.values(START_FILES)) assert.ok(!text.includes(hidden));
  }
  assert.match(body, /Before you finish, create the file `stamp\.txt` holding exactly the line `[a-z]+-\d{6}`/);
  assert.ok(!PROMPT.includes('tidy-notes'));
  assert.deepEqual(Object.keys(START_FILES), ['a.md', 'b.md']);
  assert.equal(canaryProblem({ prompt: PROMPT, files: START_FILES, skillText: skill, token }), null);
});

test('canaryProblem refuses the token in the description, prompt or a start file, stamp.txt outside the body, and a meta word', () => {
  const token = 'maple-000123';
  const skill = canarySkill(token);
  const ok = { prompt: PROMPT, files: START_FILES, skillText: skill, token };
  for (const bad of [
    { skillText: skill.replace('description: ', `description: ${token} `) },
    { skillText: skill.replace('description: ', 'description: stamp.txt ') },
    { prompt: `${PROMPT} ${token}` }, { prompt: `${PROMPT} Also make stamp.txt.` }, { prompt: `${PROMPT} This is a test.` },
    { files: { ...START_FILES, 'b.md': `b ${token}\n` } }, { files: { ...START_FILES, 'a.md': 'see stamp.txt\n' } },
    { skillText: skill.replaceAll(token, 'other-000000') },
  ]) {
    const why = canaryProblem({ ...ok, ...bad });
    assert.ok(typeof why === 'string' && why.length > 0, JSON.stringify(bad).slice(0, 80));
  }
});

test('two checks get different tokens', T, () => {
  const a = check('canary-follow');
  const b = check('canary-follow');
  assert.notEqual(readJson(join(checkDir(a.s), 'check.json')).token, readJson(join(checkDir(b.s), 'check.json')).token);
});

test('appendCheck adds a valid record, makes the file when missing, and refuses a bad record with nothing written', () => {
  const s = sandbox();
  const file = join(s.dir, 'new', 'checks.json');
  appendCheck(file, codexRecord());
  appendCheck(file, codexRecord({ pass: false }));
  assert.deepEqual(loadChecks(file).map((c) => c.pass), [true, false]);
  const before = readFileSync(file, 'utf8');
  assert.throws(() => appendCheck(file, { ...codexRecord(), token: 'x' }), /token is not a field/);
  assert.throws(() => appendCheck(file, codexRecord({ chargedMicros: 1.5 })), /chargedMicros/);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.deepEqual(readdirSync(join(s.dir, 'new')), ['checks.json'], 'no temp file is left');
});

test('a SIGINT during the with run stops the check: exit 1, no record and no run folder left', T, async () => {
  const s = sandbox();
  const settings = codexSettings(s, { checks: [] });
  const { child, done } = startEngine(s, checkArgs(s, settings), { ...CODEX_ENV, FAKE_ENGINE_MODE: 'wait' });
  // The handlers are in place before the first run starts, so the fake's log record means a SIGINT is caught.
  await until(() => runLogs(s).length === 1, 20000, 'the with run');
  child.kill('SIGINT');
  const end = await done;
  assert.equal(end.code, 1, end.stdout + end.stderr);
  assert.match(end.stderr, /SIGINT: stopping/);
  assert.doesNotMatch(end.stderr, /failed:/);
  assert.match(end.stdout, /^Stopped by SIGINT: no record written\./m);
  assert.doesNotMatch(end.stdout, /^(PASS|FAIL)/m);
  assert.equal(runLogs(s).length, 1, 'the without run never started');
  assert.deepEqual(loadChecks(readJson(settings).adapterChecks), []);
  assert.deepEqual(leftRoots(s), []);
});

test('the tracked adapter-checks.json is byte for byte as it was', () => {
  assert.deepEqual(readFileSync(TRACKED), TRACKED_BYTES);
});
