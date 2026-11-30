// Skills Bench, os direction: the content of each window (Skills, Run, Results with its uplift panel, History, Chat).
// os.js holds the window manager, the dock, the status bar, the processes and the command palette.
(function (U) {
  'use strict';
  var O = U.os = U.os || {};
  var $ = function (id) { return document.getElementById(id); };
  var e = U.esc;
  var state = O.state = { skill: null, task: null, tab: 'output', job: null, first: true, open: [], args: {} };
  O.TABS = ['output', 'changes', 'files', 'preview'];

  function bar(w, axis, label) {
    var W = 300;
    var b = U.bar(w, axis, W);
    var s = '<svg class="bar" viewBox="0 0 ' + W + ' 20" role="img" aria-label="' + e(label) + '"><line class="axis" x1="0" x2="' + W + '" y1="10" y2="10"/><line class="zero" x1="' + b.x0 + '" x2="' + b.x0 + '" y1="0" y2="20"/>';
    if (b.hasInterval && !b.noSpread) s += '<line class="ci" x1="' + b.xlo + '" x2="' + b.xhi + '" y1="10" y2="10"/>';
    if (b.xp !== null) s += '<rect class="pt" x="' + (b.xp - 5) + '" y="5" width="10" height="10"' + (b.hasInterval ? '' : ' fill="none"') + '/>';
    return s + '</svg>';
  }
  function upRow(label, w, axis, cls) {
    var p = U.pointOf(w);
    return '<div class="up-row ' + (cls || '') + '"><div class="l"><span>' + e(label) + '</span><span class="mono">' + U.signed(p) + '</span></div>' + bar(w, axis, label + ': ' + U.intervalText(p, w)) +
      '<div class="t">' + e(U.intervalText(p, w)) + (w.df !== null && w.df !== undefined ? ' df ' + U.num(w.df, 2) : '') + '</div></div>';
  }
  function ticks(axis) { return '<div class="ticks" aria-hidden="true">' + axis.ticks.map(function (t) { return '<span>' + U.num(t, 2) + '</span>'; }).join('') + '</div>'; }

  O.skills = function (args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    var h = ['<p class="soft small">Name order. Each line is one skill with minus without it, on its own axis; no two skills share a scale.</p>'];
    U.skillNames().forEach(function (s) {
      var k = U.skill(s);
      var axis = U.axisFor([k.paired.score]);
      h.push('<div class="skill-line' + (s === state.skill ? ' sel' : '') + '"><a class="name" href="' + U.link('skills', s) + '"' + (s === state.skill ? ' aria-current="true"' : '') + '>' + e(s) + '</a>' +
        '<div>' + bar(k.paired.score, axis, s + ': ' + U.headline(s)) + '<div class="mono small">' + e(U.headline(s)) + ' <span class="soft">axis ' + U.num(axis.min, 2) + '..' + U.num(axis.max, 2) + '</span></div></div>' +
        '<div class="acts"><a class="btn hot" href="' + U.link('run', s) + '">Run</a><a class="btn" href="' + U.link('results', s, U.taskWithDiff(s)) + '">Results</a></div>' +
        '<div class="meta">' + e(k.source) + ', ' + k.tasks.length + ' tasks, start rate ' + U.num(k.startRate.rate) + (k.startRate.flag ? ' (flag: ' + e(k.startRate.flag) + ')' : '') + '</div></div>');
    });
    var k = U.skill(state.skill);
    h.push('<h3>Tasks of ' + e(state.skill) + ', last results</h3><table><thead><tr><th>Task</th><th>Diff.</th><th class="r">With</th><th class="r">Without</th><th>Score (Welch)</th></tr></thead><tbody>');
    k.tasks.forEach(function (t) {
      h.push('<tr><td><a class="mono" href="' + U.link('results', state.skill, t.task) + '">' + e(t.task) + '</a></td><td>' + t.difficulty + '</td><td class="r mono">' + U.num(t.arms['with'].meanScore) + '</td><td class="r mono">' + U.num(t.arms.without.meanScore) + '</td><td class="mono">' + e(U.intervalText(t.score.diff, t.score)) + '</td></tr>');
    });
    $('skills-body').innerHTML = h.join('') + '</tbody></table>';
  };

  O.run = function (args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    var s = state.skill;
    var h = ['<p class="small">Skill: ' + U.skillNames().map(function (n) { return n === s ? '<strong class="mono">' + e(n) + '</strong>' : '<a class="mono" href="' + U.link('run', n) + '">' + e(n) + '</a>'; }).join(' / ') + '</p>',
      '<form id="run-form" data-skill="' + e(s) + '"><div class="run-grid"><fieldset><legend>Tasks</legend>'];
    U.tasksOf(s).forEach(function (t, i) {
      h.push('<div class="check"><input type="checkbox" name="task" id="rt-' + i + '" value="' + e(t.task) + '" checked><label for="rt-' + i + '">' + e(t.task) + ' <span class="soft">' + t.difficulty + ' ' + U.usd(U.priceOf(t.difficulty)) + '</span></label></div>');
    });
    h.push('</fieldset><div><label for="run-n">Runs per task, each arm</label><input type="number" id="run-n" name="n" min="1" max="3" value="3"><p class="soft small">1 to 20 in the app; the prototype replays the pilot\'s 3.</p>',
      '<label for="run-cap">Cost cap, USD</label><input type="text" id="run-cap" name="cap" inputmode="decimal" value="' + e(U.settings().capUsd) + '">',
      '<p data-estimate aria-live="polite"></p><button type="submit" class="btn hot" data-start>Start</button></div></div></form>');
    $('run-body').innerHTML = h.join('');
    U.bindRunForm($('run-form'), function (job) { state.job = job; O.logUi(); O.procUi(); $('send-bg').focus(); });
  };

  function runx(r) {
    var g = r.grade;
    return '<div class="runx"><div class="h">#' + r.n + ' ' + e(r.runId) + ' ' + (g ? (g.pass ? 'PASS' : 'FAIL') + ' ' + U.num(g.score) : 'NO GRADE') + ' ' + U.dollars(r.chargedMicros) + ' ' + r.seconds + 's' + (r.skillStarted ? ' skill-started' : '') + '</div>' +
      (g ? '<ul class="checks">' + g.checks.map(function (c) { return '<li><span class="' + (c.pass ? 'ok' : 'no') + '">' + (c.pass ? 'ok' : 'fail') + '</span><span>' + e(c.name) + ': ' + e(c.detail) + '</span></li>'; }).join('') + '</ul>' : '<p>' + e(r.gradeError) + '</p>') + '</div>';
  }
  O.runx = runx;
  function arm(armName) {
    var t = U.task(state.skill, state.task);
    var a = t.arms[armName];
    return '<div class="arm"><h3><span class="sq ' + armName + '" aria-hidden="true"></span>' + (armName === 'with' ? 'With ' + e(state.skill) : 'Without') + '</h3><p class="mono small">graded ' + a.graded + '/' + a.runs + ' pass ' + U.num(a.passRate) +
      ' score ' + U.num(a.meanScore) + ' outcome ' + U.num(a.meanOutcomeScore) + ' charged ' + U.dollars(a.chargedMicros) + '</p>' + U.runsOf(state.skill, state.task, armName).map(runx).join('') + '</div>';
  }
  function uplift() {
    var k = U.skill(state.skill);
    var axis = U.axisFor(k.tasks.map(function (t) { return t.score; }).concat([k.paired.score]));
    var t = U.task(state.skill, state.task);
    var h = ['<h3 style="margin-top:0">Uplift: ' + e(state.skill) + '</h3><p class="soft small">Score with minus without, 95%. This skill only, its own axis.</p>', ticks(axis)];
    k.tasks.forEach(function (x) { h.push(upRow(x.task, x.score, axis, x.task === state.task ? 'cur' : '')); });
    h.push(upRow('paired over ' + k.paired.score.k + ' tasks', k.paired.score, axis, 'total'));
    h.push('<h3>Pass rate, Newcombe</h3><p class="mono small">' + e(state.task) + ': ' + e(U.intervalText(t.pass.diff, t.pass)) + '</p><h3>By difficulty</h3><dl class="kv">');
    U.DIFFICULTIES.forEach(function (d) {
      var q = k.byDifficulty[d].score;
      h.push('<dt>' + d + ' k' + q.k + '</dt><dd>' + e(q.welch ? U.intervalText(q.welch.diff, q.welch) : U.intervalText(q.mean, q)) + '</dd>');
    });
    h.push('</dl><h3>Start rate</h3><p class="mono small">' + k.startRate.started + '/' + k.startRate.runs + ' = ' + U.num(k.startRate.rate) + '</p><h3>Flags</h3><ul class="flags">' +
      U.flagsOf(state.skill).map(function (f) { return '<li><strong>' + e(f.where) + '</strong>: ' + e(f.text) + '</li>'; }).join('') + '</ul>');
    $('uplift').innerHTML = h.join('');
  }

  O.results = function (args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    state.task = args[1] && U.task(state.skill, args[1]) ? args[1] : U.task(state.skill, state.task) ? state.task : U.taskWithDiff(state.skill);
    state.tab = O.TABS.indexOf(args[2]) >= 0 ? args[2] : 'output';
    var info = U.taskInfo(state.skill, state.task);
    $('results-sub').innerHTML = '<strong>' + e(state.skill) + '/' + e(state.task) + '</strong> ' + info.difficulty + ' <span class="soft">tasks:</span> ' +
      U.tasksOf(state.skill).filter(function (t) { return t.task !== state.task; }).map(function (t) { return '<a href="' + U.link('results', state.skill, t.task, state.tab) + '">' + e(t.task) + '</a>'; }).join(' ');
    $('open-chat').href = U.link('chat', state.skill, state.task);
    $('open-share').href = U.link('share', state.skill, state.task);
    document.querySelectorAll('.views [role="tab"]').forEach(function (b) {
      var on = b.getAttribute('data-tab') === state.tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on) $('tab-panel').setAttribute('aria-labelledby', b.id);
    });
    var p = $('tab-panel');
    if (state.tab === 'output') {
      p.innerHTML = '<p class="small">' + e(info.summary) + '</p><details><summary>Prompt</summary><pre>' + e(info.prompt) + '</pre></details><div class="arms" style="margin-top:10px">' + arm('with') + arm('without') + '</div>';
    } else if (state.tab === 'changes') {
      var d = U.diffOf(state.skill, state.task);
      p.innerHTML = d ? '<p><span class="tag">sample</span> ' + e(d.caption) + '.</p>' + d.files.map(function (f) { return '<h3>' + e(f.path) + ' ' + f.status + '</h3><pre class="diff">' + U.diffHtml(f) + '</pre>'; }).join('')
        : '<p>No diff: the pilot kept none, and this task has no sample one. Samples: ' + U.skillNames().map(function (s) { var x = U.taskWithDiff(s); return '<a class="mono" href="' + U.link('results', s, x, 'changes') + '">' + e(s + '/' + x) + '</a>'; }).join(' ') + '</p>';
    } else if (state.tab === 'files') {
      p.innerHTML = '<p><span class="tag">sample</span> The task\'s own files; the pilot kept no files of each run.</p><h3>start/</h3><ul class="files">' + info.startFiles.map(function (f) { return '<li>' + e(f) + '</li>'; }).join('') +
        '</ul><h3>reference/</h3><ul class="files">' + info.referenceFiles.map(function (f) { return '<li>' + e(f) + '</li>'; }).join('') + '</ul>';
    } else {
      p.innerHTML = '<p class="small soft">The share report of this task, as Share downloads it.</p><iframe class="frame" title="Preview of the share report"></iframe>';
      p.querySelector('iframe').srcdoc = U.buildReport({ skill: state.skill, task: state.task });
    }
    uplift();
  };

  O.history = function (args) {
    var x = U.experiment();
    var key = args[0] === 'run' ? args.slice(1).join('/') : null;
    var sel = key ? U.runByKey(key) : null;
    var h = [];
    if (sel) {
      state.skill = sel.skill; state.task = sel.task;
      h.push('<div class="detail"><h3 style="margin-top:0" class="mono">' + e(U.runKey(sel)) + '</h3><dl class="kv"><dt>turns</dt><dd>' + sel.turns + '</dd><dt>tool calls</dt><dd>' + sel.toolCalls + '</dd><dt>denials</dt><dd>' + sel.denials +
        '</dd><dt>cost</dt><dd>' + U.dollars(sel.costMicros) + '</dd><dt>finished</dt><dd>' + sel.finished + '</dd></dl>' + runx(sel) + '<a class="btn hot" href="' + U.link('results', sel.skill, sel.task) + '">Open results</a></div>');
    }
    h.push('<table><thead><tr><th>Experiment</th><th>Kind</th><th class="r">Runs</th><th class="r">Spent</th></tr></thead><tbody><tr><td class="mono">' + e(x.id) + '</td><td>pilot, measured</td><td class="r">' + U.allRuns().length + '</td><td class="r mono">' + U.dollars(x.spentMicros) + ' / ' + U.dollars(x.capMicros) + '</td></tr>');
    U.jobs().forEach(function (j) { h.push('<tr><td class="mono">' + e(j.id) + '</td><td><span class="tag">sample</span> started here</td><td class="r">' + j.finished + '</td><td class="r mono">' + U.dollars(j.spent) + '</td></tr>'); });
    h.push('</tbody></table><p class="soft small">' + e(U.meta().controls) + '.</p>');
    U.skillNames().forEach(function (s) {
      h.push('<h3>' + e(s) + '</h3><table><thead><tr><th>Task</th><th>Arm</th><th class="r">n</th><th>Grade</th><th class="r">Charged</th><th class="r">s</th></tr></thead><tbody>');
      U.allRuns().filter(function (r) { return r.skill === s; }).forEach(function (r) {
        var g = r.grade;
        h.push('<tr' + (sel && U.runKey(sel) === U.runKey(r) ? ' class="sel"' : '') + '><td><a class="mono" href="' + U.link.apply(null, ['history', 'run'].concat(U.runKey(r).split('/'))) + '">' + e(r.task) + '</a></td><td>' + r.arm + '</td><td class="r">' + r.n + '</td><td class="mono">' + (g ? (g.pass ? 'pass ' : 'fail ') + U.num(g.score) : 'none') + '</td><td class="r mono">' + U.dollars(r.chargedMicros) + '</td><td class="r">' + r.seconds + '</td></tr>');
      });
      h.push('</tbody></table>');
    });
    $('history-body').innerHTML = h.join('');
  };

  O.chat = function (args) {
    O.results(args);
    var c = U.sampleChat(state.skill, state.task);
    $('chat-close').href = U.link('results', state.skill, state.task);
    $('chat-body').innerHTML = '<p class="mono small">' + e(state.skill) + '/' + e(state.task) + '</p><p><strong>You:</strong> ' + e(c.question) + '</p><div class="detail"><p><strong>Claude</strong> <span class="tag">sample</span></p><p class="soft small">' + e(c.label) + '.</p><p>' + e(c.reply) + '</p></div>' +
      '<label for="chat-in">Message</label><input type="text" id="chat-in" disabled aria-describedby="chat-note"><p class="soft small" id="chat-note">In the app this goes to Claude with the result attached.</p>';
  };
})(window.BenchUI);
