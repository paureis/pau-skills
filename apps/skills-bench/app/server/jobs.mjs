// Skills Bench app: engine runs started from the page. Each job is `node engine.mjs run ...` spawned with an argument
// array (never a shell), its output kept line by line (at most MAX_LINES) and streamed to any number of clients. A
// closed client never stops a job: jobs belong to the server. Stop sends SIGINT, so the engine records and cleans up.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { REPO, microsArg } from '../../lib/run/common.mjs';
import { ENGINE_ID, HttpError, bad } from './security.mjs';

export const ENGINE = join(REPO, 'apps', 'skills-bench', 'engine.mjs');
export const MAX_JOBS = 4;
export const MAX_LINES = 5000;
const KEY = 'ANTHROPIC_API_KEY';
const EXPERIMENT_LINE = /^Experiment (\S+) in .*:/;

/**
 * The engine's environment: the app's, without ANTHROPIC_API_KEY in login mode. In api-key mode the key held in
 * memory, or else the app's own; with no key anywhere the job is refused.
 */
export function engineEnv(env, auth, heldKey = null) {
  const out = { ...env };
  delete out[KEY];
  if (auth === 'login') return out;
  const key = heldKey || env[KEY];
  if (!key) throw bad('auth', 'api-key needs a key: set one on the settings screen or start the app with ANTHROPIC_API_KEY set');
  out[KEY] = key;
  return out;
}

/** The engine's arguments, --pass-env last. The app's jobs run claude, whatever adapter the settings name. */
export function engineArgs({ engine = ENGINE, settings, model, runs, capMicros, auth, skill, tasks, n, passEnv = [] }) {
  return [engine, 'run', '--settings', settings, '--model', model, '--runs', runs, '--max-usd', microsArg(capMicros), '--auth', auth, '--adapter', 'claude',
    '--skill', skill, ...tasks.flatMap((t) => ['--task', t]), '--n', String(n), ...(passEnv.length ? ['--pass-env', ...passEnv] : [])];
}

const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

/** The jobs of one app. */
export class Jobs {
  /** engine is the script to run, engine.mjs; a test may name a stand-in. */
  constructor({ settings, runs, passEnv, env, engine = ENGINE }) {
    Object.assign(this, { settings, runs, passEnv, env, engine });
    this.jobs = new Map();
  }

  running() { return [...this.jobs.values()].filter((j) => j.status === 'running'); }

  /** Starts a job from a checked spec; returns its id. */
  start(spec, heldKey) {
    if (this.running().length >= MAX_JOBS) throw new HttpError(409, `jobs: ${MAX_JOBS} are running; wait for one to end or stop one`);
    const env = engineEnv(this.env, spec.auth, heldKey);
    const args = engineArgs({ ...spec, engine: this.engine, settings: this.settings, runs: this.runs, passEnv: this.passEnv });
    const id = randomBytes(8).toString('hex');
    const child = spawn(process.execPath, args, { cwd: this.runs, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const job = {
      id, skill: spec.skill, tasks: [...spec.tasks], n: spec.n, capMicros: spec.capMicros, auth: spec.auth, model: spec.model,
      status: 'running', exit: null, experimentId: null, startedAt: new Date().toISOString(), lines: [], dropped: 0,
      child, stopping: false, clients: new Set(), closed: null,
    };
    job.closed = new Promise((resolve) => {
      const partial = { out: '', err: '' };
      const add = (stream, text) => {
        const m = stream === 'out' && !job.experimentId ? EXPERIMENT_LINE.exec(text) : null;
        if (m && ENGINE_ID.test(m[1])) job.experimentId = m[1];
        job.lines.push({ stream, text });
        if (job.lines.length > MAX_LINES) { job.lines.shift(); job.dropped += 1; }
        for (const res of job.clients) sse(res, 'line', { stream, text });
      };
      const feed = (stream) => (d) => {
        const parts = (partial[stream] + d).split(/\r?\n/);
        partial[stream] = parts.pop();
        for (const l of parts) add(stream, l);
      };
      child.stdout.setEncoding('utf8').on('data', feed('out'));
      child.stderr.setEncoding('utf8').on('data', feed('err'));
      const end = (code) => {
        if (job.status !== 'running') return;
        for (const s of ['out', 'err']) if (partial[s]) add(s, partial[s]);
        job.exit = code;
        job.status = job.stopping ? 'stopped' : code === 0 ? 'done' : 'failed';
        for (const res of job.clients) { sse(res, 'end', this.endOf(job)); res.end(); }
        job.clients.clear();
        resolve();
      };
      child.on('error', (e) => { add('err', `the engine could not start: ${e.message}`); end(null); });
      child.on('close', (code) => end(code));
    });
    this.jobs.set(id, job);
    return id;
  }

  endOf(job) { return { exit: job.exit, status: job.status, experimentId: job.experimentId }; }

  /** GET /api/jobs: each job, oldest first; lines is the number of lines kept. */
  list() {
    return [...this.jobs.values()].map((j) => ({
      id: j.id, skill: j.skill, tasks: j.tasks, n: j.n, capMicros: j.capMicros, auth: j.auth, model: j.model, status: j.status,
      exit: j.exit, experimentId: j.experimentId, startedAt: j.startedAt, lines: j.lines.length,
    }));
  }

  get(id) {
    const job = this.jobs.get(id);
    if (!job) throw new HttpError(404, 'job: not found');
    return job;
  }

  /** True when a running job of this app writes the experiment. */
  isRunning(experimentId) { return this.running().some((j) => j.experimentId === experimentId); }

  /** text/event-stream: the kept lines, then new ones, then end. A closed client only stops its own stream. */
  events(id, res) {
    const job = this.get(id);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', Connection: 'keep-alive' });
    for (const l of job.lines) sse(res, 'line', l);
    if (job.status !== 'running') { sse(res, 'end', this.endOf(job)); res.end(); return; }
    job.clients.add(res);
    res.on('close', () => job.clients.delete(res));
  }

  /** SIGINT to the engine of a running job. */
  stop(id) {
    const job = this.get(id);
    if (job.status !== 'running') throw new HttpError(409, `job: it is ${job.status}, not running`);
    job.stopping = true;
    job.child.kill('SIGINT');
  }

  /** SIGINT to every running engine; waits for each to exit, SIGTERM after graceMs. */
  async stopAll(graceMs = 60_000) {
    const live = this.running();
    for (const j of live) { j.stopping = true; j.child.kill('SIGINT'); }
    await Promise.all(live.map(async (j) => {
      let timer;
      const late = new Promise((r) => { timer = setTimeout(r, graceMs, 'late'); });
      if (await Promise.race([j.closed, late]) === 'late') {
        j.child.kill('SIGTERM');
        await Promise.race([j.closed, new Promise((r) => { timer = setTimeout(r, 10_000); })]);
      }
      clearTimeout(timer);
    }));
  }
}
