// Skills Bench app: the share report, ported from apps/skills-bench/design/shared/report.js to render from the engine
// summary and the run records. One <!doctype html> document with one inline <style> that loads nothing: no script,
// link, image, frame, src, href, url( or @import, and every value escaped. It covers the experiment (one section per
// skill, in name order by code unit), one task of one skill, or one run. Each figure is on its own skill's axis, and
// no table row holds two skills (decision 39).
import { axisFor, bar, dollars, esc as e, intervalText, num, signed } from './format.mjs';

const ARMS = ['with', 'without'];
const DIFFICULTIES = ['simple', 'medium', 'complex'];
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const DIFF_MAX = 200_000;

const CSS = [
  ':root{color-scheme:light dark;--ink:#1d1d1b;--soft:#55524c;--line:#d8d4cc;--paper:#fbfaf7;--with:#1f5f8b;--without:#8a5a14}',
  '@media (prefers-color-scheme:dark){:root{--ink:#ecebe7;--soft:#b5b1a8;--line:#45423d;--paper:#1b1a18;--with:#8cc3ea;--without:#e2b56c}}',
  'body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.5 ui-serif,Georgia,serif}',
  'main{max-width:860px;margin:0 auto;padding:32px 24px 48px}',
  'h1{font-size:26px;margin:0 0 8px}h2{font-size:20px;margin:32px 0 8px;border-top:1px solid var(--line);padding-top:16px}',
  'p{margin:6px 0}.soft{color:var(--soft)}code,pre{font:13px ui-monospace,Menlo,Consolas,monospace}',
  'pre{white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid var(--line);padding:8px;max-height:none}',
  'table{border-collapse:collapse;width:100%;margin:12px 0;font-variant-numeric:tabular-nums;font-size:13px}',
  'th,td{text-align:left;padding:4px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{font-weight:600}',
  'figure{margin:12px 0}figcaption{font-size:13px;color:var(--soft)}svg{display:block;width:100%;height:auto}',
  '.flag{font-style:italic}.with{color:var(--with)}.without{color:var(--without)}',
].join('\n');

/** One skill's error bars on that skill's own axis: a row per entry { label, w }. */
function figure(rows) {
  const axis = axisFor(rows.map((r) => r.w));
  const W = 520;
  const left = 170;
  const rowH = 26;
  const top = 18;
  const H = top + rows.length * rowH + 24;
  const out = [`<svg viewBox="0 0 ${left + W + 20} ${H}" role="img" aria-label="With minus without, score, with 95% intervals">`];
  for (const t of axis.ticks) {
    const x = left + bar({ diff: t, lo: null, hi: null }, axis, W).xp;
    out.push(`<line x1="${x}" x2="${x}" y1="${top - 6}" y2="${H - 20}" stroke="currentColor" stroke-opacity="${t === 0 ? 0.6 : 0.15}"/>`);
    out.push(`<text x="${x}" y="${H - 6}" font-size="11" text-anchor="middle" fill="currentColor">${e(signed(t).replace(/^\+/, ''))}</text>`);
  }
  rows.forEach((r, i) => {
    const y = top + i * rowH + rowH / 2;
    const b = bar(r.w, axis, W);
    out.push(`<text x="0" y="${y + 4}" font-size="12" fill="currentColor">${e(r.label)}</text>`);
    if (b.hasInterval) out.push(`<line x1="${left + b.xlo}" x2="${left + b.xhi}" y1="${y}" y2="${y}" stroke="currentColor" stroke-width="2"/>`);
    if (b.xp !== null) out.push(`<rect x="${left + b.xp - 4}" y="${y - 4}" width="8" height="8" fill="currentColor"/>`);
  });
  out.push('</svg>');
  return { svg: out.join(''), axis };
}

