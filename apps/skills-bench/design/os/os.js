// Skills Bench, os direction: the window manager (full mode tiles the focused window and the two last used; compact
// shows one), the dock, the status bar with background runs as processes, the command palette (Ctrl or Cmd+K) and
// start-up. The window contents are in os-views.js.
(function (U) {
  'use strict';
  var O = U.os;
  var state = O.state;
  var $ = function (id) { return document.getElementById(id); };
  var e = U.esc;
  var WINDOWS = ['skills', 'run', 'results', 'history', 'settings'];

  function jobLine(j) { return j.id + ' ' + j.plan.skill + ' ' + j.finished + '/' + j.total + (j.done ? ' done' : j.background ? ' bg' : ' running') + ' ' + U.usd(j.spent); }
  O.logUi = function () {
    var j = state.job;
    $('send-bg').hidden = !j || j.background || j.done;
    if (!j) return;
    $('log-status').textContent = jobLine(j);
    var out = $('log-out');
    out.textContent = j.background && !j.done ? 'Process ' + j.id + ' runs in the background. See the status bar.' : j.lines.join('\n');
    out.scrollTop = out.scrollHeight;
  };
  function procList() {
    $('proc-list').innerHTML = '<h3 style="margin-top:0">Processes <span class="tag">sample</span></h3>' + U.backgroundJobs().map(function (j) {
      return '<div class="proc"><div class="mono" data-pl="' + e(j.id) + '">' + e(jobLine(j)) + '</div><div class="meter"><span data-pm="' + e(j.id) + '" style="width:' + Math.round(U.progress(j) * 100) + '%"></span></div>' +
        '<button type="button" class="btn small" data-fg="' + e(j.id) + '">Show log</button> <a class="btn small hot" data-close-proc href="' + U.link('results', j.plan.skill, U.taskWithDiff(j.plan.skill)) + '">Results</a></div>';
    }).join('');
  }
  O.procUi = function () {
    var bg = U.backgroundJobs();
    $('bg-indicator').hidden = !bg.length;
    var running = bg.filter(function (j) { return !j.done; }).length;
    $('bg-count').textContent = bg.length + (bg.length === 1 ? ' process' : ' processes') + (running ? ', ' + running + ' running' : ', done');
    U.jobs().forEach(function (j) {
      document.querySelectorAll('[data-pl="' + j.id + '"]').forEach(function (n) { n.textContent = jobLine(j); });
      document.querySelectorAll('[data-pm="' + j.id + '"]').forEach(function (n) { n.style.width = Math.round(U.progress(j) * 100) + '%'; });
    });
  };
  function closeProc() { $('proc-list').hidden = true; $('bg-indicator').setAttribute('aria-expanded', 'false'); }

  /** Places the windows: the focused one, then up to two more in full mode; compact shows the focused one only. */
  function tile() {
    var shown = state.open.slice(0, 3);
    WINDOWS.forEach(function (w) {
      var el = document.querySelector('.win[data-screen="' + w + '"]');
      var i = shown.indexOf(w);
      el.hidden = i < 0;
      el.classList.toggle('focused', i === 0);
      el.classList.toggle('slot-1', i === 1);
      el.classList.toggle('slot-2', i === 2);
    });
    $('desktop').classList.toggle('solo', shown.length === 1);
    $('desktop').classList.toggle('duo', shown.length === 2);
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      var w = a.getAttribute('data-nav');
      if (w === shown[0]) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      a.classList.toggle('open', state.open.indexOf(w) >= 0);
    });
  }
  function focusWindow(w) {
    state.open = [w].concat(state.open.filter(function (x) { return x !== w; }));
    tile();
  }
  function goWindow(w) { U.go.apply(null, [w].concat(state.args[w] || [])); }

  function render(r) {
    var d = $('share');
    var main = r.screen;
    if (r.screen === 'skills') O.skills(r.args);
    else if (r.screen === 'run') O.run(r.args);
    else if (r.screen === 'results') O.results(r.args);
    else if (r.screen === 'history') O.history(r.args);
    else if (r.screen === 'chat') { O.chat(r.args); main = 'results'; }
    else if (r.screen === 'share') {
      var scoped = r.args.length > 0;
      if (scoped) O.results(r.args); else O.history([]);
      main = scoped ? 'results' : 'history';
      var back = scoped ? U.link('results', state.skill, state.task) : U.link('history');
      U.openShare(d, scoped ? { skill: state.skill, task: state.task } : {}, function () { if (U.route().screen === 'share') window.location.hash = back; });
    }
    if (r.screen !== 'share' && d.open) d.close();
    if (WINDOWS.indexOf(r.screen) >= 0) state.args[r.screen] = r.args;
    if (main === 'results' && r.screen !== 'results') state.args.results = [state.skill, state.task];
    $('chat').hidden = r.screen !== 'chat';
    focusWindow(main);
    if (!state.first && r.screen !== 'share') U.focusHeading(r.screen === 'chat' ? $('chat') : document.querySelector('.win[data-screen="' + main + '"]'));
    state.first = false;
  }

  // ---- The command palette ----
  var commands = [];
  var active = 0;
  function allCommands() {
    var list = WINDOWS.map(function (w, i) { return { label: 'Open ' + w, hint: String(i + 1), run: function () { goWindow(w); } }; });
    U.skillNames().forEach(function (s) {
      list.push({ label: 'Run ' + s, hint: 'run', run: function () { U.go('run', s); } });
      U.tasksOf(s).forEach(function (t) { list.push({ label: 'Results ' + s + '/' + t.task, hint: t.difficulty, run: function () { U.go('results', s, t.task); } }); });
    });
    list.push({ label: 'Chat about the open result', hint: 'chat', run: function () { U.go('chat', state.skill, state.task); } });
    list.push({ label: 'Share the open result', hint: 'share', run: function () { U.go('share', state.skill, state.task); } });
    list.push({ label: 'Share the whole experiment', hint: 'share', run: function () { U.go('share'); } });
    list.push({ label: 'Switch the theme', hint: 'theme', run: function () { U.setTheme(U.theme() === 'dark' ? 'light' : 'dark'); } });
    list.push({ label: 'Switch the window mode', hint: 'window', run: function () { U.setWindowMode(U.windowMode() === 'compact' ? 'full' : 'compact'); } });
    return list;
  }
  function paletteList() {
    var q = $('palette-in').value.trim().toLowerCase();
    commands = allCommands().filter(function (c) { return !q || c.label.toLowerCase().indexOf(q) >= 0; });
    active = Math.min(active, Math.max(0, commands.length - 1));
    $('palette-list').innerHTML = commands.map(function (c, i) {
      return '<li role="option" id="pc-' + i + '" data-i="' + i + '" aria-selected="' + (i === active) + '"><span>' + e(c.label) + '</span><span class="soft">' + e(c.hint) + '</span></li>';
    }).join('') || '<li role="option" aria-disabled="true" aria-selected="false">No command matches.</li>';
    $('palette-in').setAttribute('aria-activedescendant', commands.length ? 'pc-' + active : '');
    var cur = $('pc-' + active);
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }
  function openPalette() {
    var p = $('palette');
    if (p.open) return;
    $('palette-in').value = '';
    active = 0;
    paletteList();
    if (p.showModal) p.showModal(); else p.setAttribute('open', '');
    $('palette-in').focus();
  }
  function runCommand(i) {
    var c = commands[i];
    $('palette').close();
    if (c) c.run();
  }

  document.addEventListener('DOMContentLoaded', function () {
    state.skill = U.skillNames()[0];
    U.initChrome();
    U.bindSettings($('settings-form'));
    var x = U.experiment();
    $('recorded-model').textContent = x.model;
    $('sb-round').textContent = 'round ' + x.id + ' | ' + x.model + ' | ' + x.auth + ' | spent ' + U.dollars(x.spentMicros) + ' / ' + U.dollars(x.capMicros);
    U.onJobs(function (job, what) {
      if (job === state.job && what !== 'tick') O.logUi();
      if (job === state.job && what === 'tick') $('log-status').textContent = jobLine(job);
      O.procUi();
      if (what !== 'tick' && what !== 'line' && !$('proc-list').hidden) procList();
    });
    $('send-bg').addEventListener('click', function () { if (!state.job) return; U.toBackground(state.job); O.logUi(); O.procUi(); $('bg-indicator').focus(); });
    $('bg-indicator').addEventListener('click', function () {
      var open = $('proc-list').hidden;
      $('proc-list').hidden = !open;
      this.setAttribute('aria-expanded', String(open));
      if (open) procList();
    });
    $('proc-list').addEventListener('click', function (ev) {
      var fg = ev.target.closest('[data-fg]');
      if (fg) { var j = U.jobs().filter(function (y) { return y.id === fg.getAttribute('data-fg'); })[0]; U.toForeground(j); state.job = j; O.logUi(); goWindow('run'); }
      if (fg || ev.target.closest('[data-close-proc]')) closeProc();
    });
    $('desktop').addEventListener('click', function (ev) {
      var close = ev.target.closest('[data-close-win]');
      if (close) {
        var w = close.getAttribute('data-close-win');
        state.open = state.open.filter(function (y) { return y !== w; });
        if (state.open.length) goWindow(state.open[0]); else U.go('skills');
        tile();
        return;
      }
      var barEl = ev.target.closest('.win-bar');
      var win = barEl && barEl.parentElement;
      if (win && win.classList.contains('win') && !win.classList.contains('focused') && !win.classList.contains('float') && !ev.target.closest('a, button')) goWindow(win.getAttribute('data-screen'));
    });
    document.querySelector('.views').addEventListener('click', function (ev) {
      var b = ev.target.closest('[role="tab"]');
      if (b) U.go('results', state.skill, state.task, b.getAttribute('data-tab'));
    });
    document.querySelector('.views').addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      var i = (O.TABS.indexOf(state.tab) + (ev.key === 'ArrowRight' ? 1 : O.TABS.length - 1)) % O.TABS.length;
      U.go('results', state.skill, state.task, O.TABS[i]);
      setTimeout(function () { $('tab-' + O.TABS[i]).focus(); }, 0);
    });
    $('palette-btn').addEventListener('click', openPalette);
    $('palette-in').addEventListener('input', function () { active = 0; paletteList(); });
    $('palette-in').addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (commands.length) active = (active + (ev.key === 'ArrowDown' ? 1 : commands.length - 1)) % commands.length;
        paletteList();
      } else if (ev.key === 'Enter') { ev.preventDefault(); runCommand(active); }
    });
    $('palette-list').addEventListener('click', function (ev) {
      var li = ev.target.closest('[data-i]');
      if (li) runCommand(Number(li.getAttribute('data-i')));
    });
    document.addEventListener('keydown', function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'K')) { ev.preventDefault(); if ($('palette').open) $('palette').close(); else openPalette(); return; }
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
      if (!typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey && /^[1-5]$/.test(ev.key) && !$('palette').open && !$('share').open) { goWindow(WINDOWS[Number(ev.key) - 1]); return; }
      if (ev.key !== 'Escape') return;
      if (!$('proc-list').hidden) { closeProc(); $('bg-indicator').focus(); }
      else if (!$('chat').hidden) window.location.hash = $('chat-close').getAttribute('href');
    });
    O.procUi();
    U.onRoute(render);
  });
})(window.BenchUI);
