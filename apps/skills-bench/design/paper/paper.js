// Skills Bench, paper direction: the masthead, the log drawer, background entries, the router and start-up. The
// screens are in paper-views.js.
(function (U) {
  'use strict';
  var P = U.paper;
  var state = P.state;
  var $ = function (id) { return document.getElementById(id); };
  var e = U.esc;

  P.openLog = function (open) {
    $('log-out').hidden = !open;
    $('drawer-toggle').setAttribute('aria-expanded', String(open));
    $('drawer-toggle').textContent = open ? 'Close the log' : 'Open the log';
  };
  function jobLine(j) {
    return e(j.id) + ', ' + e(j.plan.skill) + ': ' + j.finished + ' of ' + j.total + ' runs' + (j.done ? ', finished' : '') + ', ' + U.usd(j.spent) + ' spent';
  }
  P.logUi = function () {
    var j = state.job;
    $('send-bg').hidden = !j || j.background || j.done;
    if (!j) return;
    $('log-status').innerHTML = jobLine(j) + (j.background ? ', in the background' : '');
    var out = $('log-out');
    out.textContent = j.background && !j.done ? 'This experiment goes on in the background. Its note is at the top of the page.' : j.lines.join('\n');
    out.scrollTop = out.scrollHeight;
  };
  function note() {
    $('bg-note').innerHTML = '<h3 style="margin-top:0">In the background <span class="sample">sample</span></h3>' + U.backgroundJobs().map(function (j) {
      return '<p><span data-jl="' + e(j.id) + '">' + jobLine(j) + '</span></p><div class="progress"><span data-jp="' + e(j.id) + '" style="width:' + Math.round(U.progress(j) * 100) + '%"></span></div>' +
        '<p><button type="button" class="text-btn" data-fg="' + e(j.id) + '">Back to the log</button><a class="text-btn strong" data-close-note href="' + U.link('results', j.plan.skill, U.taskWithDiff(j.plan.skill)) + '">Read the results</a></p>';
    }).join('');
  }
  P.jobsUi = function () {
    var bg = U.backgroundJobs();
    $('bg-indicator').hidden = !bg.length;
    var running = bg.filter(function (j) { return !j.done; }).length;
    $('bg-count').textContent = bg.length + (bg.length === 1 ? ' entry' : ' entries') + ' in the background' + (running ? '' : ', finished');
    var live = $('run-live');
    if (live && state.job && !live.querySelector('[data-jl]')) live.innerHTML = '<p class="aside"><span class="sample">sample</span> <span data-jl="' + e(state.job.id) + '">' + jobLine(state.job) + '</span></p><div class="progress"><span data-jp="' + e(state.job.id) + '"></span></div>';
    U.jobs().forEach(function (j) {
      document.querySelectorAll('[data-jl="' + j.id + '"]').forEach(function (n) { n.innerHTML = jobLine(j); });
      document.querySelectorAll('[data-jp="' + j.id + '"]').forEach(function (n) { n.style.width = Math.round(U.progress(j) * 100) + '%'; });
    });
    colophon();
  };
  function meta() {
    var x = U.experiment();
    var m = U.meta();
    var row = function (k, v) { return '<dt>' + e(k) + '</dt><dd>' + v + '</dd>'; };
    $('meta-body').innerHTML = row('round', '<span class="mono">' + e(x.id) + '</span>, ' + e(m.idKind)) + row('model', '<span class="mono">' + e(x.model) + '</span>') +
      row('adapter', e(x.adapter) + ' ' + e(x.adapterVersion)) + row('auth', e(x.auth)) + row('runs per arm', String(x.n)) +
      row('spent', U.dollars(x.spentMicros) + ' of ' + U.dollars(x.capMicros) + '. ' + e(m.spent.charAt(0).toUpperCase() + m.spent.slice(1)) + '.') +
      row('isolation, seed', 'not recorded by the pilot') + row('controls', 'left out: with and without only');
  }
  function colophon() {
    var x = U.experiment();
    $('colophon').textContent = 'Every number on these pages is measured in the pilot round ' + x.id + ' (model ' + x.model + ', auth ' + x.auth + ', spent ' + U.dollars(x.spentMicros) + ' of ' + U.dollars(x.capMicros) +
      '). What is not measured is marked sample.';
  }
  function closeNote() { $('bg-note').hidden = true; $('bg-indicator').setAttribute('aria-expanded', 'false'); }

  function show(name) {
    var main = name === 'chat' || name === 'share' ? (state.shareBase || 'results') : name;
    document.querySelectorAll('main [data-screen]').forEach(function (s) { s.hidden = s.getAttribute('data-screen') !== main; });
    $('chat').hidden = name !== 'chat';
    $('meta').hidden = name === 'chat';
    if (name !== 'run') P.openLog(false);
    document.querySelectorAll('[data-nav]').forEach(function (a) { if (a.getAttribute('data-nav') === main) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    return document.querySelector('main [data-screen="' + main + '"]');
  }

  function render(r) {
    var d = $('share');
    state.shareBase = null;
    if (r.screen === 'skills') P.skills(r.args);
    else if (r.screen === 'run') P.run(r.args);
    else if (r.screen === 'results') P.results(r.args);
    else if (r.screen === 'history') P.history(r.args);
    else if (r.screen === 'settings') { /* the form is bound once at start-up */ }
    else if (r.screen === 'chat') P.chat(r.args);
    else if (r.screen === 'share') {
      var scoped = r.args.length > 0;
      if (scoped) P.results(r.args); else { P.history([]); state.shareBase = 'history'; }
      var back = scoped ? U.link('results', state.skill, state.task) : U.link('history');
      U.openShare(d, scoped ? { skill: state.skill, task: state.task } : {}, function () { if (U.route().screen === 'share') window.location.hash = back; });
    }
    if (r.screen !== 'share' && d.open) d.close();
    var el = show(r.screen);
    if (!state.first && r.screen !== 'share' && r.screen !== 'chat') window.scrollTo(0, 0);
    if (!state.first && r.screen !== 'share') U.focusHeading(r.screen === 'chat' ? $('chat') : el);
    state.first = false;
  }

  document.addEventListener('DOMContentLoaded', function () {
    state.skill = U.skillNames()[0];
    U.initChrome();
    U.bindSettings($('settings-form'));
    $('recorded-model').textContent = U.experiment().model;
    meta();
    U.onJobs(function (job, what) {
      if (job === state.job && what !== 'tick') P.logUi();
      if (job === state.job && what === 'tick') $('log-status').innerHTML = jobLine(job) + (job.background ? ', in the background' : '');
      P.jobsUi();
      if (what !== 'tick' && what !== 'line' && !$('bg-note').hidden) note();
    });
    $('drawer-toggle').addEventListener('click', function () { P.openLog($('log-out').hidden); });
    $('send-bg').addEventListener('click', function () {
      if (!state.job) return;
      U.toBackground(state.job);
      P.openLog(false);
      P.logUi();
      P.jobsUi();
      $('bg-indicator').focus();
    });
    $('bg-indicator').addEventListener('click', function () {
      var open = $('bg-note').hidden;
      $('bg-note').hidden = !open;
      this.setAttribute('aria-expanded', String(open));
      if (open) note();
    });
    $('bg-note').addEventListener('click', function (ev) {
      var fg = ev.target.closest('[data-fg]');
      if (fg) { var j = U.jobs().filter(function (x) { return x.id === fg.getAttribute('data-fg'); })[0]; U.toForeground(j); state.job = j; P.logUi(); P.openLog(true); }
      if (fg || ev.target.closest('[data-close-note]')) closeNote();
    });
    document.querySelector('.views').addEventListener('click', function (ev) {
      var b = ev.target.closest('[role="tab"]');
      if (b) U.go('results', state.skill, state.task, b.getAttribute('data-tab'));
    });
    document.querySelector('.views').addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      var i = (P.TABS.indexOf(state.tab) + (ev.key === 'ArrowRight' ? 1 : P.TABS.length - 1)) % P.TABS.length;
      U.go('results', state.skill, state.task, P.TABS[i]);
      setTimeout(function () { $('tab-' + P.TABS[i]).focus(); }, 0);
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (!$('bg-note').hidden) { closeNote(); $('bg-indicator').focus(); }
      else if (!$('chat').hidden) window.location.hash = $('chat-close').getAttribute('href');
    });
    P.jobsUi();
    U.onRoute(render);
  });
})(window.BenchUI);
