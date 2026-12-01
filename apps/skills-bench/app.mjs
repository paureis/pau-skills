#!/usr/bin/env node
/**
 * Skills Bench app: a localhost server for the Skills Bench engine. It serves the UI folder app/ui/ and a JSON API that
 * lists the registry's skills, plans, starts, streams and stops engine experiments, reads every experiment and pilot
 * round, serves each run's output, diff and files, answers a side-chat question through the local claude command and
 * returns the static share report. apps/skills-bench/app/API.md is the API. Plug-ins (app/PLUGINS.md) are found in
 * --plugins once, at start; each is off until turned on in Settings, and only one that is on is ever imported. Their
 * on/off state and settings live in --plugins-state, which must be outside the repository.
 *
 *   node apps/skills-bench/app.mjs [--port <n>] [--runs <dir>] [--settings <file>] [--results <dir>] [--plugins <dir>] [--plugins-state <file>] [--pass-env <NAME>...]
 *
 * It listens on 127.0.0.1 only, refuses a foreign Host or Origin, needs a per-start token on every request that
 * changes state, never runs a shell and never writes, logs or returns an API key. Background runs belong to the
 * server: closing the page does not stop them. SIGINT or SIGTERM stops every engine with SIGINT (so it records and
 * cleans up), waits for each, and exits 0. Exit codes: 0 done; 1 refused; 2 usage. Node 20+, standard library only.
 */
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REPO } from './lib/run/common.mjs';
import { outsideRepo } from './engine/experiment.mjs';
import { loadSettings } from './engine/args.mjs';
import { listen } from './app/server/http.mjs';
import { newToken } from './app/server/security.mjs';
import { Jobs } from './app/server/jobs.mjs';
import { Chat } from './app/server/chat.mjs';
import { checkStateFile, loadPlugins } from './app/server/plugins.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PORT = 4848;
export const USAGE = `usage: node apps/skills-bench/app.mjs [--port <n>] [--runs <dir>] [--settings <file>] [--results <dir>] [--plugins <dir>] [--plugins-state <file>] [--pass-env <NAME>...]
Exit codes: 0 done; 1 refused; 2 usage.`;

export class UsageError extends Error {}

/** The command line as options for startApp; throws a UsageError. */
export function parseArgs(argv) {
  const o = { passEnv: [] };
  const one = {
    '--port': 'port', '--runs': 'runs', '--settings': 'settings', '--results': 'results', '--plugins': 'plugins', '--plugins-state': 'pluginsState',
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--pass-env') {
      const start = i + 1;
      while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('-')) i++;
      if (i < start) throw new UsageError('--pass-env needs a variable name');
      o.passEnv.push(...argv.slice(start, i + 1));
      continue;
    }
    if (!Object.hasOwn(one, flag)) throw new UsageError(`unknown argument ${flag}`);
    const val = argv[++i];
    if (val === undefined || val.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    if (o[one[flag]] !== undefined) throw new UsageError(`${flag} is given twice`);
    o[one[flag]] = val;
  }
  if (o.port !== undefined) {
    if (!/^\d{1,5}$/.test(o.port) || Number(o.port) > 65535) throw new UsageError('--port takes a whole number from 0 to 65535');
    o.port = Number(o.port);
  }
  for (const n of o.passEnv) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) throw new UsageError(`--pass-env takes variable names: ${n}`);
    // The app passes the login itself; a passed HOME, ANTHROPIC_ or CLAUDE_ variable would change it.
    if (n === 'HOME' || /^(ANTHROPIC|CLAUDE)_/.test(n)) throw new UsageError(`--pass-env may not name ${n}: the app sets the login and HOME of every run`);
  }
  return o;
}

/**
 * Starts the server: resolves { url, port, token, close(), shutdown(graceMs) }. Rejects with the reason when the runs
 * folder or the plug-ins state file is inside the repository or the settings cannot be read. env is the environment
 * of every child. plugins is the plug-ins folder (default apps/skills-bench/plugins), pluginsState the state file
 * (default <runs>/.skills-bench-plugins.json); the plug-ins that are on in it are imported here, in name order.
 */
export async function startApp(options = {}) {
  const env = options.env ?? process.env;
  const runs = resolve(options.runs ?? join(env.HOME || homedir(), '.skills-bench', 'runs'));
  outsideRepo(runs);
  const settings = resolve(options.settings ?? join(REPO, 'apps', 'skills-bench', 'engine.json'));
  loadSettings(settings);
  const pluginsState = resolve(options.pluginsState ?? join(runs, '.skills-bench-plugins.json'));
  checkStateFile(pluginsState);
  mkdirSync(runs, { recursive: true });
  const passEnv = [...(options.passEnv ?? [])];
  const jobs = new Jobs({ settings, runs, passEnv, env });
  const app = {
    port: null, token: newToken(), heldKey: null, env, jobs, chat: new Chat({ env, passEnv }),
    uiDir: resolve(options.uiDir ?? join(HERE, 'app', 'ui')),
    ctx: { runs, results: resolve(options.results ?? join(HERE, 'results')), settings, running: (id) => jobs.isRunning(id) },
    log: options.log ?? ((s) => process.stderr.write(`${s}\n`)),
    plugins: await loadPlugins({ dir: resolve(options.plugins ?? join(HERE, 'plugins')), stateFile: pluginsState }),
  };
  const server = await listen(app, options.port ?? 0);
  app.port = server.address().port;
  const close = () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); });
  return {
    url: `http://127.0.0.1:${app.port}/`, port: app.port, runs, token: app.token, server, jobs,
    close,
    /**
     * Stops taking connections, kills a running chat's process group and removes its scratch folder, and stops every
     * engine with SIGINT, waiting for each (SIGTERM after graceMs).
     */
    async shutdown(graceMs) {
      const closed = close();
      await Promise.all([app.chat.stop(), jobs.stopAll(graceMs)]);
      await closed;
    },
  };
}

export async function main(argv, out = (s) => process.stdout.write(s), err = (s) => process.stderr.write(s)) {
  let o;
  try { o = parseArgs(argv); } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    err(`${e.message}\n${USAGE}\n`);
    return 2;
  }
  let app;
  try { app = await startApp({ ...o, port: o.port ?? DEFAULT_PORT }); } catch (e) {
    err(`refused: ${e.lines ? e.lines.join('\n') : e.message}\n`);
    return 1;
  }
  out(`Skills Bench on ${app.url}\nRuns folder: ${app.runs}\n`);
  return new Promise((done) => {
    let stopping = false;
    const stop = (sig) => {
      if (stopping) return;
      stopping = true;
      out(`${sig}: stopping every running experiment\n`);
      app.shutdown().then(() => done(0));
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
