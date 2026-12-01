// Skills Bench engine: the process code every adapter shares, moved here from claude.mjs. It checks a run's time
// limit and budget, makes a scratch folder for a version or login check, and starts one headless run with its
// timeout and abort kill. The adapters build the command and its environment; this module never reads env itself.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { lastLines } from '../../lib/run/common.mjs';

/** How long a run has, after SIGTERM at its timeout, before its process group gets SIGKILL. */
const KILL_GRACE_MS = 2000;
/** How long, after SIGKILL, a process that left the group may hold standard output before the run stops waiting. */
const LAST_WAIT_MS = 2000;
/** The longest timeoutMin a run may have, the task rule's maximum. */
const MAX_TIMEOUT_MIN = 120;
const STDERR_KEEP = 4000;

/** Throws, before anything starts, on a timeoutMin or a maxBudgetMicros a run may not have. */
export function refuseLimits({ timeoutMin, maxBudgetMicros }) {
  if (!(typeof timeoutMin === 'number' && timeoutMin > 0 && timeoutMin <= MAX_TIMEOUT_MIN)) {
    throw new Error(`refused: timeoutMin must be a number above 0 and at most ${MAX_TIMEOUT_MIN}`);
  }
  if (!Number.isSafeInteger(maxBudgetMicros) || maxBudgetMicros < 0) throw new Error('refused: maxBudgetMicros must be a whole number of micro-dollars, 0 or more');
}

/** fn(dir, home) in a new temp folder with an empty home folder in it, removed afterwards. */
export function inScratch(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'a-'));
  try {
    mkdirSync(join(dir, 'home'));
    return fn(dir, join(dir, 'home'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Starts `file` with `args` (an array, never a shell) in `cwd` with exactly `env`, standard input closed. Standard
 * output goes to transcriptFile as it arrives. At timeoutMin the process group gets SIGTERM, then SIGKILL, and
 * LAST_WAIT_MS after that the run resolves even if a process that left the group still holds standard output. When
 * `signal` (an AbortSignal) aborts, the group is killed the same way. Resolves { exit, signal, seconds, timedOut,
 * aborted, stderrTail }.
 */
export function runProcess({ file, args, cwd, env, transcriptFile, timeoutMin, signal = null }) {
  mkdirSync(dirname(transcriptFile), { recursive: true });
  const out = createWriteStream(transcriptFile);
  const started = Date.now();
  return new Promise((done) => {
    let stderr = '';
    let timedOut = false;
    let aborted = false;
    let stopping = false;
    let killer = null;
    let last = null;
    let exited = { code: null, signal: null };
    let settled = false;
    // Detached, so the run leads its own process group and a timeout reaches every process it started.
    const child = spawn(file, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const group = (sig) => { try { process.kill(-child.pid, sig); } catch { /* the group is gone */ } };
    const stop = () => {
      if (stopping || settled) return;
      stopping = true;
      group('SIGTERM');
      killer = setTimeout(() => {
        group('SIGKILL');
        // A process that left the group can still hold standard output open: stop waiting for it.
        last = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
          finish(exited.code, exited.signal);
        }, LAST_WAIT_MS);
      }, KILL_GRACE_MS);
    };
    const timer = setTimeout(() => { if (!stopping) timedOut = true; stop(); }, timeoutMin * 60_000);
    const onAbort = () => { if (!stopping && !settled) aborted = true; stop(); };
    const finish = (exit, sig, error = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killer);
      clearTimeout(last);
      signal?.removeEventListener('abort', onAbort);
      const seconds = Math.round((Date.now() - started) / 1000);
      out.end(() => done({ exit, signal: sig, seconds, timedOut, aborted, stderrTail: lastLines(`${stderr}\n${error}`, 5) }));
    };
    child.stdout.pipe(out, { end: false });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr = (stderr + d).slice(-STDERR_KEEP); });
    child.on('exit', (code, sig) => { exited = { code, signal: sig }; });
    child.on('error', (e) => finish(null, null, e.message));
    child.on('close', (code, sig) => finish(code, sig));
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
}
