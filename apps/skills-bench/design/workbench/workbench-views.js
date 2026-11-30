// Skills Bench, workbench direction: the screens (Skills, Run, Results, History, the side chat) and the error-bar
// drawing. workbench.js holds the shell around them: the rail, the inspector, the terminal, the router and start-up.
(function (U) {
  'use strict';
  var W = U.wb = U.wb || {};
  var $ = function (id) { return document.getElementById(id); };
  var e = U.esc;
  var state = W.state = { skill: null, task: null, tab: 'output', job: null, first: true };
  var TABS = W.TABS = ['output', 'changes', 'files', 'preview'];

  function barSvg(w, axis, label) {
    var W = 300;
    var b = U.bar(w, axis, W);
    var s = '<svg class="bar" viewBox="0 0 ' + W + ' 18" role="img" aria-label="' + e(label) + '"><line class="axis" x1="0" x2="' + W + '" y1="9" y2="9"/>' +
      '<line class="zero" x1="' + b.x0 + '" x2="' + b.x0 + '" y1="1" y2="17"/>';
    if (b.hasInterval && !b.noSpread) s += '<line class="ci" x1="' + b.xlo + '" x2="' + b.xhi + '" y1="9" y2="9"/><line class="ci" x1="' + b.xlo + '" x2="' + b.xlo + '" y1="5" y2="13"/><line class="ci" x1="' + b.xhi + '" x2="' + b.xhi + '" y1="5" y2="13"/>';
    if (b.xp !== null) s += '<rect class="pt' + (b.hasInterval ? '' : ' none') + '" x="' + (b.xp - 4) + '" y="5" width="8" height="8"/>';
    return s + '</svg>';
  }
  function figRow(label, w, axis, cls) {
    var point = U.pointOf(w);
    return '<div class="fig-row ' + (cls || '') + '"><div class="lbl"><span>' + e(label) + '</span><span>' + U.signed(point) + '</span></div>' +
      barSvg(w, axis, label + ': ' + U.intervalText(point, w)) + '<div class="txt">' + e(U.intervalText(point, w)) + (w.df !== null && w.df !== undefined ? ', df ' + U.num(w.df, 2) : '') + '</div></div>';
  }
  function axisLabels(axis) { return '<div class="axis-labels" aria-hidden="true">' + axis.ticks.map(function (t) { return '<span>' + U.num(t, 2) + '</span>'; }).join('') + '</div>'; }

  function skills(args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    var h = ['<table class="skills-table"><thead><tr><th>Skill</th><th class="hide-narrow">Source</th><th class="num">Tasks</th><th>With minus without, over its tasks</th><th class="num hide-narrow">Start rate</th><th></th></tr></thead><tbody>'];
    U.skillNames().forEach(function (s) {
      var k = U.skill(s);
      var axis = U.axisFor([k.paired.score]);
      h.push('<tr class="skill-row' + (s === state.skill ? ' sel' : '') + '"><td><a class="mono" href="' + U.link('skills', s) + '"' + (s === state.skill ? ' aria-current="true"' : '') + '><strong>' + e(s) + '</strong></a></td>' +
        '<td class="mono muted hide-narrow">' + e(k.source) + '</td><td class="num">' + k.tasks.length + '</td><td style="min-width:180px">' + barSvg(k.paired.score, axis, s + ': ' + U.headline(s)) + '<div class="mono">' + e(U.headline(s)) +
        ' <span class="muted">axis ' + U.num(axis.min, 2) + ' to ' + U.num(axis.max, 2) + ', ' + e(s) + ' only</span></div></td>' +
        '<td class="num hide-narrow">' + U.num(k.startRate.rate) + (k.startRate.flag ? ' <span class="flag">low</span>' : '') + '</td><td><a class="btn primary" href="' + U.link('run', s) + '">Run</a></td></tr>');
    });
    h.push('</tbody></table><p class="muted">Each bar sits on its own axis: two skills are never drawn on one scale.</p>');
    var k = U.skill(state.skill);
    h.push('<div class="box" style="margin-top:12px"><h2 style="margin-bottom:8px">Tasks of <span class="mono">' + e(state.skill) + '</span>, last results</h2><table><thead><tr><th>Task</th><th>Difficulty</th><th class="num">With, mean</th><th class="num">Without, mean</th><th>Score (Welch)</th><th class="hide-narrow">Pass rate (Newcombe)</th></tr></thead><tbody>');
    k.tasks.forEach(function (t) {
      h.push('<tr><td><a class="mono" href="' + U.link('results', state.skill, t.task) + '">' + e(t.task) + '</a></td><td>' + t.difficulty + '</td><td class="num mono arm-with">' + U.num(t.arms['with'].meanScore) +
        '</td><td class="num mono arm-without">' + U.num(t.arms.without.meanScore) + '</td><td class="mono">' + e(U.intervalText(t.score.diff, t.score)) + '</td><td class="mono hide-narrow">' + e(U.intervalText(t.pass.diff, t.pass)) + '</td></tr>');
    });
    h.push('</tbody></table></div>');
    $('skills-body').innerHTML = h.join('');
  }

  function run(args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    var s = state.skill;
    var h = ['<p class="mono">Skill: ' + U.skillNames().map(function (n) { return n === s ? '<strong>' + e(n) + '</strong>' : '<a href="' + U.link('run', n) + '">' + e(n) + '</a>'; }).join(' | ') + '</p>',
      '<form class="box" id="run-form" data-skill="' + e(s) + '"><div class="form-grid"><fieldset><legend>Tasks of ' + e(s) + '</legend>'];
    U.tasksOf(s).forEach(function (t, i) {
      h.push('<div class="check"><input type="checkbox" name="task" id="rt-' + i + '" value="' + e(t.task) + '" checked><label for="rt-' + i + '">' + e(t.task) + ' <span class="muted">' + t.difficulty + ', ' + U.usd(U.priceOf(t.difficulty)) + ' a run</span></label></div>');
    });
    h.push('</fieldset><div><label for="run-n">Runs per task, each arm</label><input type="number" id="run-n" name="n" min="1" max="3" value="3"><p class="muted">1 to 20 in the app; this prototype replays the pilot\'s 3.</p>',
      '<label for="run-cap" style="margin-top:10px">Cost cap, US dollars</label><input type="text" id="run-cap" name="cap" inputmode="decimal" value="' + e(U.settings().capUsd) + '">',
      '<p data-estimate aria-live="polite"></p><button type="submit" class="btn primary" data-start>Start</button></div></div></form><div class="box" id="run-live"><p class="muted">Nothing running.</p></div>');
    $('run-body').innerHTML = h.join('');
    U.bindRunForm($('run-form'), function (job) { state.job = job; W.terminal(); W.jobsUi(); $('send-bg').focus(); });
    if (state.job && state.job.plan.skill === s) $('run-live').innerHTML = W.jobBox(state.job);
  }

  function runBlock(r) {
    var g = r.grade;
    var checks = g ? '<ul class="checks">' + g.checks.map(function (c) {
      return '<li><span class="' + (c.pass ? 'ok' : 'no') + '">' + (c.pass ? 'pass' : 'fail') + '</span><span>' + e(c.name) + (c.required ? ' (required)' : '') + ': ' + e(c.detail) + '</span></li>';
    }).join('') + '</ul>' : '<p>' + e(r.gradeError) + '</p>';
    return '<div class="run-block"><div class="meta">run ' + r.n + ' / ' + e(r.runId) + ' / ' + (g ? (g.pass ? 'pass' : 'fail') + ', score ' + U.num(g.score) : 'no grade') + ' / charged ' + U.dollars(r.chargedMicros) + ' / ' + r.seconds + ' s / skill started ' + (r.skillStarted ? 'yes' : 'no') + '</div>' + checks + '</div>';
  }
  function armCol(arm) {
    var t = U.task(state.skill, state.task);
    var a = t.arms[arm];
    return '<div class="box arm-col"><h2><span class="swatch ' + arm + '" aria-hidden="true"></span><span class="arm-' + arm + '">' + (arm === 'with' ? 'With ' + e(state.skill) : 'Without the skill') + '</span></h2>' +
      '<p class="mono">graded ' + a.graded + ' of ' + a.runs + ', pass rate ' + U.num(a.passRate) + ', mean score ' + U.num(a.meanScore) + ', mean outcome ' + U.num(a.meanOutcomeScore) + ', charged ' + U.dollars(a.chargedMicros) + '</p>' +
      U.runsOf(state.skill, state.task, arm).map(runBlock).join('') + '</div>';
  }
  function results(args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    state.task = args[1] && U.task(state.skill, args[1]) ? args[1] : U.task(state.skill, state.task) ? state.task : U.taskWithDiff(state.skill);
    state.tab = TABS.indexOf(args[2]) >= 0 ? args[2] : 'output';
    var info = U.taskInfo(state.skill, state.task);
    $('results-sub').innerHTML = '<span class="mono">' + e(state.skill) + ' / ' + e(state.task) + '</span>, ' + info.difficulty + '. ' + e(info.summary);
    $('open-chat').href = U.link('chat', state.skill, state.task);
    $('open-share').href = U.link('share', state.skill, state.task);
    document.querySelectorAll('.tabs [role="tab"]').forEach(function (b) {
      var on = b.getAttribute('data-tab') === state.tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on) $('tab-panel').setAttribute('aria-labelledby', b.id);
    });
    var p = $('tab-panel');
    if (state.tab === 'output') {
      p.innerHTML = '<details class="prompt"><summary>The prompt every run got</summary><pre>' + e(info.prompt) + '</pre></details><div class="grid2" style="margin-top:10px">' + armCol('with') + armCol('without') + '</div>';
    } else if (state.tab === 'changes') {
      var d = U.diffOf(state.skill, state.task);
      p.innerHTML = d ? '<p><span class="sample-tag">sample</span> ' + e(d.caption) + '.</p>' + d.files.map(function (f) { return '<h3>' + e(f.path) + ' (' + f.status + ')</h3><pre class="diff">' + U.diffHtml(f) + '</pre>'; }).join('')
        : '<p class="muted">The pilot kept no diffs, and this task has no sample one. Sample diffs: ' + U.skillNames().map(function (s) { var t = U.taskWithDiff(s); return '<a class="mono" href="' + U.link('results', s, t, 'changes') + '">' + e(s + '/' + t) + '</a>'; }).join(', ') + '.</p>';
    } else if (state.tab === 'files') {
      p.innerHTML = '<p><span class="sample-tag">sample</span> The task\'s own files. The pilot kept no files of each run; the app lists a run\'s files here.</p><div class="grid2"><div class="box"><h3>start/</h3><ul class="files">' +
        info.startFiles.map(function (f) { return '<li>' + e(f) + '</li>'; }).join('') + '</ul></div><div class="box"><h3>reference/</h3><ul class="files">' + info.referenceFiles.map(function (f) { return '<li>' + e(f) + '</li>'; }).join('') + '</ul></div></div>';
    } else {
      p.innerHTML = '<p class="muted">The share report of this task, as Share downloads it.</p><iframe class="preview-frame" title="Preview of the share report"></iframe>';
      p.querySelector('iframe').srcdoc = U.buildReport({ skill: state.skill, task: state.task });
    }
  }

  function history(args) {
    var x = U.experiment();
    var key = args[0] === 'run' ? args.slice(1).join('/') : null;
    var sel = key ? U.runByKey(key) : null;
    var h = [];
    if (sel) {
      state.skill = sel.skill; state.task = sel.task;
      var g = sel.grade;
      h.push('<div class="box"><h2 class="mono" style="margin-bottom:6px">' + e(U.runKey(sel)) + '</h2><dl class="kv"><dt>run id</dt><dd>' + e(sel.runId) + '</dd><dt>finished</dt><dd>' + sel.finished + '</dd><dt>seconds</dt><dd>' + sel.seconds +
        '</dd><dt>cost</dt><dd>' + U.dollars(sel.costMicros) + '</dd><dt>charged</dt><dd>' + U.dollars(sel.chargedMicros) + '</dd><dt>turns, tool calls</dt><dd>' + sel.turns + ', ' + sel.toolCalls + '</dd><dt>denials</dt><dd>' + sel.denials +
        '</dd><dt>skill started</dt><dd>' + sel.skillStarted + '</dd><dt>grade</dt><dd>' + (g ? (g.pass ? 'pass' : 'fail') + ', score ' + U.num(g.score) + ', outcome ' + U.num(g.outcomeScore) : 'none') + '</dd></dl>' +
        runBlock(sel) + '<a class="btn primary" href="' + U.link('results', sel.skill, sel.task) + '">Open results</a></div>');
    }
    h.push('<table class="box"><thead><tr><th>Experiment</th><th>Kind</th><th class="hide-narrow">Started</th><th class="num">Runs</th><th class="num">Spent</th></tr></thead><tbody>');
    h.push('<tr><td class="mono">' + e(x.id) + '</td><td>pilot round, measured</td><td class="mono hide-narrow">' + e(x.startedAt) + '</td><td class="num">' + U.allRuns().length + '</td><td class="num mono">' + U.dollars(x.spentMicros) + ' of ' + U.dollars(x.capMicros) + '</td></tr>');
    U.jobs().forEach(function (j) { h.push('<tr><td class="mono">' + e(j.id) + '</td><td>started here <span class="sample-tag">sample</span></td><td class="hide-narrow">now</td><td class="num">' + j.finished + '</td><td class="num mono">' + U.dollars(j.spent) + '</td></tr>'); });
    h.push('</tbody></table><h2 style="margin:14px 0 6px">Runs of ' + e(x.id) + '</h2><p class="muted">' + e(U.meta().controls) + '.</p>');
    U.skillNames().forEach(function (s) {
      h.push('<table class="box"><caption class="mono" style="text-align:left;padding:4px 0;font-weight:600">' + e(s) + '</caption><thead><tr><th>Task</th><th>Arm</th><th class="num">n</th><th>Grade</th><th class="num">Charged</th><th class="num">Seconds</th><th></th></tr></thead><tbody>');
      U.allRuns().filter(function (r) { return r.skill === s; }).forEach(function (r) {
        var g = r.grade;
        h.push('<tr' + (sel && U.runKey(sel) === U.runKey(r) ? ' class="sel"' : '') + '><td class="mono">' + e(r.task) + '</td><td class="arm-' + r.arm + '">' + r.arm + '</td><td class="num">' + r.n + '</td><td class="mono">' + (g ? (g.pass ? 'pass ' : 'fail ') + U.num(g.score) : 'none') +
          '</td><td class="num mono">' + U.dollars(r.chargedMicros) + '</td><td class="num">' + r.seconds + '</td><td><a href="' + U.link.apply(null, ['history', 'run'].concat(U.runKey(r).split('/'))) + '">Open</a></td></tr>');
      });
      h.push('</tbody></table>');
    });
    $('history-body').innerHTML = h.join('');
  }

  function chat(args) {
    results(args);
    var c = U.sampleChat(state.skill, state.task);
    $('chat-close').href = U.link('results', state.skill, state.task);
    $('chat-body').innerHTML = '<p class="muted mono">' + e(state.skill) + ' / ' + e(state.task) + '</p><div class="msg you"><div class="who">You</div>' + e(c.question) + '</div>' +
      '<div class="msg"><div class="who">Claude <span class="sample-tag">sample</span></div><p class="muted">' + e(c.label) + '.</p>' + e(c.reply) + '</div>' +
      '<label for="chat-in">Ask a follow-up</label><input type="text" id="chat-in" disabled aria-describedby="chat-note"><p class="muted" id="chat-note">In the app this goes to Claude with the result attached.</p>';
  }


  W.barSvg = barSvg; W.figRow = figRow; W.axisLabels = axisLabels; W.runBlock = runBlock;
  W.skills = skills; W.run = run; W.results = results; W.history = history; W.chat = chat;
})(window.BenchUI);
