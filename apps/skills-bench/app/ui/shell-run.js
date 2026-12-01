// Skills Bench app UI, the shell's half for runs: the Run form (the estimate from POST /api/plan, Start through
// POST /api/jobs), the terminal that follows a job's lines over EventSource, Stop and Send to background, the jobs
// indicator (GET /api/jobs every 2 s while any job runs) and the Settings form. shell.js holds the router and screens.
(function (U) {
  'use strict';
  var V = U.views;
  var A = U.api;
  var $ = function (id) { return document.getElementById(id); };
  var J = U.jobs = { list: [], following: null, stream: null, timer: null };

  function jobOf(id) { for (var i = 0; i < J.list.length; i++) if (J.list[i].id === id) return J.list[i]; return null; }
  var running = function () { return J.list.filter(function (j) { return j.status === 'running'; }); };

  // ---- The terminal ----
  function termButtons() {
    var j = J.following ? jobOf(J.following) : null;
    var live = !!(j && j.status === 'running');
    $('term-stop').hidden = !live;
    $('send-bg').hidden = !live;
  }
  function termLine(text) {
    var out = $('term-out');
    out.appendChild(document.createTextNode(text + '\n'));
    out.scrollTop = out.scrollHeight;
  }
  /** Shows a job in the terminal: the stream replays its kept lines, so the terminal is cleared on every (re)open. */
  J.follow = function (id) {
    if (J.stream) J.stream.close();
    J.following = id;
    var out = $('term-out');
    out.textContent = '';
    $('term-job').textContent = 'job ' + id.slice(0, 8);
    J.stream = A.follow(id, {
      open: function () { out.textContent = ''; },
      line: function (l) { termLine(l.text); },
      end: function (d) {
        J.stream = null;
        termLine('[job ' + d.status + (d.exit === null ? '' : ', exit ' + d.exit) + (d.experimentId ? ', experiment ' + d.experimentId : '') + ']');
        J.refresh();
      },
      error: function () { termLine('[the connection to the job closed]'); },
    });
    termButtons();
    J.refresh();
  };
  J.toBackground = function () {
    var id = J.following;
    if (!id) return;
    if (J.stream) J.stream.close();
    J.stream = null;
    J.following = null;
    $('term-out').textContent = 'Job ' + id.slice(0, 8) + ' runs in the background. Open it again from the jobs button at the top or from the rail.';
    $('term-job').textContent = '';
    termButtons();
    J.refresh().then(function () { var b = $('bg-indicator'); if (!b.hidden) b.focus(); });
  };
  J.stop = function () {
    var id = J.following;
    if (!id) return;
    A.send('POST', A.path('jobs', id, 'stop'), {}).then(function () { termLine('[stop sent: the engine records the running runs as aborted]'); J.refresh(); },
      function (err) { termLine('[stop refused: ' + err.message + ']'); });
  };

  // ---- The jobs list, the indicator and its popover ----
  function popoverOpen() { return !$('bg-list').hidden; }
  J.closePopover = function (focus) {
    $('bg-list').hidden = true;
    $('bg-indicator').setAttribute('aria-expanded', 'false');
    if (focus) $('bg-indicator').focus();
  };
  function paint() {
    var n = running().length;
    var ind = $('bg-indicator');
    ind.hidden = !J.list.length;
    ind.classList.toggle('live', n > 0);
    $('bg-count').textContent = n ? n + ' running job' + (n === 1 ? '' : 's') : 'Jobs, none running';
    $('rail-jobs').innerHTML = V.railJobs(J.list.slice().reverse());
    if (popoverOpen()) $('bg-list').innerHTML = V.jobsPopover(J.list.slice().reverse());
    termButtons();
    if (U.paintStatus) U.paintStatus();
  }
  /** GET /api/jobs; polls every 2 s while any job runs. */
  J.refresh = function () {
    return A.get('/api/jobs').then(function (list) {
      var before = J.list;
      J.list = list;
      // A job that ended, or wrote an experiment the rail does not list yet: the rail's experiments are reloaded.
      var listed = function (id) { return U.state.list.some(function (x) { return x.id === id; }); };
      var ended = function (j) { return before.some(function (b) { return b.id === j.id && b.status === 'running'; }) && j.status !== 'running'; };
      if (U.reloadList && list.some(function (j) { return j.experimentId && (ended(j) || !listed(j.experimentId)); })) U.reloadList();
      paint();
      clearTimeout(J.timer);
      J.timer = running().length ? setTimeout(J.refresh, 2000) : null;
    }, function () { /* the next refresh tries again */ });
  };

  // ---- The Run screen ----
  /** The Run screen: a skill picker without a skill, else that skill's form. */
  J.renderRun = function (args, skills) {
    var body = $('run-body');
    var k = null;
    skills.forEach(function (x) { if (x.name === args[0]) k = x; });
    if (!k) {
      body.innerHTML = (args[0] ? '<p class="error">' + U.esc('No skill ' + args[0] + ' in the registry.') + '</p>' : '') + V.runChooser(skills);
      return;
    }
    var s = U.settings();
    var lim = U.state.session.limits;
    body.innerHTML = V.runForm({ skill: k, skills: skills, capUsd: s.capUsd, model: s.model, auth: s.auth, nMin: lim.nMin, nMax: lim.nMax });
    bindRunForm($('run-form'), k.name, lim);
  };

  function bindRunForm(form, skill, lim) {
    var out = form.querySelector('[data-estimate]');
    var start = form.querySelector('[data-start]');
    var seq = 0;
    var timer = null;
    var say = function (text, refused) { out.textContent = text; out.setAttribute('data-refused', String(refused)); };
    var read = function () {
      var tasks = Array.prototype.map.call(form.querySelectorAll('input[name="task"]:checked'), function (i) { return i.value; });
      var nText = form.elements.n.value;
      var n = /^\d{1,2}$/.test(nText) ? Number(nText) : NaN;
      return { skill: skill, tasks: tasks, n: n, capUsd: form.elements.cap.value };
    };
    var why = function (b) {
      if (!b.tasks.length) return 'Pick at least one task.';
      if (!(b.n >= lim.nMin && b.n <= lim.nMax)) return 'Runs per task must be a whole number from ' + lim.nMin + ' to ' + lim.nMax + '.';
      if (!U.parseUsdMicros(b.capUsd)) return 'The cap must be US dollars above 0 with at most 6 decimals, such as 15 or 0.35.';
      return null;
    };
    var update = function () {
      var b = read();
      var mine = ++seq;
      start.disabled = true;
      var bad = why(b);
      if (bad) { say(bad, true); return; }
      say('Working out the estimate.', false);
      A.send('POST', '/api/plan', b).then(function (p) {
        if (mine !== seq) return;
        say(V.planLine(p), !!p.refused);
        start.disabled = !!p.refused;
      }, function (err) {
        if (mine !== seq) return;
        say('Refused: ' + err.message + '.', true);
      });
    };
    var later = function () { clearTimeout(timer); timer = setTimeout(update, 200); };
    form.addEventListener('input', later);
    form.addEventListener('change', later);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var b = read();
      var s = U.settings();
      if (why(b) || start.disabled) return;
      if (!s.model) { say('Start refused: no model is set. Set one in Settings first.', true); return; }
      b.model = s.model;
      b.auth = s.auth;
      start.disabled = true;
      A.send('POST', '/api/jobs', b).then(function (r) {
        say('Started job ' + r.id.slice(0, 8) + '. Its lines are in the terminal below.', false);
        J.follow(r.id);
        start.disabled = false;
        $('send-bg').focus();
      }, function (err) { say('Start refused: ' + err.message + '.', true); start.disabled = false; });
    });
    update();
  }

  // ---- Settings ----
  /** Binds the Settings form once: the auth toggle, the key (sent, never kept), the model and the cap. */
  J.bindSettings = function () {
    var toggle = $('auth-toggle');
    var cap = $('cap');
    var model = $('model');
    var key = $('api-key');
    var keyState = function (msg) {
      var ses = U.state.session;
      $('key-state').textContent = (msg ? msg + ' ' : '') + (ses && ses.apiKeySet ? 'A key is set for this session.' : 'No key is set for this session.') +
        (ses && ses.env.apiKey ? ' The app was also started with ANTHROPIC_API_KEY set, used when no key is set here.' : '');
      $('key-forget').hidden = !(ses && ses.apiKeySet);
    };
    var show = function () {
      var s = U.settings();
      var api = s.auth === 'api-key';
      toggle.setAttribute('aria-pressed', String(api));
      $('auth-state').textContent = api ? 'API key, empty HOME for every run' : 'Claude login, your real HOME';
      $('key-field').hidden = !api;
      var micros = U.parseUsdMicros(cap.value);
      $('cap-out').textContent = micros ? U.dollars(micros) + ' (' + U.groups(micros) + ' micro-dollars)' : 'US dollars above 0 with at most 6 decimals, such as 15 or 0.35. Not saved.';
      cap.setAttribute('aria-invalid', String(!micros));
      keyState();
      if (U.paintStatus) U.paintStatus();
    };
    var s = U.settings();
    model.value = s.model;
    cap.value = s.capUsd;
    $('settings-form').addEventListener('submit', function (ev) { ev.preventDefault(); });
    toggle.addEventListener('click', function () { U.saveSettings({ auth: U.settings().auth === 'api-key' ? 'login' : 'api-key' }); show(); });
    model.addEventListener('input', function () { U.saveSettings({ model: model.value.trim() }); if (U.paintStatus) U.paintStatus(); });
    cap.addEventListener('input', function () { if (U.parseUsdMicros(cap.value)) U.saveSettings({ capUsd: cap.value }); show(); });
    $('key-set').addEventListener('click', function () {
      var v = key.value;
      key.value = '';
      if (!v) { keyState('Type a key first.'); return; }
      A.send('POST', '/api/key', { apiKey: v }).then(function () { U.state.session.apiKeySet = true; keyState('Key set.'); },
        function (err) { keyState('Refused: ' + err.message + '.'); });
    });
    $('key-forget').addEventListener('click', function () {
      A.send('DELETE', '/api/key', {}).then(function () { U.state.session.apiKeySet = false; keyState('Key forgotten.'); key.focus(); },
        function (err) { keyState('Refused: ' + err.message + '.'); });
    });
    J.showSettings = show;
    show();
  };

  /** Binds the terminal and indicator controls once. */
  J.bind = function () {
    $('send-bg').addEventListener('click', J.toBackground);
    $('term-stop').addEventListener('click', J.stop);
    $('term-toggle').addEventListener('click', function () {
      var on = $('terminal').classList.toggle('collapsed');
      $('shell').classList.toggle('term-collapsed', on);
      this.setAttribute('aria-pressed', String(on));
    });
    $('bg-indicator').addEventListener('click', function () {
      var open = !popoverOpen();
      $('bg-list').hidden = !open;
      this.setAttribute('aria-expanded', String(open));
      if (open) { paint(); J.refresh(); }
    });
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-open-job]') : null;
      if (b) { J.follow(b.getAttribute('data-open-job')); J.closePopover(false); $('term-out').focus(); return; }
      if (ev.target.closest && ev.target.closest('[data-close-pop]')) J.closePopover(false);
    });
  };
})(window.Bench = window.Bench || {});
