// Skills Bench design prototypes: what every direction needs at run time. The hash router of the seven screens, the
// theme (prefers-color-scheme until a manual light or dark choice, kept in localStorage), the window mode (compact or
// full) and a guarded Fullscreen API call, the settings, a Blob download, and the background-run simulation: a
// deterministic replay of the pilot's runs, timed by their measured seconds, under the engine's start rule, printing
// the engine's own line formats (engine/experiment.mjs). The replay is sample output, never a real run.
(function (U) {
  'use strict';
  U.SCREENS = ['skills', 'run', 'results', 'history', 'settings', 'chat', 'share'];

  // Storage that never throws: a file:// page or a private window can refuse localStorage.
  var memory = {};
  U.store = {
    get: function (k) { try { var v = window.localStorage.getItem(k); return v === null ? (memory[k] || null) : v; } catch (e) { return memory[k] || null; } },
    set: function (k, v) { memory[k] = v; try { window.localStorage.setItem(k, v); } catch (e) { /* kept in memory only */ } },
  };

  // Router: #/<screen>/<arg>/<arg>; anything else is the Skills screen.
  U.route = function () {
    var parts = (window.location.hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    var screen = U.SCREENS.indexOf(parts[0]) >= 0 ? parts[0] : 'skills';
    return { screen: screen, args: U.SCREENS.indexOf(parts[0]) >= 0 ? parts.slice(1) : [] };
  };
  U.link = function () { return '#/' + Array.prototype.slice.call(arguments).filter(function (a) { return a !== undefined && a !== null; }).map(encodeURIComponent).join('/'); };
  U.go = function () { window.location.hash = U.link.apply(null, arguments); };
  U.onRoute = function (fn) {
    window.addEventListener('hashchange', function () { fn(U.route()); });
    fn(U.route());
  };

  var root = function () { return document.documentElement; };
  var pressAll = function (action, pressed) {
    document.querySelectorAll('[data-action="' + action + '"]').forEach(function (b) { b.setAttribute('aria-pressed', String(pressed)); });
  };
  U.reducedMotion = function () { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); };

  // Theme: the system's until the person picks one.
  var dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  U.theme = function () { return U.store.get('skills-bench-theme') || (dark && dark.matches ? 'dark' : 'light'); };
  U.applyTheme = function () { root().setAttribute('data-theme', U.theme()); pressAll('theme', U.theme() === 'dark'); };
  U.setTheme = function (t) { U.store.set('skills-bench-theme', t); U.applyTheme(); };

  // Window mode: compact or full; each direction lays the two out its own way.
  U.windowMode = function () { return U.store.get('skills-bench-window') === 'compact' ? 'compact' : 'full'; };
  U.applyWindowMode = function () { root().setAttribute('data-window', U.windowMode()); pressAll('window-mode', U.windowMode() === 'compact'); };
  U.setWindowMode = function (m) { U.store.set('skills-bench-window', m); U.applyWindowMode(); };

  /** Asks the browser for full screen; refused or missing, nothing happens. */
  U.fullscreen = function () {
    var el = root();
    try {
      if (document.fullscreenElement && document.exitFullscreen) { var e = document.exitFullscreen(); if (e && e.catch) e.catch(function () {}); return; }
      if (el.requestFullscreen) { var p = el.requestFullscreen(); if (p && p.catch) p.catch(function () {}); }
    } catch (err) { /* no full screen here */ }
  };

  /** Binds every theme, window-mode and full-screen button on the page. */
  U.initChrome = function () {
    U.applyTheme();
    U.applyWindowMode();
    if (dark && dark.addEventListener) dark.addEventListener('change', U.applyTheme);
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-action]');
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'theme') U.setTheme(U.theme() === 'dark' ? 'light' : 'dark');
      else if (a === 'window-mode') U.setWindowMode(U.windowMode() === 'compact' ? 'full' : 'compact');
      else if (a === 'fullscreen') U.fullscreen();
    });
  };

  /** Moves focus to a screen's heading after a route change, so a keyboard or screen reader follows the click. */
  U.focusHeading = function (el) {
    var h = el && el.querySelector('h1, h2');
    if (!h) return;
    h.setAttribute('tabindex', '-1');
    try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); }
  };

  // Settings. The API key is never stored: the field is empty on every load.
  U.settings = function () {
    var s = {};
    try { s = JSON.parse(U.store.get('skills-bench-settings') || '{}') || {}; } catch (e) { s = {}; }
    return { auth: s.auth === 'api-key' ? 'api-key' : 'login', model: typeof s.model === 'string' ? s.model : '', capUsd: typeof s.capUsd === 'string' ? s.capUsd : '15' };
  };
  U.saveSettings = function (patch) {
    var s = U.settings();
    Object.keys(patch).forEach(function (k) { if (k === 'auth' || k === 'model' || k === 'capUsd') s[k] = patch[k]; });
    U.store.set('skills-bench-settings', JSON.stringify(s));
    return s;
  };

  /** Saves a text as a file through a Blob URL, revoked once the click has started the download. */
  U.download = function (name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type || 'text/html' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  };

  // ---- The background-run simulation ----
  var SPEED = 2; // pilot seconds per 50 ms tick
  var jobs = [];
  var listeners = [];
  U.jobs = function () { return jobs.slice(); };
  U.onJobs = function (fn) { listeners.push(fn); };
  var emit = function (job, what) { listeners.forEach(function (fn) { fn(job, what); }); };

  /** The plan of a sample run: pairs in a fixed order (task, then n; with before without), the estimate, a refusal. */
  U.planRun = function (o) {
    var pairs = [];
    var estimate = 0;
    o.tasks.forEach(function (id) {
      var t = U.task(o.skill, id);
      for (var n = 1; n <= o.n; n++) {
        var runs = U.ARMS.map(function (arm) { return U.runsOf(o.skill, id, arm)[n - 1]; });
        pairs.push({ task: id, n: n, hardStop: U.hardStopOf(o.skill, id), runs: runs });
        estimate += 2 * U.priceOf(t.difficulty);
      }
    });
    var refused = o.capMicros === null ? 'run needs --max-usd <cap in US dollars>: an experiment never starts without a cap'
      : estimate > o.capMicros ? 'the estimate ' + U.usd(estimate) + ' passes the cap ' + U.usd(o.capMicros) : null;
    return { skill: o.skill, tasks: o.tasks.slice(), n: o.n, capMicros: o.capMicros, auth: o.auth, pairs: pairs, runs: 2 * pairs.length, estimate: estimate, refused: refused };
  };

  U.startRun = function (plan) {
    var x = U.experiment();
    var job = {
      id: 'sample-' + (jobs.length + 1), plan: plan, lines: [], clock: 0, spent: 0, running: [], queue: plan.pairs.slice(),
      made: {}, skipped: {}, finished: 0, total: plan.runs, done: false, background: false,
    };
    plan.tasks.forEach(function (t) { job.made[t] = 0; });
    var isolation = plan.auth === 'api-key' ? 'empty-home' : 'real-home';
    var out = function (line) { job.lines.push(line); emit(job, 'line'); };
    out('Experiment ' + job.id + ' in <runs>/' + job.id + ': ' + plan.runs + ' runs in ' + plan.pairs.length + ' pairs, estimate ' + U.usd(plan.estimate) +
      ', cap ' + U.usd(plan.capMicros) + ', seed n/a, ' + x.parallel + ' at a time, auth ' + plan.auth + ' (' + isolation + '), adapter ' + x.adapterVersion);
    var finish = function (r) {
      job.spent += r.chargedMicros;
      job.made[r.task] += 1;
      job.finished += 1;
      var grade = r.grade ? 'grade ' + (r.grade.pass ? 'pass' : 'fail') + ', score ' + r.grade.score : 'no grade (' + r.gradeError + ')';
      out(r.skill + '/' + r.task + ' ' + r.arm + ' ' + r.n + ': ' + (r.finished ? 'finished' : 'did not finish') + ', charged ' + U.usd(r.chargedMicros) + ', ' + grade);
      if (r.costMicros !== null && r.hardStopMicros !== null && r.costMicros > r.hardStopMicros) out('  note: it cost ' + U.usd(r.costMicros) + ', above its hard stop ' + U.usd(r.hardStopMicros));
    };
    var end = function () {
      job.done = true;
      clearInterval(job.timer);
      out('Spent ' + U.usd(job.spent) + ' of the ' + U.usd(plan.capMicros) + ' cap' + (job.spent > plan.capMicros ? ' (over the cap: claude checks the hard stop after a call)' : '') + '.');
      plan.tasks.forEach(function (t) {
        var planned = 2 * plan.n;
        var made = job.made[t];
        var status = made === planned ? 'done' : made === 0 ? 'not run (cap)' : 'partial';
        out(plan.skill + '/' + t + ': ' + status + ', ' + made + ' of ' + planned + ' runs');
      });
      out('Next: node apps/skills-bench/engine.mjs report <runs>/' + job.id);
      emit(job, 'done');
    };
    var step = function () {
      job.clock += SPEED;
      job.running = job.running.filter(function (e) { if (e.end <= job.clock) { finish(e.run); return false; } return true; });
      while (job.queue.length && job.running.length + 2 <= x.parallel) {
        var pair = job.queue[0];
        var inFlight = job.running.reduce(function (a, e) { return a + e.hardStop; }, 0);
        if (job.spent + inFlight + 2 * pair.hardStop <= plan.capMicros) {
          pair.runs.forEach(function (r) { job.running.push({ run: r, end: job.clock + Math.max(1, r.seconds || 1), hardStop: pair.hardStop }); });
          job.queue.shift();
        } else if (!job.running.length) {
          if (!job.skipped[pair.task]) out(plan.skill + '/' + pair.task + ': not run: the cap does not fit the next pair (it needs ' + U.usd(job.spent + 2 * pair.hardStop) + ' of the ' + U.usd(plan.capMicros) + ' cap)');
          job.skipped[pair.task] = true;
          job.queue.shift();
        } else break;
      }
      emit(job, 'tick');
      if (!job.queue.length && !job.running.length) end();
    };
    jobs.push(job);
    emit(job, 'start');
    job.timer = setInterval(step, 50);
    return job;
  };
  U.toBackground = function (job) { job.background = true; emit(job, 'background'); };
  U.toForeground = function (job) { job.background = false; emit(job, 'foreground'); };
  U.backgroundJobs = function () { return jobs.filter(function (j) { return j.background; }); };
  /** Share of the job's runs that ended, 0 to 1. */
  U.progress = function (job) { return job.done || !job.total ? 1 : job.finished / job.total; };
})(window.BenchUI = window.BenchUI || {});
