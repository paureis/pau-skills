#!/usr/bin/env node
// A stand-in for the `claude` command in the side chat of the Skills Bench app (tests/skills-bench-app-chat.test.mjs),
// so no model is ever called. It reads all of standard input, then writes { kind: "chat", argv, cwd, names, home,
// stdin, grandchild, at } to a new file <pid>-chat.json in the folder FAKE_ENGINE_LOG names (names lists the variables
// that reached it, never their values), and prints stream-json lines: an init line, one assistant message and a result line whose
// result is "Fake reply." at a cost of $0.0123455.
//
// FAKE_ENGINE_MODE, which reaches it only through the app's --pass-env:
//   wait     before it answers, waits (up to 10 s) for a file named go in the log folder;
//   hold     as wait, and first starts a grandchild in the same process group that sleeps 10 s; grandchild in the
//            log is its pid, so a test can see that a kill of the whole group reached it;
//   noreply  prints the init line only and exits 1, with no result line;
//   early    exits 1 at once, before it reads standard input (the writer then gets EPIPE).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const env = process.env;
const log = env.FAKE_ENGINE_LOG;
const mode = env.FAKE_ENGINE_MODE || '';
const out = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);

if (mode === 'early') process.exit(1);

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { stdin += d; });
process.stdin.on('end', () => {
  const grandchild = mode === 'hold' ? spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000);'], { stdio: 'ignore' }).pid : null;
  if (log) {
    mkdirSync(log, { recursive: true });
    const rec = { kind: 'chat', argv: process.argv.slice(2), cwd: process.cwd(), names: Object.keys(env).sort(), home: env.HOME, stdin, grandchild, at: Date.now() };
    writeFileSync(join(log, `${process.pid}-chat.json`), JSON.stringify(rec));
  }
  out({ type: 'system', subtype: 'init', cwd: process.cwd(), model: 'fake-chat-model-1', skills: [] });
  if (mode === 'noreply') process.exit(1);
  const until = Date.now() + 10_000;
  const answer = () => {
    out({ type: 'assistant', message: { role: 'assistant', model: 'fake-chat-model-1', content: [{ type: 'text', text: 'Fake reply.' }] } });
    out({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 10, result: 'Fake reply.', total_cost_usd: 0.0123455 });
  };
  const poll = () => (!['wait', 'hold'].includes(mode) || (log && existsSync(join(log, 'go'))) || Date.now() > until ? answer() : setTimeout(poll, 50));
  poll();
});
