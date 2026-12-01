// Skills Bench app: the JSON API, one handler per route. apps/skills-bench/app/API.md is the contract. Every value
// from a request is checked (security.mjs) before it is used; a handler returns { status, json } or { status, body,
// headers }, or answers itself (the event stream) and returns null.
import { mergePrices, hardStopOf, makePlan, selectTasks, usd, Refused } from '../../engine/plan.mjs';
import { summarizeExperiment } from '../../engine/summary.mjs';
import {
  HttpError, bad, checkName, checkArm, checkRunN, checkN, checkCap, checkAuth, checkModel, checkTasks, checkQuestion, checkApiKey,
  JOB_ID, N_MIN, N_MAX, QUESTION_MAX, REPORT_CSP,
} from './security.mjs';
import {
  registryOf, listSkills, taskDetail, listExperiments, experimentDetail, findExperiment, taskRuns, runDirOf, recordedModel, promptOf,
} from './data.mjs';
import { listFiles, readDiff, readRunFile } from './files.mjs';
import { CHAT_HARD_STOP_MICROS, CHAT_TIMEOUT_SEC, chatPrompt } from './chat.mjs';
import { renderReport, reportName } from './share.mjs';
import { pluginRoute } from './plugin-api.mjs';

const ok = (json, status = 200) => ({ status, json });
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** The skill and tasks of a plan or job, checked against the registry, with the engine's prices: the plan. */
function planOf(app, body) {
  if (!isObject(body)) throw bad('body', 'must be a JSON object');
  const skill = checkName('skill', body.skill);
  const tasks = checkTasks(body.tasks);
  const n = checkN(body.n);
  const capMicros = checkCap(body.capUsd);
  let settings;
  try { settings = registryOf(app.ctx.settings).settings; } catch (e) { throw new HttpError(500, `settings: ${e.message}`); }
  let picked;
  try {
    picked = selectTasks(settings, { skills: [skill], tasks });
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    throw bad(/--skill/.test(e.message) ? 'skill' : 'tasks', e.message);
  }
  const prices = mergePrices(settings.priceMicros, []);
  const p = makePlan(picked.tasks, { n, seed: 0, prices });
  return {
    skill, n, capMicros, taskIds: picked.tasks.map((t) => t.id),
    plan: {
      runs: p.runs, pairs: p.pairs.length, estimateMicros: p.estimate, capMicros,
      tasks: picked.tasks.map((t) => ({ id: t.id, difficulty: t.difficulty, priceMicros: prices[t.difficulty], hardStopMicros: hardStopOf(t.difficulty, prices, settings.hardStopFactor) })),
      refused: p.estimate > capMicros ? `the estimate ${usd(p.estimate)} passes the cap ${usd(capMicros)}` : null,
    },
  };
}

function session(app) {
  return ok({
    token: app.token, runsDir: app.ctx.runs, resultsDir: app.ctx.results, settingsFile: app.ctx.settings,
    registryFile: (() => { try { return registryOf(app.ctx.settings).settings.registry; } catch { return null; } })(),
    recordedModel: recordedModel(app.ctx), apiKeySet: !!app.heldKey,
    env: { apiKey: !!app.env.ANTHROPIC_API_KEY, oauthToken: !!app.env.CLAUDE_CODE_OAUTH_TOKEN },
    limits: { nMin: N_MIN, nMax: N_MAX, chatHardStopMicros: CHAT_HARD_STOP_MICROS, chatTimeoutSec: CHAT_TIMEOUT_SEC, questionMax: QUESTION_MAX },
  });
}

function startJob(app, body) {
  const { skill, n, capMicros, taskIds, plan } = planOf(app, body);
  const model = checkModel(body.model);
  const auth = checkAuth(body.auth);
  if (plan.refused) throw bad('capUsd', plan.refused);
  return ok({ id: app.jobs.start({ skill, tasks: taskIds, n, capMicros, model, auth }, app.heldKey) }, 201);
}

/** GET .../runs/<arm>/<n>/<what>[/<path>]: the diff, the files list, or one file. */
function runPart(app, [id, skill, task, arm, nText, what, ...path]) {
  const e = findExperiment(app.ctx, id);
  const dir = runDirOf(e, checkName('skill', skill), checkName('task', task), checkArm(arm), checkRunN(nText));
  if (what === 'diff' && !path.length) {
    const d = readDiff(dir);
    if (!d) throw new HttpError(404, 'diff: this run kept no changes.diff');
    return { status: 200, body: d.text, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...(d.truncated ? { 'X-Bench-Truncated': '1' } : {}) } };
  }
  if (what === 'files' && !path.length) return ok({ files: listFiles(dir) });
  if (what === 'files') {
    const f = readRunFile(dir, path);
    return { status: 200, body: f.text, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...(f.truncated ? { 'X-Bench-Truncated': '1' } : {}) } };
  }
  throw new HttpError(404, 'not found');
}

