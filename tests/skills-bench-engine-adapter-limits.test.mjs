// The limits of the Skills Bench engine's claude adapter (apps/skills-bench/engine/adapters/claude.mjs): which
// variables a caller may pass on, the range of timeoutMin, and the last deadline of a run that was killed. The rest of
// the adapter is in tests/skills-bench-engine-adapter.test.mjs. Nothing here calls a model or reads the real HOME.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { claude } from '../apps/skills-bench/engine/adapters/claude.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, 'fixtures', 'skills-bench', 'engine');
const LOG_PASS = ['FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE'];
const saved = { TMPDIR: process.env.TMPDIR, SKILL_EVAL_CLAUDE: process.env.SKILL_EVAL_CLAUDE };
let TMP;

before(() => {
  TMP = realpathSync(mkdtempSync(join(tmpdir(), 'q-')));
  process.env.TMPDIR = TMP;
  process.env.SKILL_EVAL_CLAUDE = join(FIX, 'fake-claude.mjs');
});
after(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(TMP, { recursive: true, force: true });
});

/** A project with the skill, its empty HOME, a user HOME, a log folder, and the arguments of one run. */
function setup(extra = {}) {
  const root = realpathSync(mkdtempSync(join(TMP, 'p-')));
  const f = { root, project: join(root, 'notes'), home: join(root, 'home'), user: join(root, 'user'), log: join(root, 'log') };
  for (const d of [f.project, f.home, f.user, f.log]) mkdirSync(d);
  claude.installSkill(f.project, join(FIX, 'adapter', 'skill'), 'tidy-notes');
  const env = { PATH: process.env.PATH, TMPDIR: TMP, HOME: f.user, FAKE_ENGINE_LOG: f.log, ANTHROPIC_API_KEY: 'value-a', ...extra };
  const args = {
    project: f.project, home: f.home, prompt: 'Tidy the notes.', model: 'm', skill: 'tidy-notes', timeoutMin: 1,
    plan: claude.authPlan({ auth: 'api-key', env }), env, passEnv: LOG_PASS, transcriptFile: join(root, 'out', 'run.jsonl'),
  };
  return { f, env, args };
}

const fakeCalls = (f) => readdirSync(f.log).filter((n) => n.endsWith('.json')).length;

test('a passEnv naming HOME or any ANTHROPIC_ or CLAUDE_ variable other than the plan\'s own is refused', async () => {
  const { f, env, args } = setup();
  try {
    for (const name of ['CLAUDE_CONFIG_DIR', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'HOME']) {
      const passEnv = [...LOG_PASS, name];
      await assert.rejects(claude.run({ ...args, passEnv }), new RegExp(`passEnv names ${name}\\b`));
      assert.match(claude.checkAuth(args.plan, { env, passEnv }), new RegExp(`passEnv names ${name}\\b`));
    }
    assert.equal(fakeCalls(f), 0);
    // The plan's own variable may be named again.
    const res = await claude.run({ ...args, passEnv: [...LOG_PASS, 'ANTHROPIC_API_KEY'] });
    assert.equal(res.exit, 0);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('timeoutMin must be finite, above 0 and at most 120', async () => {
  const { f, args } = setup();
  try {
    for (const timeoutMin of [0, -1, 121, Infinity, Number.NaN, '5']) {
      await assert.rejects(claude.run({ ...args, timeoutMin }), /timeoutMin/, String(timeoutMin));
    }
    assert.equal(fakeCalls(f), 0);
    assert.equal((await claude.run({ ...args, timeoutMin: 120 })).exit, 0);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a killed run whose grandchild left the process group and holds its output still ends', { timeout: 15000 }, async () => {
  const { f, args } = setup({ FAKE_ENGINE_MODE: 'escape' });
  const started = Date.now();
  try {
    const res = await claude.run({ ...args, timeoutMin: 0.005 });
    const took = Date.now() - started;
    assert.equal(res.timedOut, true);
    assert.equal(res.signal, 'SIGKILL');
    // Timeout 0.3 s, SIGKILL 2 s later, the last deadline 2 s after that; the grandchild holds on for 12 s.
    assert.ok(took < 7000, `the run took ${took} ms`);
  } finally {
    for (const n of readdirSync(f.log).filter((x) => x.startsWith('escaped-'))) {
      try { process.kill(Number(n.slice('escaped-'.length)), 'SIGKILL'); } catch { /* already gone */ }
    }
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('an aborted run has its process group killed like a timeout and says aborted', { timeout: 15000 }, async () => {
  const { f, args } = setup({ FAKE_ENGINE_MODE: 'hang' });
  try {
    assert.equal((await claude.run({ ...args, passEnv: ['FAKE_ENGINE_LOG'] })).aborted, false);
    const ac = new AbortController();
    const started = Date.now();
    const running = claude.run({ ...args, signal: ac.signal });
    // Abort once the fake has started and set its SIGTERM handler.
    const calls = fakeCalls(f);
    while (fakeCalls(f) === calls) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 300));
    ac.abort();
    const res = await running;
    const took = Date.now() - started;
    assert.equal(res.aborted, true);
    assert.equal(res.timedOut, false);
    assert.equal(res.signal, 'SIGKILL');
    assert.ok(readdirSync(f.log).some((n) => n.startsWith('term-')), 'the group got SIGTERM first');
    // The fake sleeps 6 s; SIGTERM, then SIGKILL 2 s later.
    assert.ok(took < 5000, `the run took ${took} ms`);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('no test leaves a folder behind in the temp folder', () => {
  assert.deepEqual(readdirSync(TMP), []);
});