const armCells = (a) => `<td>${a.graded} of ${a.runs}</td><td>${e(num(a.passRate))}</td><td>${e(num(a.meanScore))}</td>`;
const checksOf = (run) => (run.grade
  ? run.grade.checks.map((c) => `${c.pass ? 'pass' : 'fail'} ${e(c.name)}${c.detail ? `${e(': ')}${e(c.detail)}` : ''}`).join('<br>')
  : e(run.gradeError));

function runRows(runs) {
  const h = ['<table><thead><tr><th>Arm</th><th>n</th><th>Pass</th><th>Score</th><th>Charged</th><th>Seconds</th><th>Checks</th></tr></thead><tbody>'];
  for (const arm of ARMS) {
    for (const run of runs.filter((r) => r.arm === arm).sort((a, b) => a.n - b.n)) {
      h.push(`<tr><td class="${arm}">${arm}</td><td>${e(run.n)}</td><td>${run.grade ? (run.grade.pass ? 'pass' : 'fail') : 'no grade'}</td>`
        + `<td>${run.grade ? e(num(run.grade.score)) : 'n/a'}</td><td>${e(dollars(run.chargedMicros))}</td><td>${e(run.seconds ?? 'n/a')}</td><td>${checksOf(run)}</td></tr>`);
    }
  }
  h.push('</tbody></table>');
  return h.join('\n');
}

function skillSection(name, k, scope, runs, diff) {
  const tasks = k.tasks.filter((t) => !scope.task || t.task === scope.task);
  const r = k.startRate;
  const h = [`<section><h2>Skill <code>${e(name)}</code></h2>`];
  h.push(`<p class="soft">Source <code>${e(k.source ?? 'not recorded')}</code>, tasks <code>${e(k.tasksDir ?? 'not recorded')}</code>.</p>`);
  h.push(`<p>Start rate${e(':')} ${r.rate === null ? e(r.flag) : `${r.started} of the ${r.runs} with runs that say started the skill ${e(`(${num(r.rate)})`)}.`}`
    + `${r.flag && r.rate !== null ? ` <span class="flag">Flag${e(':')} ${e(r.flag)}.</span>` : ''}</p>`);
  const rows = tasks.map((t) => ({ label: t.task, w: t.score }));
  if (!scope.task) rows.push({ label: `all ${k.paired.score.k} tasks (paired)`, w: k.paired.score });
  const fig = figure(rows);
  h.push(`<figure>${fig.svg}<figcaption>${e(`Score, with minus without, ${name} only: per task the Welch interval${scope.task ? '' : ', and over its tasks the paired t interval'}, 95%. Axis ${num(fig.axis.min, 2)} to ${num(fig.axis.max, 2)}, for this skill alone.`)}</figcaption></figure>`);
  h.push('<table><thead><tr><th>Task</th><th>Difficulty</th><th class="with">With: graded</th><th class="with">pass rate</th><th class="with">mean score</th>'
    + '<th class="without">Without: graded</th><th class="without">pass rate</th><th class="without">mean score</th><th>Score (Welch)</th><th>Pass rate (Newcombe)</th></tr></thead><tbody>');
  for (const t of tasks) {
    h.push(`<tr><td><code>${e(t.task)}</code></td><td>${e(t.difficulty)}</td>${armCells(t.arms.with)}${armCells(t.arms.without)}`
      + `<td>${e(intervalText(t.score.diff, t.score))}</td><td>${e(intervalText(t.pass.diff, t.pass))}</td></tr>`);
  }
  h.push('</tbody></table>');
  if (!scope.task) {
    h.push('<table><thead><tr><th>Over</th><th>Tasks (k)</th><th>Score, mean difference</th><th>df</th></tr></thead><tbody>');
    for (const [label, p] of [['all tasks', k.paired.score], ...DIFFICULTIES.map((d) => [d, k.byDifficulty[d].score])]) {
      const text = p.welch ? `${intervalText(p.welch.diff, p.welch)} (${p.flag})` : intervalText(p.mean, p);
      h.push(`<tr><td>${e(label)}</td><td>${e(p.k)}</td><td>${e(text)}</td><td>${p.df === null || p.df === undefined ? 'n/a' : e(num(p.df, 2))}</td></tr>`);
    }
    h.push('</tbody></table>');
  } else {
    h.push(runRows(runs));
    if (scope.arm) {
      const run = runs[0];
      h.push(`<h3>Final text</h3><pre>${run?.finalText === null || run?.finalText === undefined ? 'none kept' : e(run.finalText)}</pre>`);
      if (run?.truncated) h.push('<p class="soft">The final text is cut at 20,000 characters.</p>');
      h.push(`<h3>Changes</h3><pre>${diff ? e(diff.text.slice(0, DIFF_MAX)) : 'none kept'}</pre>`);
      if (diff && (diff.truncated || diff.text.length > DIFF_MAX)) h.push('<p class="soft">The diff is cut.</p>');
    }
  }
  h.push('</section>');
  return h.join('\n');
}

