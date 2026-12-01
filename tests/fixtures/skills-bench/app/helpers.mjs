// Shared setup for the Skills Bench app tests (tests/skills-bench-app-*.test.mjs): a sandbox per test, the app started
// in this process on port 0 or as a command, raw HTTP requests through node:http (fetch would normalize .. and drop a
// custom Host), and experiments copied or written into the sandbox runs folder. Nothing here can start the real claude:
// on import, this process's own SKILL_EVAL_CLAUDE is the chat fake and its TMPDIR a temp folder of its own, and every
// app gets an env with a fake and the sandbox HOME and TMPDIR.
import { after } from 'node:test';
import { request as httpRequest } from 'node:http';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from '../../../helpers.mjs';
import { sandbox, envOf, FAKE, SETTINGS } from '../engine/experiment/helpers.mjs';

export const APPFIX = repo('tests', 'fixtures', 'skills-bench', 'app');
export const CHAT_FAKE = join(APPFIX, 'chat-fake.mjs');
export const APP = repo('apps', 'skills-bench', 'app.mjs');
export const RUNS_FIXTURE = repo('tests', 'fixtures', 'skills-bench', 'engine', 'runs', '2026-11-29');
export const PASS = ['FAKE_ENGINE_LOG', 'FAKE_ENGINE_MODE'];
export { FAKE, SETTINGS };

process.env.SKILL_EVAL_CLAUDE = CHAT_FAKE;
process.env.TMPDIR = tempDir('bench-app-');

const { startApp } = await import('../../../../apps/skills-bench/app.mjs');

// Every app a test starts is stopped when the file's tests end, passed or failed, so a failure never leaves a server,
// an engine or an app command running and the test process waiting for it.
const apps = new Set();
const commands = new Set();
after(async () => {
  for (const c of commands) c.kill('SIGKILL');
  for (const app of apps) {
    for (const j of app.jobs.running()) j.child.kill('SIGKILL');
    await app.close();
  }
});

/** A sandbox (engine helpers) with an empty results folder and the app's env: { ...s, results, env }. */
export function appSandbox(extraEnv = {}) {
  const s = sandbox();
  s.results = join(s.dir, 'results');
  mkdirSync(s.results);
  s.env = envOf(s, extraEnv);
  return s;
}

/** The app of a sandbox, in this process, on port 0: startApp's result plus the lines it logged. */
export async function start(s, options = {}) {
  const logged = [];
  const app = await startApp({
    port: 0, runs: s.runs, results: s.results, settings: SETTINGS, passEnv: PASS, env: s.env, log: (l) => logged.push(l), ...options,
  });
  app.logged = logged;
  apps.add(app);
  return app;
}

/**
 * One raw HTTP request: { status, headers, raw (rawHeaders), body }. path is sent as it is. The Host header is
 * 127.0.0.1:<port> unless headers.host says otherwise (null leaves it out).
 */
export function request(port, { method = 'GET', path = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const h = { host: `127.0.0.1:${port}`, ...headers };
    if (h.host === null) delete h.host;
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers: h, setHost: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw: res.rawHeaders, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}
export const json = (r) => JSON.parse(r.body);
export const get = (app, path, headers) => request(app.port, { path, headers });

/** A POST (or other method) with the token and a JSON body. */
export function send(app, path, data, { method = 'POST', headers = {} } = {}) {
  return request(app.port, {
    method, path, body: data === undefined ? '' : JSON.stringify(data),
    headers: { 'content-type': 'application/json', 'x-bench-token': app.token, ...headers },
  });
}

/**
 * Reads a job's event stream until `stop(events)` is true or the stream ends: resolves { events, close() }. Each event
 * is { event, data }. close() destroys the connection.
 */
export function events(app, id, stop = () => false) {
  return new Promise((resolve, reject) => {
    const got = [];
    let buf = '';
    const req = httpRequest({ host: '127.0.0.1', port: app.port, path: `/api/jobs/${id}/events`, headers: { host: `127.0.0.1:${app.port}` } }, (res) => {
      const done = () => resolve({ events: got, status: res.statusCode, headers: res.headers, close: () => req.destroy() });
      res.setEncoding('utf8');
      res.on('data', (d) => {
        buf += d;
        const blocks = buf.split('\n\n');
        buf = blocks.pop();
        for (const b of blocks) {
          const event = /^event: (.*)$/m.exec(b)?.[1];
          const data = /^data: (.*)$/m.exec(b)?.[1];
          if (event) got.push({ event, data: JSON.parse(data) });
        }
        if (stop(got)) done();
      });
      res.on('end', done);
    });
    req.on('error', (e) => (e.code === 'ECONNRESET' ? null : reject(e)));
    req.end();
  });
}
/** The text of every line event. */
export const lineTexts = (evs) => evs.filter((e) => e.event === 'line').map((e) => e.data.text);

/** A copy of an experiment folder into the runs folder as `id`, its id rewritten in experiment.json and every result. */
export function copyExperiment(s, id, { from = RUNS_FIXTURE, patch = (x) => x } = {}) {
  mkdirSync(s.runs, { recursive: true });
  const dir = join(s.runs, id);
  cpSync(from, dir, { recursive: true });
  const xFile = join(dir, 'experiment.json');
  writeFileSync(xFile, JSON.stringify(patch({ ...JSON.parse(readFileSync(xFile, 'utf8')), id }), null, 2));
  const walk = (d) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name);
      if (n.isDirectory()) walk(p);
      else if (n.name === 'result.json') writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')), experiment: id }, null, 2));
    }
  };
  walk(dir);
  return dir;
}

/** A registry of the app fixture tasks written in the sandbox, skills in `order`, with settings that use it. */
export function fixtureRegistry(s, order = ['tdd', 'alpha-notes', 'bug-fix'], from = {}) {
  const registry = join(s.dir, 'app-registry.json');
  const skills = order.map((name) => ({ name, from: from[name] ?? { folder: join(APPFIX, 'skills', name) }, tasks: join(APPFIX, 'tasks', name) }));
  writeFileSync(registry, JSON.stringify({ format: 'skills-bench-registry/1', skills }, null, 2));
  const settings = join(s.dir, 'app-engine.json');
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(SETTINGS, 'utf8')), registry }, null, 2));
  return settings;
}

/** Starts app.mjs as a command with the sandbox env: { child, done, buf }; buf holds its output so far. */
export function startCommand(s, args, extraEnv = {}) {
  const child = spawn(process.execPath, [APP, ...args], { cwd: s.dir, env: { ...s.env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  const buf = { stdout: '', stderr: '' };
  child.stdout.setEncoding('utf8').on('data', (d) => { buf.stdout += d; });
  child.stderr.setEncoding('utf8').on('data', (d) => { buf.stderr += d; });
  commands.add(child);
  const done = new Promise((r) => child.on('close', (code, signal) => { commands.delete(child); r({ code, signal, ...buf }); }));
  return { child, done, buf };
}

/** The end of an app command that should exit by itself; after ms it is killed, so a test that waits never hangs. */
export async function exited(cmd, ms = 15000) {
  const timer = setTimeout(() => cmd.child.kill('SIGKILL'), ms);
  const end = await cmd.done;
  clearTimeout(timer);
  return end;
}