/** The scope of a report from its query: {} or { skill, task } or { skill, task, arm, n }. */
function scopeOf(q) {
  const has = (k) => q.has(k);
  if (!has('skill') && !has('task')) {
    if (has('arm') || has('n')) throw bad('arm', 'a run needs skill and task');
    return {};
  }
  const scope = { skill: checkName('skill', q.get('skill')), task: checkName('task', q.get('task')) };
  if (!has('arm') && !has('n')) return scope;
  return { ...scope, arm: checkArm(q.get('arm')), n: checkRunN(q.get('n')) };
}

function report(app, q) {
  const id = q.get('experiment');
  if (id === null) throw bad('experiment', 'is missing');
  const download = q.get('download');
  if (download !== null && download !== '1') throw bad('download', 'must be 1');
  const e = findExperiment(app.ctx, id);
  const scope = scopeOf(q);
  let runs = [];
  let diff = null;
  if (scope.task) {
    runs = taskRuns(e, scope.skill, scope.task);
    if (scope.arm) {
      runs = runs.filter((r) => r.arm === scope.arm && r.n === scope.n);
      if (!runs.length) throw new HttpError(404, 'run: not found');
      if (e.kind === 'engine') diff = readDiff(runDirOf(e, scope.skill, scope.task, scope.arm, scope.n));
    }
  }
  const html = renderReport({ id, kind: e.kind, summary: summarizeExperiment(e.read), notes: e.notes, scope, runs, diff });
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': REPORT_CSP };
  if (download === '1') headers['Content-Disposition'] = `attachment; filename="${reportName(id, scope)}"`;
  return { status: 200, body: html, headers };
}

async function chat(app, body) {
  if (!isObject(body)) throw bad('body', 'must be a JSON object');
  const question = checkQuestion(body.question);
  const model = checkModel(body.model);
  const auth = checkAuth(body.auth);
  if (typeof body.experiment !== 'string') throw bad('experiment', 'is missing');
  const e = findExperiment(app.ctx, body.experiment);
  const skill = checkName('skill', body.skill);
  const task = checkName('task', body.task);
  const runs = taskRuns(e, skill, task).map((r) => ({
    ...r, diff: r.hasDiff ? readDiff(runDirOf(e, skill, task, r.arm, r.n))?.text ?? null : null,
  }));
  const taskSummary = summarizeExperiment(e.read).skills[skill].tasks.find((t) => t.task === task) ?? null;
  const prompt = chatPrompt({ question, skill, task, prompt: promptOf(e, skill, task), taskSummary, runs });
  return ok(await app.chat.ask({ model, auth, prompt }, app.heldKey));
}

/**
 * The handler of one API request, or a 404/405. seg are the decoded path parts after "api"; q the query.
 * Methods: GET reads; POST and DELETE change state and arrive with a checked token and a parsed body.
 */
export async function api(app, method, seg, q, body, res) {
  const [a, b, c, d] = seg;
  const route = (m, fn) => {
    if (method !== m) throw new HttpError(405, `method: ${method} is not allowed here`);
    return fn();
  };
  const exp = (id) => experimentDetail(app.ctx, id);
  if (a === 'session' && seg.length === 1) return route('GET', () => session(app));
  if (a === 'skills' && seg.length === 1) return route('GET', () => ok(listSkills(app.ctx)));
  if (a === 'tasks' && seg.length === 3) return route('GET', () => ok(taskDetail(app.ctx, b, c)));
  if (a === 'plan' && seg.length === 1) return route('POST', () => ok(planOf(app, body).plan));
  if (a === 'jobs' && seg.length === 1) return method === 'POST' ? startJob(app, body) : route('GET', () => ok(app.jobs.list()));
  if (a === 'jobs' && seg.length === 3) {
    if (!JOB_ID.test(b)) throw bad('job', 'is not a job id');
    if (c === 'events') return route('GET', () => { app.jobs.events(b, res); return null; });
    if (c === 'stop') return route('POST', () => { app.jobs.stop(b); return ok({}, 202); });
  }
  if (a === 'experiments' && seg.length === 1) return route('GET', () => ok({ experiments: listExperiments(app.ctx) }));
  if (a === 'experiments' && seg.length === 2) return route('GET', () => ok(exp(b)));
  if (a === 'experiments' && c === 'tasks' && seg.length === 6 && seg[5] === 'runs') {
    return route('GET', () => ok({ runs: taskRuns(findExperiment(app.ctx, b), seg[3], seg[4]) }));
  }
  if (a === 'experiments' && c === 'tasks' && seg[5] === 'runs' && seg.length >= 9) {
    return route('GET', () => runPart(app, [b, d, seg[4], seg[6], seg[7], seg[8], ...seg.slice(9)]));
  }
  if (a === 'report' && seg.length === 1) return route('GET', () => report(app, q));
  if (a === 'key' && seg.length === 1) {
    if (method === 'DELETE') { app.heldKey = null; return { status: 204 }; }
    return route('POST', () => {
      if (!isObject(body)) throw bad('body', 'must be a JSON object');
      app.heldKey = checkApiKey(body.apiKey);
      return { status: 204 };
    });
  }
  if (a === 'chat' && seg.length === 1) return route('POST', () => chat(app, body));
  if (a === 'plugins') return pluginRoute(app, method, seg, body);
  throw new HttpError(404, 'not found');
}
