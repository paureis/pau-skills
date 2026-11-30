// Skills Bench design prototypes: the share report, one static HTML document with its CSS inline that loads nothing.
// Share downloads it and the Preview tab shows it in an iframe srcdoc. It covers the experiment (every skill, each in
// its own section, in name order) or one task of one skill. No table row or figure holds two skills (decision 39).
(function (U) {
  'use strict';
  var e = function (s) { return U.esc(s); };

  var CSS = [
    ':root{color-scheme:light dark;--ink:#1d1d1b;--soft:#55524c;--line:#d8d4cc;--paper:#fbfaf7;--with:#1f5f8b;--without:#8a5a14}',
    '@media (prefers-color-scheme:dark){:root{--ink:#ecebe7;--soft:#b5b1a8;--line:#45423d;--paper:#1b1a18;--with:#8cc3ea;--without:#e2b56c}}',
    'body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.5 ui-serif,Georgia,serif}',
    'main{max-width:860px;margin:0 auto;padding:32px 24px 48px}',
    'h1{font-size:26px;margin:0 0 8px}h2{font-size:20px;margin:32px 0 8px;border-top:1px solid var(--line);padding-top:16px}',
    'p{margin:6px 0}.soft{color:var(--soft)}code{font:13px ui-monospace,Menlo,Consolas,monospace}',
    'table{border-collapse:collapse;width:100%;margin:12px 0;font-variant-numeric:tabular-nums;font-size:13px}',
    'th,td{text-align:left;padding:4px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{font-weight:600}',
    'figure{margin:12px 0}figcaption{font-size:13px;color:var(--soft)}svg{display:block;width:100%;height:auto}',
    '.flag{font-style:italic}.with{color:var(--with)}.without{color:var(--without)}',
  ].join('\n');

  /** One skill's error bars on that skill's own axis: a row per entry { label, w }. */
  U.reportFigure = function (rows) {
    var axis = U.axisFor(rows.map(function (r) { return r.w; }));
    var W = 520, left = 170, rowH = 26, top = 18;
    var H = top + rows.length * rowH + 24;
    var out = ['<svg viewBox="0 0 ' + (left + W + 20) + ' ' + H + '" role="img" aria-label="With minus without, score, with 95% intervals">'];
    axis.ticks.forEach(function (t) {
      var b = U.bar({ diff: t, lo: null, hi: null }, axis, W);
      out.push('<line x1="' + (left + b.xp) + '" x2="' + (left + b.xp) + '" y1="' + (top - 6) + '" y2="' + (H - 20) + '" stroke="currentColor" stroke-opacity="' + (t === 0 ? 0.6 : 0.15) + '"/>');
      out.push('<text x="' + (left + b.xp) + '" y="' + (H - 6) + '" font-size="11" text-anchor="middle" fill="currentColor">' + U.signed(t).replace(/^\+/, '') + '</text>');
    });
    rows.forEach(function (r, i) {
      var y = top + i * rowH + rowH / 2;
      var b = U.bar(r.w, axis, W);
      out.push('<text x="0" y="' + (y + 4) + '" font-size="12" fill="currentColor">' + e(r.label) + '</text>');
      if (b.hasInterval) out.push('<line x1="' + (left + b.xlo) + '" x2="' + (left + b.xhi) + '" y1="' + y + '" y2="' + y + '" stroke="currentColor" stroke-width="2"/>');
      if (b.xp !== null) out.push('<rect x="' + (left + b.xp - 4) + '" y="' + (y - 4) + '" width="8" height="8" fill="currentColor"/>');
    });
    out.push('</svg>');
    return { svg: out.join(''), axis: axis };
  };

  var armCells = function (a) { return '<td>' + a.graded + ' of ' + a.runs + '</td><td>' + U.num(a.passRate) + '</td><td>' + U.num(a.meanScore) + '</td>'; };

  function skillSection(name, onlyTask) {
    var k = U.skill(name);
    var tasks = k.tasks.filter(function (t) { return !onlyTask || t.task === onlyTask; });
    var r = k.startRate;
    var h = ['<section><h2>Skill <code>' + e(name) + '</code></h2>'];
    h.push('<p class="soft">Source <code>' + e(k.source) + '</code>, tasks <code>' + e(k.tasksDir) + '</code>.</p>');
    h.push('<p>Start rate: ' + (r.rate === null ? e(r.flag) : r.started + ' of the ' + r.runs + ' with runs that say started the skill (' + U.num(r.rate) + ').') +
      (r.flag && r.rate !== null ? ' <span class="flag">Flag: ' + e(r.flag) + '.</span>' : '') + '</p>');
    var rows = tasks.map(function (t) { return { label: t.task, w: t.score }; });
    if (!onlyTask) rows.push({ label: 'all ' + k.paired.score.k + ' tasks (paired)', w: k.paired.score });
    var fig = U.reportFigure(rows);
    h.push('<figure>' + fig.svg + '<figcaption>Score, with minus without, ' + e(name) + ' only: per task the Welch interval' +
      (onlyTask ? '' : ', and over its tasks the paired t interval') + ', 95%. Axis ' + U.num(fig.axis.min, 2) + ' to ' + U.num(fig.axis.max, 2) + ', for this skill alone.</figcaption></figure>');
    h.push('<table><thead><tr><th>Task</th><th>Difficulty</th><th class="with">With: graded</th><th class="with">pass rate</th><th class="with">mean score</th>' +
      '<th class="without">Without: graded</th><th class="without">pass rate</th><th class="without">mean score</th><th>Score (Welch)</th><th>Pass rate (Newcombe)</th></tr></thead><tbody>');
    tasks.forEach(function (t) {
      h.push('<tr><td><code>' + e(t.task) + '</code></td><td>' + e(t.difficulty) + '</td>' + armCells(t.arms['with']) + armCells(t.arms.without) +
        '<td>' + e(U.intervalText(t.score.diff, t.score)) + '</td><td>' + e(U.intervalText(t.pass.diff, t.pass)) + '</td></tr>');
    });
    h.push('</tbody></table>');
    if (!onlyTask) {
      h.push('<table><thead><tr><th>Over</th><th>Tasks (k)</th><th>Score, mean difference</th><th>df</th></tr></thead><tbody>');
      var over = [['all tasks', k.paired.score]].concat(U.DIFFICULTIES.map(function (d) { return [d, k.byDifficulty[d].score]; }));
      over.forEach(function (o) {
        var p = o[1];
        var text = p.welch ? U.intervalText(p.welch.diff, p.welch) + ' (' + p.flag + ')' : U.intervalText(p.mean, p);
        h.push('<tr><td>' + e(o[0]) + '</td><td>' + p.k + '</td><td>' + e(text) + '</td><td>' + (p.df === null ? 'n/a' : p.df) + '</td></tr>');
      });
      h.push('</tbody></table>');
    } else {
      h.push('<table><thead><tr><th>Arm</th><th>n</th><th>Pass</th><th>Score</th><th>Charged</th><th>Seconds</th><th>Checks</th></tr></thead><tbody>');
      U.ARMS.forEach(function (arm) {
        U.runsOf(name, onlyTask, arm).forEach(function (run) {
          var checks = run.grade ? run.grade.checks.map(function (c) { return (c.pass ? 'pass ' : 'fail ') + e(c.name) + ': ' + e(c.detail); }).join('<br>') : e(run.gradeError);
          h.push('<tr><td class="' + (arm === 'with' ? 'with' : 'without') + '">' + arm + '</td><td>' + run.n + '</td><td>' + (run.grade ? (run.grade.pass ? 'pass' : 'fail') : 'no grade') +
            '</td><td>' + (run.grade ? U.num(run.grade.score) : 'n/a') + '</td><td>' + U.dollars(run.chargedMicros) + '</td><td>' + run.seconds + '</td><td>' + checks + '</td></tr>');
        });
      });
      h.push('</tbody></table>');
    }
    h.push('</section>');
    return h.join('\n');
  }

  /** The report as one HTML document. scope: { skill, task } for one task, or {} for the whole experiment. */
  U.buildReport = function (scope) {
    scope = scope || {};
    var x = U.experiment();
    var m = U.meta();
    var title = scope.task ? 'Skills Bench: ' + scope.skill + ' on ' + scope.task + ', round ' + x.id : 'Skills Bench: round ' + x.id;
    var names = scope.skill ? [scope.skill] : U.skillNames();
    return ['<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>' + e(title) + '</title><style>' + CSS + '</style></head><body><main>',
      '<p class="soft">Skills Bench report</p><h1>' + e(title) + '</h1>',
      '<p>Round <code>' + e(x.id) + '</code>, ' + e(m.idKind) + '. Model requested <code>' + e(x.model) + '</code>; models reported ' + x.modelsReported.map(function (s) { return '<code>' + e(s) + '</code>'; }).join(', ') + '.</p>',
      '<p>Adapter <code>' + e(x.adapter) + '</code> (<code>' + e(x.adapterVersion) + '</code>), auth <code>' + e(x.auth) + '</code>. Isolation and seed: not recorded by the pilot.</p>',
      '<p>Started <code>' + e(x.startedAt) + '</code>, ended <code>' + e(x.endedAt) + '</code>. Spent ' + U.dollars(x.spentMicros) + ' of a ' + U.dollars(x.capMicros) + ' cap; the estimate was ' + U.dollars(x.estimateMicros) + '. ' + e(m.spent.charAt(0).toUpperCase() + m.spent.slice(1)) + '.</p>',
      '<p class="soft">Intervals are 95%, written as the point and then [low, high]. Above 0 means the runs with the skill scored higher. Each skill has its own section and is measured only against its own runs without it: nothing here compares one skill with another.</p>',
      names.map(function (n) { return skillSection(n, scope.task); }).join('\n'),
      '<p class="soft">Made from <code>' + e(m.source) + '</code> by the Q47 design prototype. This file loads nothing.</p>',
      '</main></body></html>'].join('\n');
  };
  U.reportName = function (scope) {
    var x = U.experiment();
    return 'skills-bench-' + x.id + (scope && scope.task ? '-' + scope.skill + '-' + scope.task : '') + '.html';
  };
})(window.BenchUI = window.BenchUI || {});
