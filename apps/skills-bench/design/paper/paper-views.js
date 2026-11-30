// Skills Bench, paper direction: the screens (Skills, Run, Results as a captioned figure with facing pages, History,
// the margin notes) and the forest plot. paper.js holds the masthead, the log drawer, the router and start-up.
(function (U) {
  'use strict';
  var P = U.paper = U.paper || {};
  var $ = function (id) { return document.getElementById(id); };
  var e = U.esc;
  var state = P.state = { skill: null, task: null, tab: 'output', job: null, first: true };
  P.TABS = ['output', 'changes', 'files', 'preview'];

  /** One row of a forest plot, drawn in percentages of the row so it stretches with the page. */
  function rowSvg(w, axis, label, diamond) {
    var b = U.bar(w, axis, 100);
    var s = '<svg role="img" aria-label="' + e(label) + '"><line class="zero" x1="' + b.x0 + '%" x2="' + b.x0 + '%" y1="0" y2="22"/>';
    if (b.hasInterval && !b.noSpread) s += '<line class="ci" x1="' + b.xlo + '%" x2="' + b.xhi + '%" y1="11" y2="11"/><line class="ci" x1="' + b.xlo + '%" x2="' + b.xlo + '%" y1="7" y2="15"/><line class="ci" x1="' + b.xhi + '%" x2="' + b.xhi + '%" y1="7" y2="15"/>';
    if (b.xp !== null) {
      s += '<svg x="' + b.xp + '%" y="11" overflow="visible">' + (diamond ? '<polygon class="dia" points="0,-8 8,0 0,8 -8,0"/>'
        : b.hasInterval ? '<rect class="pt" x="-4.5" y="-4.5" width="9" height="9"/>' : '<rect x="-4.5" y="-4.5" width="9" height="9" fill="none" stroke="currentColor"/>') + '</svg>';
    }
    return s + '</svg>';
  }
  P.rowSvg = rowSvg;

  function forest(name) {
    var k = U.skill(name);
    var axis = U.axisFor(k.tasks.map(function (t) { return t.score; }).concat([k.paired.score]));
    var notes = [];
    var fn = function (flag) {
      if (!flag) return '';
      var i = notes.indexOf(flag);
      if (i < 0) { notes.push(flag); i = notes.length - 1; }
      return '<sup class="fn">' + String.fromCharCode(97 + i) + '</sup>';
    };
    var h = ['<figure aria-labelledby="fig-cap"><table class="forest"><thead><tr><th scope="col">Task</th><th scope="col">Difficulty</th><th scope="col">With minus without, score</th><th scope="col">Point [95% interval]</th></tr></thead><tbody>'];
    k.tasks.forEach(function (t) {
      var text = U.intervalText(t.score.diff, { lo: t.score.lo, hi: t.score.hi, flag: null });
      h.push('<tr' + (t.task === state.task ? ' class="current"' : '') + '><td><a class="mono" href="' + U.link('results', name, t.task) + '">' + e(t.task) + '</a></td><td>' + t.difficulty + '</td><td class="plot">' +
        rowSvg(t.score, axis, t.task + ': ' + U.intervalText(t.score.diff, t.score)) + '</td><td class="txt">' + e(text) + fn(t.score.flag) + '</td></tr>');
    });
    var p = k.paired.score;
    h.push('<tr class="total"><td>Paired mean</td><td>' + p.k + ' tasks</td><td class="plot">' + rowSvg(p, axis, 'paired mean over ' + p.k + ' tasks: ' + U.intervalText(p.mean, p), true) + '</td><td class="txt">' + e(U.intervalText(p.mean, { lo: p.lo, hi: p.hi, flag: null })) + fn(p.flag) + '</td></tr>');
    h.push('<tr class="ticks"><td></td><td></td><td><div class="ticks-row" aria-hidden="true">' + axis.ticks.map(function (t) { return '<span>' + U.num(t, 2) + '</span>'; }).join('') + '</div></td><td></td></tr></tbody></table>');
    h.push('<figcaption id="fig-cap"><b>Figure 1.</b> <span class="mono">' + e(name) + '</span>, score with the skill minus without it, per task (Welch t interval, 95%), and the paired mean over its ' + p.k +
      ' tasks (Student t on ' + p.df + ' df, the diamond). Above 0, the runs with the skill scored higher. The axis runs from ' + U.num(axis.min, 2) + ' to ' + U.num(axis.max, 2) + ' and belongs to this skill alone.</figcaption></figure>');
    var by = U.DIFFICULTIES.map(function (d) {
      var q = k.byDifficulty[d].score;
      return '<tr><td>' + d + '</td><td class="r">' + q.k + '</td><td>' + e(q.welch ? U.intervalText(q.welch.diff, q.welch) : U.intervalText(q.mean, { lo: q.lo, hi: q.hi, flag: null })) + fn(q.welch ? q.flag : q.flag) + '</td></tr>';
    }).join('');
    h.push('<table class="ruled"><caption>Table 1. By difficulty, ' + e(name) + ' only.</caption><thead><tr><th>Difficulty</th><th class="r">Tasks</th><th>Score, with minus without</th></tr></thead><tbody>' + by + '</tbody></table>');
    var r = k.startRate;
    h.push('<p>The with arm started the skill in ' + r.started + ' of ' + r.runs + ' runs (' + U.num(r.rate) + ')' + fn(r.flag) + '.</p>');
    h.push('<ol class="footnotes">' + notes.map(function (n, i) { return '<li><sup>' + String.fromCharCode(97 + i) + '</sup> ' + e(n) + '</li>'; }).join('') + '</ol>');
    return h.join('');
  }

  P.skills = function (args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    $('skills-body').innerHTML = U.skillNames().map(function (s) {
      var k = U.skill(s);
      var p = k.paired.score;
      var axis = U.axisFor([p]);
      return '<article class="entry' + (s === state.skill ? ' sel' : '') + '" aria-labelledby="sk-' + e(s) + '"><h2 id="sk-' + e(s) + '"><a href="' + U.link('skills', s) + '" style="color:inherit;text-decoration:none"' + (s === state.skill ? ' aria-current="true"' : '') + '>' + e(s) + '</a></h2>' +
        '<p class="source">' + e(k.source) + ', tasks in ' + e(k.tasksDir) + '</p>' +
        '<p class="claim">Over its ' + p.k + ' tasks, with minus without: <strong class="num">' + e(U.intervalText(p.mean, p)) + '</strong>.</p>' +
        '<svg class="mini" viewBox="0 0 420 26" role="img" aria-label="' + e(s + ': ' + U.intervalText(p.mean, p)) + '">' + miniBar(p, axis) + '</svg>' +
        '<p class="aside">Axis ' + U.num(axis.min, 2) + ' to ' + U.num(axis.max, 2) + ', for ' + e(s) + ' alone. Start rate ' + U.num(k.startRate.rate) + (k.startRate.flag ? ': ' + e(k.startRate.flag) : '') + '.</p>' +
        '<ul class="tasks">' + k.tasks.map(function (t) { return '<li><a class="mono" href="' + U.link('results', s, t.task) + '">' + e(t.task) + '</a>, ' + t.difficulty + ': <span class="num">' + e(U.intervalText(t.score.diff, t.score)) + '</span></li>'; }).join('') + '</ul>' +
        '<p><a class="text-btn strong" href="' + U.link('run', s) + '">Run ' + e(s) + '</a><a class="text-btn" href="' + U.link('results', s, U.taskWithDiff(s)) + '">Read the results</a></p></article>';
    }).join('');
  };
  function miniBar(p, axis) {
    var b = U.bar(p, axis, 400);
    var x = function (v) { return 10 + v; };
    return '<line x1="10" x2="410" y1="13" y2="13" stroke="currentColor" stroke-opacity="0.25"/><line x1="' + x(b.x0) + '" x2="' + x(b.x0) + '" y1="2" y2="24" stroke="currentColor" stroke-dasharray="3 3" stroke-opacity="0.6"/>' +
      (b.hasInterval ? '<line x1="' + x(b.xlo) + '" x2="' + x(b.xhi) + '" y1="13" y2="13" stroke="currentColor" stroke-width="2"/>' : '') +
      '<polygon points="' + x(b.xp) + ',5 ' + (x(b.xp) + 8) + ',13 ' + x(b.xp) + ',21 ' + (x(b.xp) - 8) + ',13" fill="var(--accent)"/>';
  }

  P.run = function (args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    var s = state.skill;
    var h = ['<p>Skill: ' + U.skillNames().map(function (n) { return n === s ? '<strong class="mono">' + e(n) + '</strong>' : '<a class="mono" href="' + U.link('run', n) + '">' + e(n) + '</a>'; }).join(' &middot; ') + '</p>',
      '<form class="protocol" id="run-form" data-skill="' + e(s) + '"><fieldset><legend>Tasks of ' + e(s) + '</legend>'];
    U.tasksOf(s).forEach(function (t, i) {
      h.push('<div class="check"><input type="checkbox" name="task" id="rt-' + i + '" value="' + e(t.task) + '" checked><label for="rt-' + i + '"><span class="mono">' + e(t.task) + '</span>, ' + t.difficulty + ', ' + U.usd(U.priceOf(t.difficulty)) + ' a run</label></div>');
    });
    h.push('</fieldset><div class="step"><label class="step-title" for="run-n">Runs per task, in each arm</label><input type="number" id="run-n" name="n" min="1" max="3" value="3"><p class="aside">1 to 20 in the app; this page replays the pilot\'s 3.</p></div>',
      '<div class="step"><label class="step-title" for="run-cap">Cost cap, US dollars</label><input type="text" id="run-cap" name="cap" inputmode="decimal" value="' + e(U.settings().capUsd) + '"></div>',
      '<p data-estimate aria-live="polite"></p><button type="submit" class="start" data-start>Start the experiment</button></form><div id="run-live"></div>');
    $('run-body').innerHTML = h.join('');
    U.bindRunForm($('run-form'), function (job) { state.job = job; P.logUi(); P.jobsUi(); P.openLog(true); $('send-bg').focus(); });
    P.jobsUi();
  };

  function trial(r) {
    var g = r.grade;
    return '<div class="trial"><div class="head">Run ' + r.n + ' (' + e(r.runId) + '): ' + (g ? (g.pass ? 'passed' : 'failed') + ', score ' + U.num(g.score) : 'no grade') + ', ' + U.dollars(r.chargedMicros) + ', ' + r.seconds + ' s, skill ' + (r.skillStarted ? 'started' : 'not started') + '</div>' +
      (g ? '<ul>' + g.checks.map(function (c) { return '<li><span class="v' + (c.pass ? '' : ' no') + '">' + (c.pass ? 'pass' : 'fail') + '</span>' + e(c.detail) + ' <span class="aside">(' + e(c.name) + ')</span></li>'; }).join('') + '</ul>' : '<p>' + e(r.gradeError) + '</p>') + '</div>';
  }
  P.trial = trial;
  function page(arm, folio) {
    var t = U.task(state.skill, state.task);
    var a = t.arms[arm];
    return '<div class="page"><h3><span class="mark ' + arm + '" aria-hidden="true"></span>' + (arm === 'with' ? 'With ' + e(state.skill) : 'Without the skill') + '</h3>' +
      '<p class="aside">' + a.graded + ' of ' + a.runs + ' runs graded; pass rate ' + U.num(a.passRate) + ', mean score ' + U.num(a.meanScore) + ', mean outcome ' + U.num(a.meanOutcomeScore) + '; charged ' + U.dollars(a.chargedMicros) + '.</p>' +
      U.runsOf(state.skill, state.task, arm).map(trial).join('') + '<p class="folio">' + folio + '</p></div>';
  }

  P.results = function (args) {
    if (args[0] && U.skill(args[0])) state.skill = args[0];
    state.task = args[1] && U.task(state.skill, args[1]) ? args[1] : U.task(state.skill, state.task) ? state.task : U.taskWithDiff(state.skill);
    state.tab = P.TABS.indexOf(args[2]) >= 0 ? args[2] : 'output';
    var info = U.taskInfo(state.skill, state.task);
    var t = U.task(state.skill, state.task);
    $('results-sub').innerHTML = 'Skill <span class="mono">' + e(state.skill) + '</span>, measured in the pilot round ' + e(U.experiment().id) + '. Other skill: ' +
      U.skillNames().filter(function (n) { return n !== state.skill; }).map(function (n) { return '<a class="mono" href="' + U.link('results', n) + '">' + e(n) + '</a>'; }).join(', ') + ', on its own page.';
    $('results-figure').innerHTML = forest(state.skill);
    $('task-title').innerHTML = '<span class="mono">' + e(state.task) + '</span>, ' + info.difficulty;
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
      p.innerHTML = '<p>' + e(info.summary) + ' Pass rate, with minus without (Newcombe): <span class="num">' + e(U.intervalText(t.pass.diff, t.pass)) + '</span>.</p>' +
        '<details class="prompt"><summary>The prompt every run got</summary><p>' + e(info.prompt) + '</p></details><div class="spread">' + page('with', 'verso') + page('without', 'recto') + '</div>';
    } else if (state.tab === 'changes') {
      var d = U.diffOf(state.skill, state.task);
      p.innerHTML = d ? '<h3>Appendix A <span class="sample">sample</span></h3><p class="aside">' + e(d.caption.charAt(0).toUpperCase() + d.caption.slice(1)) + '.</p>' + d.files.map(function (f) { return '<p class="mono">' + e(f.path) + ', ' + f.status + '</p><pre class="diff">' + U.diffHtml(f) + '</pre>'; }).join('')
        : '<p>The pilot kept no diffs, and this task has no sample one. See ' + U.skillNames().map(function (s) { var x = U.taskWithDiff(s); return '<a class="mono" href="' + U.link('results', s, x, 'changes') + '">' + e(s + '/' + x) + '</a>'; }).join(' or ') + '.</p>';
    } else if (state.tab === 'files') {
      p.innerHTML = '<h3>The task\'s files <span class="sample">sample</span></h3><p class="aside">The pilot kept no files of each run; the app lists them here. These are the task\'s own folders.</p><h3>start/</h3><ul class="cols">' +
        info.startFiles.map(function (f) { return '<li>' + e(f) + '</li>'; }).join('') + '</ul><h3>reference/</h3><ul class="cols">' + info.referenceFiles.map(function (f) { return '<li>' + e(f) + '</li>'; }).join('') + '</ul>';
    } else {
      p.innerHTML = '<h3>Plate 1</h3><iframe class="plate" title="Preview of the share report"></iframe><p class="aside">The share page of this task, as Share downloads it.</p>';
      p.querySelector('iframe').srcdoc = U.buildReport({ skill: state.skill, task: state.task });
    }
  };

  P.history = function (args) {
    var x = U.experiment();
    var key = args[0] === 'run' ? args.slice(1).join('/') : null;
    var sel = key ? U.runByKey(key) : null;
    var h = [];
    if (sel) {
      state.skill = sel.skill; state.task = sel.task;
      h.push('<article class="entry sel"><h2>' + e(U.runKey(sel)) + '</h2><p class="aside">Turns ' + sel.turns + ', tool calls ' + sel.toolCalls + ', denials ' + sel.denials + ', cost ' + U.dollars(sel.costMicros) + ', finished ' + sel.finished + '.</p>' + trial(sel) +
        '<p><a class="text-btn strong" href="' + U.link('results', sel.skill, sel.task) + '">Open its results</a></p></article>');
    }
    h.push('<table class="ruled"><caption>Experiments</caption><thead><tr><th>Entry</th><th>Kind</th><th class="r">Runs</th><th class="r">Spent</th></tr></thead><tbody>');
    h.push('<tr><td class="mono">' + e(x.id) + '</td><td>pilot round, measured, ' + e(x.startedAt.slice(0, 10)) + '</td><td class="r">' + U.allRuns().length + '</td><td class="r">' + U.dollars(x.spentMicros) + ' of ' + U.dollars(x.capMicros) + '</td></tr>');
    U.jobs().forEach(function (j) { h.push('<tr><td class="mono">' + e(j.id) + '</td><td>started on this page <span class="sample">sample</span></td><td class="r">' + j.finished + '</td><td class="r">' + U.dollars(j.spent) + '</td></tr>'); });
    h.push('</tbody></table><p class="aside">' + e(U.meta().controls.charAt(0).toUpperCase() + U.meta().controls.slice(1)) + '.</p>');
    U.skillNames().forEach(function (s) {
      h.push('<table class="ruled"><caption>Runs of <span class="mono">' + e(s) + '</span></caption><thead><tr><th>Task</th><th>Arm</th><th class="r">n</th><th>Grade</th><th class="r">Charged</th><th class="r">Seconds</th></tr></thead><tbody>');
      U.allRuns().filter(function (r) { return r.skill === s; }).forEach(function (r) {
        var g = r.grade;
        h.push('<tr' + (sel && U.runKey(sel) === U.runKey(r) ? ' class="sel"' : '') + '><td><a class="mono" href="' + U.link.apply(null, ['history', 'run'].concat(U.runKey(r).split('/'))) + '">' + e(r.task) + '</a></td><td>' + r.arm + '</td><td class="r">' + r.n + '</td><td>' + (g ? (g.pass ? 'pass, ' : 'fail, ') + U.num(g.score) : 'none') + '</td><td class="r">' + U.dollars(r.chargedMicros) + '</td><td class="r">' + r.seconds + '</td></tr>');
      });
      h.push('</tbody></table>');
    });
    $('history-body').innerHTML = h.join('');
  };

  P.chat = function (args) {
    P.results(args);
    var c = U.sampleChat(state.skill, state.task);
    $('chat-close').href = U.link('results', state.skill, state.task);
    $('chat-body').innerHTML = '<p class="aside mono">' + e(state.skill) + ' / ' + e(state.task) + '</p><div class="note"><span class="n">1</span><span class="who">you</span><p>' + e(c.question) + '</p></div>' +
      '<div class="note"><span class="n">2</span><span class="who">Claude</span> <span class="sample">sample</span><p class="aside">' + e(c.label) + '.</p><p>' + e(c.reply) + '</p></div>' +
      '<label for="chat-in" class="aside">Write a note to Claude</label><input type="text" id="chat-in" disabled aria-describedby="chat-note"><p class="aside" id="chat-note">In the app the note goes to Claude with this result.</p>';
  };
})(window.BenchUI);
