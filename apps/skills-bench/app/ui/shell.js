// Skills Bench app UI, the shell: start-up, the hash router of the seven screens, and the DOM wiring of Skills,
// Results (its tabs and the inspector), History, the side chat and the Share dialog. Every string it puts in the page
// comes from a view (views-*.js) that escapes it. shell-run.js holds the runs, the terminal and Settings.
(function (U) {
  'use strict';
  var V = U.views;
  var A = U.api;
  var J = U.jobs;
  var $ = function (id) { return document.getElementById(id); };
  var TABS = ['output', 'changes', 'files', 'preview'];
  var S = U.state = { session: null, list: [], details: {}, runs: {}, skill: null, res: null, chats: {}, seq: 0, first: true, pending: false };
  var errorHtml = function (err) { return '<p class="error">' + U.esc(err && err.message ? err.message : String(err)) + '</p>'; };
  var find = function (list, f) { for (var i = 0; i < list.length; i++) if (f(list[i])) return list[i]; return null; };

  // ---- Data, cached while an experiment is not running ----
  function list() { return A.get('/api/experiments').then(function (r) { S.list = r.experiments; return S.list; }); }
  function detail(id) {
    var c = S.details[id];
    if (c && !c.running) return Promise.resolve(c);
    return A.get(A.path('experiments', id)).then(function (d) { S.details[id] = d; return d; });
  }
  function runs(id, skill, task) {
    var key = [id, skill, task].join('/');
    var d = S.details[id];
    if (S.runs[key] && d && !d.running) return Promise.resolve(S.runs[key]);
    return A.get(A.path('experiments', id, 'tasks', skill, task, 'runs')).then(function (r) { S.runs[key] = r.runs; return r.runs; });
  }
  /** GET /api/skills, kept for the page; the Skills and Run screens load it afresh. */
  function registry(fresh) {
    if (S.skills && !fresh) return Promise.resolve(S.skills);
    return A.get('/api/skills').then(function (d) { S.skills = d; return d; });
  }
  /** A task's registry facts, asked only when the registry has the task (an experiment may hold tasks it does not). */
  function taskInfo(skill, task) {
    return registry(false).then(function (d) {
      var k = find(d.skills, function (x) { return x.name === skill; });
      if (!k || !find(k.tasks, function (t) { return t.id === task; })) return null;
      return A.get(A.path('tasks', skill, task));
    }).then(null, function () { return null; });
  }
  /** Reloads the experiments for the rail: a job ended with one, or Results opened one the rail lacks. */
  U.reloadList = function () { return list().then(function () { paintRail(); }); };
  var runBase = function (r) { return ['experiments', r.exp, 'tasks', r.skill, r.task, 'runs']; };

  U.paintStatus = function () {
    $('status').innerHTML = V.statusBar({ session: S.session, settings: U.settings(), running: J.list.filter(function (j) { return j.status === 'running'; }).length });
  };
  /** The rail's experiments; the current one is the open experiment of History (given here), else that of Results. */
  function paintRail(current) {
    if (current !== undefined) S.railCur = current;
    var r = S.res || {};
    var cur = S.railCur || r.exp;
    $('rail-experiments').innerHTML = V.railExperiments({ list: S.list, current: cur, detail: cur ? S.details[cur] : null, skill: r.skill, task: r.task });
  }

  // ---- Skills ----
  function skills(args, seq) {
    $('skills-body').innerHTML = '<p class="muted">Loading the skills.</p>';
    return registry(true).then(function (data) {
      if (seq !== S.seq) return;
      if (args[0]) S.skill = args[0];
      $('skills-body').innerHTML = V.skillsScreen(data, S.skill);
    });
  }

  // ---- Results ----
  /** The experiment, skill and task of a Results route; with none, the newest readable experiment's first skill and task. */
  function resolve(args) {
    if (args.length >= 3) return Promise.resolve({ exp: args[0], skill: args[1], task: args[2], tab: TABS.indexOf(args[3]) >= 0 ? args[3] : 'output' });
    return list().then(function (l) {
      var x = find(l, function (y) { return !y.readError && y.skills.length; });
      if (!x) return null;
      return detail(x.id).then(function (d) {
        var s = U.byName(Object.keys(d.summary.skills))[0];
        var t = s ? d.summary.skills[s].tasks[0] : null;
        return t ? { exp: x.id, skill: s, task: t.task, tab: 'output' } : null;
      });
    });
  }
  function tabs(tab) {
    document.querySelectorAll('.tabs [role="tab"]').forEach(function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on) $('tab-panel').setAttribute('aria-labelledby', b.id);
    });
  }
  function results(args, seq) {
    var p = $('tab-panel');
    $('inspector').innerHTML = '';
    return resolve(args).then(function (r) {
      if (seq !== S.seq) return null;
      if (!r) {
        S.res = null;
        $('results-sub').textContent = '';
        p.innerHTML = '<p>No experiment yet. Start one from <a href="#/run">Run</a>.</p>';
        return null;
      }
      var same = S.res && S.res.exp === r.exp && S.res.skill === r.skill && S.res.task === r.task;
      r.pick = same ? S.res.pick : { changes: null, files: null };
      r.file = same ? S.res.file : null;
      S.res = r;
      tabs(r.tab);
      $('open-chat').href = U.link('chat', r.exp, r.skill, r.task);
      $('open-share').href = U.link('share', r.exp, r.skill, r.task);
      var known = find(S.list, function (x) { return x.id === r.exp; });
      return Promise.all([detail(r.exp), runs(r.exp, r.skill, r.task), taskInfo(r.skill, r.task), known ? null : list()]).then(function (got) {
        if (seq !== S.seq) return null;
        var d = got[0];
        var k = d.summary.skills[r.skill];
        r.kind = d.kind;
        r.runs = got[1];
        r.info = got[2];
        r.t = k ? find(k.tasks, function (t) { return t.task === r.task; }) : null;
        $('results-sub').innerHTML = V.resultsSub({ experiment: r.exp, kind: d.kind, skill: r.skill, task: r.task, info: r.info, adapter: d.summary.experiment.adapter });
        if (k) $('inspector').innerHTML = V.inspector({ skill: r.skill, task: r.task, k: k });
        paintRail();
        return panel();
      });
    }).then(null, function (err) { if (seq === S.seq) p.innerHTML = errorHtml(err); }).then(function () {
      // The plug-in panels follow the result painted (r.kind is set once it is), else none: no result, or an error.
      if (seq === S.seq && U.plugins) U.plugins.paintPanel(S.res && S.res.kind ? S.res : null);
    });
  }
  /** The current tab of the current Results, loading what it needs. */
  function panel() {
    var r = S.res;
    var p = $('tab-panel');
    if (r.tab === 'output') { p.innerHTML = V.output({ experiment: r.exp, kind: r.kind, skill: r.skill, task: r.task, t: r.t, runs: r.runs, info: r.info }); return null; }
    if (r.tab === 'preview') { p.innerHTML = V.preview(A.reportUrl({ experiment: r.exp, skill: r.skill, task: r.task })); return null; }
    var what = r.tab;
    var flag = what === 'changes' ? 'hasDiff' : 'hasFiles';
    if (!r.pick[what] && r.runs.length) {
      var first = find(r.runs, function (x) { return x[flag]; }) || r.runs[0];
      r.pick[what] = first.arm + '/' + first.n;
    }
    var o = { kind: r.kind, skill: r.skill, runs: r.runs, pick: r.pick[what] };
    var draw = function () { if (S.res === r && r.tab === what) p.innerHTML = what === 'changes' ? V.changes(o) : V.files(o); };
    draw();
    if (r.kind === 'pilot' || !o.pick) return null;
    var run = find(r.runs, function (x) { return x.arm + '/' + x.n === o.pick; });
    if (run && !run[flag]) {
      if (what === 'changes') o.error = 'This run kept no diff.'; else o.files = [];
      draw();
      return null;
    }
    var base = runBase(r).concat(o.pick.split('/'));
    if (what === 'changes') {
      return A.text(A.path.apply(null, base.concat(['diff']))).then(function (d) { o.diff = d; draw(); }, function (err) { o.error = err.status === 404 ? 'This run kept no diff.' : err.message; draw(); });
    }
    return A.get(A.path.apply(null, base.concat(['files']))).then(function (f) {
      o.files = f.files;
      o.file = r.file && r.file.pick === o.pick ? r.file : null;
      draw();
    }, function (err) { o.error = err.message; draw(); });
  }
  function openFile(path) {
    var r = S.res;
    var base = runBase(r).concat(r.pick.files.split('/'), ['files'], path.split('/'));
    A.text(A.path.apply(null, base)).then(function (f) { r.file = { pick: r.pick.files, path: path, text: f.text, truncated: f.truncated }; },
      function (err) { r.file = { pick: r.pick.files, path: path, text: 'Cannot be shown: ' + err.message, truncated: false }; })
      .then(function () { return panel(); }).then(function () { var b = document.querySelector('[data-file="' + CSS.escape(path) + '"]'); if (b) b.focus(); });
  }

  // ---- History ----
  function history(args, seq) {
    var body = $('history-body');
    body.innerHTML = '<p class="muted">Loading.</p>';
    var runsDir = S.session.runsDir;
    return list().then(function (l) {
      if (seq !== S.seq) return null;
      paintRail(args[0] || null);
      if (!args[0]) { body.innerHTML = V.historyList(l, runsDir); return null; }
      var id = args[0];
      var entry = find(l, function (x) { return x.id === id; });
      return detail(id).then(function (d) {
        if (seq === S.seq) paintRail(id);
        if (args[1] === 'run' && args.length === 6) {
          return runs(id, args[2], args[3]).then(function (rs) {
            var run = find(rs, function (x) { return x.arm === args[4] && String(x.n) === args[5]; });
            if (seq !== S.seq) return;
            body.innerHTML = '<p><a href="' + U.esc(U.link('history', id)) + '">Back to ' + U.esc(id) + '</a></p>' +
              (run ? V.runDetail({ experiment: id, kind: d.kind, run: run }) : errorHtml('No such run in ' + id + '.'));
          });
        }
        var all = {};
        var jobs = [];
        Object.keys(d.summary.skills).forEach(function (s) {
          d.summary.skills[s].tasks.forEach(function (t) { jobs.push(runs(id, s, t.task).then(function (rs) { all[s + '/' + t.task] = rs; })); });
        });
        return Promise.all(jobs).then(function () {
          if (seq !== S.seq) return;
          body.innerHTML = '<p><a href="#/history">All experiments</a></p>' + V.experimentRuns({ entry: entry, detail: d, runs: all, runsDir: runsDir });
        });
      });
    }).then(null, function (err) { if (seq === S.seq) body.innerHTML = errorHtml(err); });
  }

  // ---- The side chat ----
  var chatKey = function (r) { return [r.exp, r.skill, r.task].join('/'); };
  function paintChat() {
    var r = S.res;
    if (!r) return;
    $('chat-scope').textContent = r.exp + ' / ' + r.skill + ' / ' + r.task;
    $('chat-log').innerHTML = V.chatLog(S.chats[chatKey(r)] || []);
    $('chat-close').href = U.link('results', r.exp, r.skill, r.task, r.tab);
  }
  function ask(ev) {
    ev.preventDefault();
    var r = S.res;
    var q = $('chat-in').value;
    var s = U.settings();
    var lim = S.session.limits;
    if (!r || S.pending) return;
    if (!q.trim() || q.length > lim.questionMax) { $('chat-note').textContent = 'A question is 1 to ' + lim.questionMax + ' characters.'; return; }
    var log = S.chats[chatKey(r)] = S.chats[chatKey(r)] || [];
    log.push({ question: q });
    if (!s.model) { log.push({ error: 'No model is set. Set one in Settings first.' }); paintChat(); return; }
    var wait = { waiting: true };
    log.push(wait);
    $('chat-in').value = '';
    S.pending = true;
    paintChat();
    A.send('POST', '/api/chat', { experiment: r.exp, skill: r.skill, task: r.task, question: q, model: s.model, auth: s.auth })
      .then(function (a) { log[log.indexOf(wait)] = a; }, function (err) { log[log.indexOf(wait)] = { error: err.message }; })
      .then(function () { S.pending = false; paintChat(); });
  }

  // ---- Share ----
  function share(args) {
    var scope = { experiment: args[0] };
    if (args.length >= 3) { scope.skill = args[1]; scope.task = args[2]; }
    if (args.length >= 5) { scope.arm = args[3]; scope.n = args[4]; }
    var d = $('share');
    var src = A.reportUrl(scope);
    if ($('share-frame').getAttribute('src') !== src) $('share-frame').setAttribute('src', src);
    $('share-download').href = A.reportUrl(scope, true);
    $('share-scope').textContent = [scope.experiment, scope.skill, scope.task, scope.arm, scope.n].filter(Boolean).join(' / ');
    S.shareBack = scope.arm ? U.link('history', scope.experiment, 'run', scope.skill, scope.task, scope.arm, scope.n)
      : scope.skill ? U.link('results', scope.experiment, scope.skill, scope.task) : U.link('history', scope.experiment);
    if (!d.open) { try { d.showModal(); } catch (err) { d.setAttribute('open', ''); } }
  }
  /** The screen that shows under the chat or the Share dialog, and its route arguments. */
  function under(r) {
    if (r.screen === 'chat') return { screen: 'results', args: r.args };
    if (r.screen !== 'share') return r;
    if (r.args.length >= 5) return { screen: 'history', args: [r.args[0], 'run'].concat(r.args.slice(1, 5)) };
    if (r.args.length >= 3) return { screen: 'results', args: r.args.slice(0, 3) };
    return { screen: 'history', args: r.args.slice(0, 1) };
  }

  // ---- The router ----
  function show(main, screen) {
    document.querySelectorAll('main [data-screen]').forEach(function (s) { s.hidden = s.getAttribute('data-screen') !== main; });
    document.querySelectorAll('[data-nav]').forEach(function (a) { if (a.getAttribute('data-nav') === main) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('chat').hidden = screen !== 'chat';
    $('inspector').hidden = screen !== 'results';
    $('shell').classList.toggle('with-inspector', screen === 'results');
    return document.querySelector('main [data-screen="' + main + '"]');
  }
  function render(r) {
    var seq = ++S.seq;
    var u = under(r);
    if (u.screen !== 'history') S.railCur = null;
    var el = show(u.screen, r.screen);
    var d = $('share');
    if (r.screen !== 'share' && d.open) { S.closing = true; d.close(); S.closing = false; }
    var work = u.screen === 'skills' ? skills(u.args, seq)
      : u.screen === 'run' ? registry(true).then(function (data) { if (seq === S.seq) J.renderRun(u.args, data.skills); })
        : u.screen === 'results' ? results(u.args, seq)
          : u.screen === 'history' ? history(u.args, seq)
            : A.session().then(function (ses) { S.session = ses; $('recorded-model').textContent = ses.recordedModel || 'none yet'; J.showSettings(); if (U.plugins) U.plugins.showSettings(); });
    $('crumbs').textContent = [r.screen].concat(r.args).join(' / ');
    Promise.resolve(work).then(null, function (err) { var b = el.querySelector('[id$="-body"]'); if (b) b.innerHTML = errorHtml(err); }).then(function () {
      if (seq !== S.seq) return;
      if (r.screen === 'chat') paintChat();
      if (r.screen === 'share') share(r.args);
      if (u.screen !== 'results' && u.screen !== 'history') paintRail();
    });
    if (r.screen === 'share') share(r.args);
    // A tab of the same Results keeps the focus on its tab; any other route change moves it to the screen heading.
    var place = [r.screen].concat(r.screen === 'results' ? r.args.slice(0, 3) : r.args).join('/');
    var tabOnly = place === S.place && r.screen === 'results';
    S.place = place;
    if (!S.first && !tabOnly && r.screen !== 'share') U.focusHeading(r.screen === 'chat' ? $('chat') : el);
    if (!S.first && !tabOnly && r.screen !== 'chat' && r.screen !== 'share') $('main').scrollTop = 0;
    S.first = false;
  }
  function route() {
    var h = window.location.hash;
    if (h && h.indexOf('#/') !== 0) return; // a fragment such as the skip link's, not a route
    render(U.route());
  }

  function bind() {
    document.querySelector('.skip').addEventListener('click', function (ev) { ev.preventDefault(); $('main').focus(); });
    var tablist = document.querySelector('.tabs');
    tablist.addEventListener('click', function (ev) {
      var b = ev.target.closest('[role="tab"]');
      if (b && S.res) U.go('results', S.res.exp, S.res.skill, S.res.task, b.getAttribute('data-tab'));
    });
    tablist.addEventListener('keydown', function (ev) {
      if ((ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') || !S.res) return;
      ev.preventDefault();
      var i = (TABS.indexOf(S.res.tab) + (ev.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
      $('tab-' + TABS[i]).focus();
      U.go('results', S.res.exp, S.res.skill, S.res.task, TABS[i]);
    });
    $('tab-panel').addEventListener('change', function (ev) {
      var sel = ev.target.closest('[data-pick-run]');
      if (!sel || !S.res) return;
      S.res.pick[S.res.tab] = sel.value;
      Promise.resolve(panel()).then(function () { var again = $(sel.id); if (again) again.focus(); });
    });
    $('tab-panel').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-file]');
      if (b && S.res) openFile(b.getAttribute('data-file'));
    });
    $('chat-form').addEventListener('submit', ask);
    $('share').addEventListener('close', function () { if (!S.closing && U.route().screen === 'share') window.location.hash = S.shareBack || '#/history'; });
    document.querySelectorAll('[data-share-close]').forEach(function (b) { b.addEventListener('click', function () { $('share').close(); }); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (!$('bg-list').hidden) { J.closePopover(true); return; }
      if (!$('chat').hidden) window.location.hash = $('chat-close').getAttribute('href');
    });
  }

  function start() {
    U.initChrome();
    bind();
    J.bind();
    A.session().then(function (ses) {
      S.session = ses;
      $('chat-in').maxLength = ses.limits.questionMax;
      $('chat-note').textContent = 'Up to ' + ses.limits.questionMax + ' characters. Each answer may cost up to ' + U.dollars(ses.limits.chatHardStopMicros) +
        ' and is stopped after ' + ses.limits.chatTimeoutSec + ' s. Claude gets this task\'s prompt, numbers, checks, final texts and diffs, and no tools.';
      $('recorded-model').textContent = ses.recordedModel || 'none yet';
      J.bindSettings();
      if (U.plugins) U.plugins.start();
      U.paintStatus();
      J.refresh();
      list().then(function () { paintRail(); }, function () { /* the rail stays empty */ });
      window.addEventListener('hashchange', route);
      route();
    }, function (err) { $('main').innerHTML = errorHtml('The app could not start: ' + err.message); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(window.Bench = window.Bench || {});
