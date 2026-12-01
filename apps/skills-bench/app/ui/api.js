// Skills Bench app UI: the one way the page talks to the server, through the API in app/API.md only. GET for reads;
// POST and DELETE with the X-Bench-Token header from GET /api/session and a JSON body; EventSource for a job's lines.
// Every path part is URL-encoded. Nothing here runs at load.
(function (U) {
  'use strict';
  var A = U.api = {};
  var token = null;

  /** /api/<part>/<part>... with each part URL-encoded. */
  A.path = function () {
    return '/api/' + Array.prototype.slice.call(arguments).map(function (p) { return encodeURIComponent(String(p)); }).join('/');
  };
  /** The share report's URL for a scope { experiment, skill, task, arm, n }, with &download=1 when asked. */
  A.reportUrl = function (scope, download) {
    var q = ['experiment', 'skill', 'task', 'arm', 'n'].filter(function (k) { return scope[k] !== undefined && scope[k] !== null; })
      .map(function (k) { return k + '=' + encodeURIComponent(String(scope[k])); });
    if (download) q.push('download=1');
    return '/api/report?' + q.join('&');
  };

  /** An Error from a refused response, with the server's { error } text when it sent one. */
  function failure(res, text) {
    var msg = 'the server answered ' + res.status;
    try { var j = JSON.parse(text); if (j && typeof j.error === 'string') msg = j.error; } catch (err) { /* not JSON */ }
    var x = new Error(msg);
    x.status = res.status;
    return x;
  }
  function call(method, path, body) {
    var init = { method: method, headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' };
    if (method !== 'GET') {
      init.headers['Content-Type'] = 'application/json';
      init.headers['X-Bench-Token'] = token || '';
      init.body = JSON.stringify(body || {});
    }
    return fetch(path, init).then(function (res) {
      return res.text().then(function (text) {
        if (!res.ok) throw failure(res, text);
        return { res: res, text: text };
      });
    });
  }

  /** GET JSON. */
  A.get = function (path) { return call('GET', path).then(function (r) { return JSON.parse(r.text); }); };
  /** GET text: { text, truncated } (X-Bench-Truncated). */
  A.text = function (path) {
    return call('GET', path).then(function (r) { return { text: r.text, truncated: r.res.headers.get('X-Bench-Truncated') === '1' }; });
  };
  /** POST or DELETE with the token: the JSON answer, or null for 204. */
  A.send = function (method, path, body) {
    return call(method, path, body).then(function (r) { return r.text ? JSON.parse(r.text) : null; });
  };

  /** GET /api/session, keeping its token for every later POST and DELETE. */
  A.session = function () {
    return A.get('/api/session').then(function (s) { token = s.token; return s; });
  };

  /**
   * Follows a job's lines. The server sends no id and replays every kept line on each connection, so on every
   * (re)open the caller clears its terminal (h.open), and on end the stream is closed for good.
   * h: { open(), line({ stream, text }), end({ exit, status, experimentId }), error() }. Returns { close() }.
   */
  A.follow = function (id, h) {
    var es = new EventSource(A.path('jobs', id, 'events'));
    var done = false;
    es.addEventListener('open', function () { if (h.open) h.open(); });
    es.addEventListener('line', function (ev) { try { h.line(JSON.parse(ev.data)); } catch (err) { /* a broken line is skipped */ } });
    es.addEventListener('end', function (ev) {
      done = true;
      es.close();
      var d = null;
      try { d = JSON.parse(ev.data); } catch (err) { d = { exit: null, status: 'unknown', experimentId: null }; }
      if (h.end) h.end(d);
    });
    es.addEventListener('error', function () { if (!done && es.readyState === 2 && h.error) h.error(); });
    return { close: function () { done = true; es.close(); } };
  };
})(window.Bench = window.Bench || {});