/** The scope's words in a title and a file name. */
const scopeText = (scope) => (scope.task ? `${scope.skill} on ${scope.task}${scope.arm ? `, ${scope.arm} run ${scope.n}` : ''}` : '');

/**
 * The report as one HTML document. scope: {} (the experiment), { skill, task } or { skill, task, arm, n }. runs are the
 * run records of that task (one run for a run scope), diff that run's { text, truncated } or null, notes the
 * pilot's notes.
 */
export function renderReport({ id, kind, summary, notes = [], scope = {}, runs = [], diff = null }) {
  const x = summary.experiment;
  const what = kind === 'pilot' ? 'Pilot round' : 'Experiment';
  const title = `Skills Bench${e(':')} ${e(scopeText(scope) ? `${scopeText(scope)}, ` : '')}${e(what.toLowerCase())} ${e(id)}`;
  const names = (scope.skill ? [scope.skill] : Object.keys(summary.skills)).sort(byCodeUnit);
  const models = (x.modelsReported ?? []).map((s) => `<code>${e(s)}</code>`).join(', ') || 'none';
  const notRecorded = (v) => (v === null || v === undefined ? 'not recorded' : `<code>${e(v)}</code>`);
  return ['<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width&#61;device-width, initial-scale&#61;1">',
    `<title>${title}</title><style>${CSS}</style></head><body><main>`,
    `<p class="soft">Skills Bench report</p><h1>${title}</h1>`,
    `<p>${what} <code>${e(id)}</code>. Model requested ${notRecorded(x.model)}; models reported ${models}.</p>`,
    `<p>Adapter ${notRecorded(x.adapter)} (${notRecorded(x.adapterVersion)}), auth ${notRecorded(x.auth)}, isolation ${notRecorded(x.isolation)}, seed ${notRecorded(x.seed)}.</p>`,
    `<p>Started ${notRecorded(x.startedAt)}, ended ${notRecorded(x.endedAt)}. Spent ${e(dollars(x.spentMicros))} of a ${e(dollars(x.capMicros))} cap; the estimate was ${e(dollars(x.estimateMicros))}.</p>`,
    ...(notes.length ? [`<ul>${notes.map((n) => `<li>${e(n)}</li>`).join('')}</ul>`] : []),
    `<p class="soft">${e('Intervals are 95%, written as the point and then [low, high]. Above 0 means the runs with the skill scored higher. Each skill has its own section and is measured only against its own runs without it: nothing here compares one skill with another.')}</p>`,
    names.map((n) => skillSection(n, summary.skills[n], scope, runs, diff)).join('\n'),
    '<p class="soft">Made by the Skills Bench app. This file loads nothing.</p>',
    '</main></body></html>'].join('\n');
}

/** skills-bench-<id>[-<skill>-<task>[-<arm>-<n>]].html; every part is a checked name. */
export const reportName = (id, scope = {}) => `skills-bench-${id}${scope.task ? `-${scope.skill}-${scope.task}` : ''}${scope.arm ? `-${scope.arm}-${scope.n}` : ''}.html`;
