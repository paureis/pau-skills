// Skills Bench, workbench direction: the shell, with the screens in workbench-views.js. A rail of experiments and runs, the screen in the center, an
// inspector with one skill's error bars, a terminal pane at the bottom. Data and behaviour come from ../shared/.
(function (U) {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var e = U.esc;
  var W = U.wb;
  var state = W.state;
  var TABS = W.TABS;
  var barSvg = W.barSvg, figRow = W.figRow, axisLabels = W.axisLabels;

  function inspector() {
    var name = state.skill;
    var k = U.skill(name);
    var axis = U.axisFor(k.tasks.map(function (t) { return t.score; }).concat([k.paired.score]));
    var h = ['<h2>With minus without: <span class="mono">' + e(name) + '</span></h2>',
      '<p class="muted">Score, 95% intervals, this skill only and on its own axis. Above 0: the runs with the skill scored higher.</p>', axisLabels(axis)];
    k.tasks.forEach(function (t) { h.push(figRow(t.task + ' (Welch)', t.score, axis, t.task === state.task ? 'current' : '')); });
    h.push(figRow('all ' + k.paired.score.k + ' tasks (paired t)', k.paired.score, axis, 'total'));
    var t = U.task(name, state.task);
    if (t) {
      h.push('<h3 style="margin-top:14px">Pass rate, ' + e(t.task) + ' (Newcombe)</h3><p class="mono">' + e(U.intervalText(t.pass.diff, t.pass)) + '</p>');
    }
    h.push('<h3 style="margin-top:14px">By difficulty</h3><dl class="kv">');
    U.DIFFICULTIES.forEach(function (d) {
      var p = k.byDifficulty[d].score;
      h.push('<dt>' + d + ' (k ' + p.k + ')</dt><dd>' + e(p.welch ? U.intervalText(p.welch.diff, p.welch) : U.intervalText(p.mean, p)) + (p.welch ? '<br><span class="flag">' + e(p.flag) + '</span>' : '') + '</dd>');
    });
    var r = k.startRate;
    h.push('</dl><h3 style="margin-top:14px">Start rate</h3><p class="mono">' + r.started + ' of ' + r.runs + ' with runs started the skill (' + U.num(r.rate) + ')</p>');
    if (r.flag) h.push('<p class="flag">' + e(r.flag) + '</p>');
    var flags = U.flagsOf(name);
    h.push('<h3 style="margin-top:14px">Flags as they occur</h3><ul class="checks">' + flags.map(function (f) { return '<li><span class="mono muted">flag</span><span>' + e(f.where) + ': ' + e(f.text) + '</span></li>'; }).join('') + '</ul>');
    $('inspector').innerHTML = h.join('');
  }

  function rail() {
    var x = U.experiment();
    var h = ['<ul class="tree"><li><a href="' + U.link('history') + '">pilot ' + e(x.id) + '</a><ul>'];
    U.skillNames().forEach(function (s) {
      h.push('<li><a href="' + U.link('skills', s) + '"' + (s === state.skill ? ' aria-current="true"' : '') + '>' + e(s) + '</a><ul>');
      U.tasksOf(s).forEach(function (t) {
        var cur = s === state.skill && t.task === state.task;
        h.push('<li><a href="' + U.link('results', s, t.task) + '"' + (cur ? ' aria-current="true"' : '') + '>' + e(t.task) + '</a></li>');
      });
      h.push('</ul></li>');
    });
    $('rail-experiments').innerHTML = h.join('') + '</ul></li></ul>';
  }

  function jobsUi() {
    var jobs = U.jobs();
    $('rail-jobs').innerHTML = jobs.length ? jobs.map(function (j) {
      return '<li>' + e(j.id) + ' ' + e(j.plan.skill) + ' ' + j.finished + '/' + j.total + (j.done ? ' done' : j.background ? ' bg' : '') + '</li>';
    }).join('') : '<li class="muted">No run started yet.</li>';
    var bg = U.backgroundJobs();
    var ind = $('bg-indicator');
    ind.hidden = !bg.length;
    var running = bg.filter(function (j) { return !j.done; }).length;
    $('bg-count').textContent = bg.length + ' background run' + (bg.length === 1 ? '' : 's') + (running ? '' : ', done');
    var live = $('run-live');
    if (live && state.job && !live.querySelector('[data-jt="' + state.job.id + '"]')) live.innerHTML = jobBox(state.job);
    status();
  }
  function jobText(j) {
    return e(j.id) + ' <span class="sample-tag">sample</span> ' + e(j.plan.skill) + ': ' + j.finished + ' of ' + j.total + ' runs' + (j.done ? ', done' : '') + ', spent ' + U.usd(j.spent);
  }
  function jobBox(j) {
    return '<div class="mono" data-jt="' + e(j.id) + '">' + jobText(j) + '</div><div class="meter"><span data-jm="' + e(j.id) + '" style="width:' + Math.round(U.progress(j) * 100) + '%"></span></div>';
  }
  // On every tick only the text and meters change, so a focused button in the popover keeps its focus.
  function jobBits() {
    U.jobs().forEach(function (j) {
      document.querySelectorAll('[data-jt="' + j.id + '"]').forEach(function (n) { n.innerHTML = jobText(j); });
      document.querySelectorAll('[data-jm="' + j.id + '"]').forEach(function (n) { n.style.width = Math.round(U.progress(j) * 100) + '%'; });
    });
  }
  function popover() {
    var bg = U.backgroundJobs();
    $('bg-list').innerHTML = '<h3>Background runs <span class="sample-tag">sample</span></h3><ul>' + bg.map(function (j) {
      return '<li>' + jobBox(j) + '<button type="button" class="btn small" data-fg="' + e(j.id) + '">Show in terminal</button> ' +
        '<a class="btn small primary" href="' + U.link('results', j.plan.skill, U.taskWithDiff(j.plan.skill)) + '" data-close-pop>Results</a></li>';
    }).join('') + '</ul>';
  }
  function terminal() {
    var j = state.job;
    var out = $('term-out');
    $('send-bg').hidden = !j || j.background || j.done;
    if (!j) return;
    var away = j.background && !j.done;
    $('term-job').textContent = j.id + ' ' + j.plan.skill + (away ? ' (in the background)' : j.background ? ' (finished in the background)' : '');
    out.textContent = away ? 'Running in the background: ' + j.id + '. Open it from the indicator at the top.' : j.lines.join('\n');
    out.scrollTop = out.scrollHeight;
  }
  function status() {
    var x = U.experiment();
    var bg = U.backgroundJobs().filter(function (j) { return !j.done; }).length;
    $('status').innerHTML = '<span>round ' + e(x.id) + '</span><span>model ' + e(x.model) + '</span><span>auth ' + e(x.auth) + '</span><span>spent ' + U.dollars(x.spentMicros) + ' of ' + U.dollars(x.capMicros) + '</span><span>background ' + bg + '</span>';
  }

  function show(name) {
    var main = name === 'chat' || name === 'share' ? (state.shareBase || 'results') : name;
    document.querySelectorAll('main [data-screen]').forEach(function (s) { s.hidden = s.getAttribute('data-screen') !== main; });
    $('chat').hidden = name !== 'chat';
    document.querySelectorAll('[data-nav]').forEach(function (a) { if (a.getAttribute('data-nav') === main) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    return document.querySelector('main [data-screen="' + main + '"]');
  }

  function render(r) {
    var d = $('share');
    state.shareBase = null;
    if (r.screen === 'skills') W.skills(r.args);
    else if (r.screen === 'run') W.run(r.args);
    else if (r.screen === 'results') W.results(r.args);
    else if (r.screen === 'history') W.history(r.args);
    else if (r.screen === 'chat') W.chat(r.args);
    else if (r.screen === 'share') {
      var scope = r.args.length ? { skill: r.args[0], task: r.args[1] } : {};
      if (scope.skill) W.results(r.args); else { W.history([]); state.shareBase = 'history'; }
      var back = scope.skill ? U.link('results', state.skill, state.task) : U.link('history');
      U.openShare(d, scope.skill ? { skill: state.skill, task: state.task } : {}, function () { if (U.route().screen === 'share') window.location.hash = back; });
    }
    if (r.screen !== 'share' && d.open) d.close();
    var el = show(r.screen);
    inspector();
    rail();
    $('crumbs').textContent = ['workbench', r.screen].concat(r.screen === 'results' || r.screen === 'chat' ? [state.skill, state.task, state.tab] : []).join(' / ');
    if (!state.first && r.screen !== 'share' && r.screen !== 'chat') { $('main').scrollTop = 0; window.scrollTo(0, 0); }
    if (!state.first && r.screen !== 'share') U.focusHeading(r.screen === 'chat' ? $('chat') : el);
    state.first = false;
  }

  W.jobBox = jobBox; W.terminal = terminal; W.jobsUi = jobsUi;

  document.addEventListener('DOMContentLoaded', function () {
    state.skill = U.skillNames()[0];
    U.initChrome();
    U.bindSettings($('settings-form'));
    $('recorded-model').textContent = U.experiment().model;
    U.onJobs(function (job, what) {
      if (what === 'line' || what === 'background' || what === 'foreground' || what === 'done') { if (job === state.job) terminal(); }
      jobsUi();
      jobBits();
      if (what !== 'tick' && what !== 'line' && !$('bg-list').hidden) popover();
    });
    $('send-bg').addEventListener('click', function () { if (state.job) { U.toBackground(state.job); terminal(); jobsUi(); $('bg-indicator').focus(); } });
    $('term-toggle').addEventListener('click', function () {
      var on = $('terminal').classList.toggle('collapsed');
      document.querySelector('.shell').classList.toggle('term-collapsed', on);
      this.setAttribute('aria-pressed', String(on));
      this.textContent = on ? 'Show' : 'Hide';
    });
    $('bg-indicator').addEventListener('click', function () {
      var open = $('bg-list').hidden;
      $('bg-list').hidden = !open;
      this.setAttribute('aria-expanded', String(open));
      if (open) popover();
    });
    $('bg-list').addEventListener('click', function (ev) {
      var fg = ev.target.closest('[data-fg]');
      if (fg) { var j = U.jobs().filter(function (x) { return x.id === fg.getAttribute('data-fg'); })[0]; U.toForeground(j); state.job = j; terminal(); }
      if (fg || ev.target.closest('[data-close-pop]')) { $('bg-list').hidden = true; $('bg-indicator').setAttribute('aria-expanded', 'false'); }
    });
    document.querySelector('.tabs').addEventListener('click', function (ev) {
      var b = ev.target.closest('[role="tab"]');
      if (b) U.go('results', state.skill, state.task, b.getAttribute('data-tab'));
    });
    document.querySelector('.tabs').addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      var i = (TABS.indexOf(state.tab) + (ev.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
      U.go('results', state.skill, state.task, TABS[i]);
      setTimeout(function () { $('tab-' + TABS[i]).focus(); }, 0);
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (!$('bg-list').hidden) { $('bg-list').hidden = true; $('bg-indicator').setAttribute('aria-expanded', 'false'); $('bg-indicator').focus(); }
      else if (!$('chat').hidden) window.location.hash = $('chat-close').getAttribute('href');
    });
    jobsUi();
    U.onRoute(render);
  });
})(window.BenchUI);
