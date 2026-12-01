// Skills Bench app UI: the wiring of the plug-ins. It loads GET /api/plugins, paints the Settings list and the Results
// panels (views-plugins.js), and binds clicks by delegation on #plugins-list and #plugin-panels: the switch posts
// { enabled }, Save posts { settings }, an export button posts the open result's scope. Every POST goes through
// U.api.send with the token; after each answer the page repaints from a fresh GET and says what happened in a live
// line. Nothing is kept in storage. shell.js calls start, showSettings and paintPanel, each guarded.
(function (U) {
  'use strict';
  var V = U.views;
  var A = U.api;
  var $ = function (id) { return document.getElementById(id); };
  var P = { data: null, res: null, note: '' };
  var list = function () { return P.data ? P.data.plugins : []; };
  var find = function (name) { var l = list(); for (var i = 0; i < l.length; i++) if (l[i].name === name) return l[i]; return null; };
  /** A plug-in whose panel shows: on, loaded and with no problem. */
  var ready = function (p) { return p.enabled && p.loaded && !p.problem; };

  function paintSettings() {
    var l = list();
    $('plugins-settings').hidden = !l.length;
    $('plugins-list').innerHTML = l.length ? V.pluginSettings(l) : '';
  }
  /** The Results panels for the open result { exp, skill, task } (null: none open); undefined keeps the last one. */
  function paintPanel(res) {
    if (res !== undefined) P.res = res ? { exp: res.exp, skill: res.skill, task: res.task } : null;
    var on = list().filter(ready);
    var el = $('plugin-panels');
    el.hidden = !on.length || !P.res;
    el.innerHTML = el.hidden ? '' : V.pluginPanels(on, P.note);
  }
  function load() {
    return A.get('/api/plugins').then(function (d) { P.data = d; paintSettings(); paintPanel(); return d; });
  }

  /** What an answer says, in one line. */
  function told(action, r) {
    if (action === 'export') return 'Wrote ' + r.files.length + ' file' + (r.files.length === 1 ? '' : 's') + ' to ' + r.folder + '.' + (r.skipped.length ? ' Skipped: ' + r.skipped.join('; ') : '');
    if (action === 'enabled') return (r.title || r.name) + ' is ' + (r.enabled ? 'on.' : 'off.');
    return 'Saved the settings of ' + (r.title || r.name) + '.';
  }
  /** Posts one action, then repaints from a fresh GET and shows the answer or the refusal in the live line of `where`. */
  function post(name, action, body, where) {
    var say = function (msg) {
      if (where === 'panel') { P.note = msg; paintPanel(); } else $('plugins-note').textContent = msg;
    };
    say(action === 'export' ? 'Exporting.' : 'Sending.');
    return A.send('POST', A.path('plugins', name, action), body).then(function (r) { return told(action, r); }, function (err) { return 'Refused: ' + err.message + '.'; })
      .then(function (msg) { return load().then(function () { say(msg); }, function () { say(msg); }); });
  }

  function save(name) {
    var p = find(name);
    if (!p) return;
    var settings = {};
    p.settings.forEach(function (s) {
      var input = $(V.pluginField(p.name, s.id));
      var v = input ? String(input.value).trim() : '';
      settings[s.id] = v === '' ? null : v;
    });
    post(p.name, 'settings', { settings: settings }, 'settings');
  }

  var hit = function (ev, attr) { var t = ev.target; return t && t.closest ? t.closest('[' + attr + ']') : null; };
  function start() {
    $('plugins-list').addEventListener('click', function (ev) {
      var b = hit(ev, 'data-plugin-toggle');
      var p = b ? find(b.getAttribute('data-plugin-toggle')) : null;
      if (p) { post(p.name, 'enabled', { enabled: !p.enabled }, 'settings'); return; }
      var s = hit(ev, 'data-plugin-save');
      if (s) save(s.getAttribute('data-plugin-save'));
    });
    $('plugin-panels').addEventListener('click', function (ev) {
      var b = hit(ev, 'data-plugin-export');
      var r = P.res;
      if (!b || !r) return;
      var body = b.getAttribute('data-scope') === 'task' ? { experiment: r.exp, skill: r.skill, task: r.task } : { experiment: r.exp };
      post(b.getAttribute('data-plugin-export'), 'export', body, 'panel');
    });
    return load().then(null, function () { /* no plug-in UI when the list cannot be read */ });
  }

  U.plugins = {
    start: start,
    /** Settings opened: the list afresh. */
    showSettings: function () { return load().then(null, function (err) { $('plugins-note').textContent = 'The plug-ins could not be listed: ' + err.message + '.'; }); },
    paintPanel: paintPanel,
  };
})(window.Bench = window.Bench || {});
