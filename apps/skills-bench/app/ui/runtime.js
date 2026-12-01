// Skills Bench app UI: what the page needs at run time, adapted from design/shared/runtime.js. Storage that never
// throws, the hash router of the seven screens, the theme (prefers-color-scheme until a person picks one), the window
// layout (normal, compact, full screen) with a guarded Fullscreen API call, focus on route change and the settings.
// Nothing runs at load: tests call each function in a bare context (tests/skills-bench-app-ui-runtime.test.mjs).
(function (U) {
  'use strict';
  U.SCREENS = ['skills', 'run', 'results', 'history', 'settings', 'chat', 'share'];
  var THEME = 'skills-bench-theme';
  var LAYOUT = 'skills-bench-layout';
  var SETTINGS = 'skills-bench-settings';

  // Storage that never throws: a private window or a browser setting can refuse localStorage. A refused value lives
  // in memory for this page only.
  var memory = {};
  var has = function (k) { return Object.prototype.hasOwnProperty.call(memory, k); };
  U.store = {
    get: function (k) {
      try { var v = window.localStorage.getItem(k); if (v !== null) return v; } catch (err) { /* refused: memory only */ }
      return has(k) ? memory[k] : null;
    },
    set: function (k, v) { memory[k] = v; try { window.localStorage.setItem(k, v); } catch (err) { /* kept in memory only */ } },
  };

  /** A hash as { screen, args }: #/<screen>/<arg>/..., each part URL-decoded; anything else is the Skills screen. */
  U.parseRoute = function (hash) {
    var parts;
    try {
      parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(function (p) { return p !== ''; }).map(decodeURIComponent);
    } catch (err) { parts = []; }
    var known = U.SCREENS.indexOf(parts[0]) >= 0;
    return { screen: known ? parts[0] : 'skills', args: known ? parts.slice(1) : [] };
  };
  U.route = function () { return U.parseRoute(window.location.hash); };
  /** A hash link with every part URL-encoded. */
  U.link = function () {
    return '#/' + Array.prototype.slice.call(arguments).filter(function (a) { return a !== undefined && a !== null && a !== ''; }).map(function (a) { return encodeURIComponent(String(a)); }).join('/');
  };
  U.go = function () { window.location.hash = U.link.apply(null, arguments); };

  var root = function () { return document.documentElement; };
  var pressAll = function (action, pressed) {
    var list = document.querySelectorAll('[data-action="' + action + '"]');
    for (var i = 0; i < list.length; i++) list[i].setAttribute('aria-pressed', String(pressed));
  };
  var media = function (q) { try { return window.matchMedia ? window.matchMedia(q) : null; } catch (err) { return null; } };

  // Theme: the system's until a person picks light or dark; the pick is kept.
  U.theme = function () {
    var t = U.store.get(THEME);
    if (t === 'light' || t === 'dark') return t;
    var m = media('(prefers-color-scheme: dark)');
    return m && m.matches ? 'dark' : 'light';
  };
  U.applyTheme = function () { root().setAttribute('data-theme', U.theme()); pressAll('theme', U.theme() === 'dark'); };
  U.setTheme = function (t) { U.store.set(THEME, t === 'dark' ? 'dark' : 'light'); U.applyTheme(); };

  // Layout: normal, compact (the rail as icons) or full (no rail, top bar or status bar). Applying it on load never
  // calls the Fullscreen API: only a click does.
  U.LAYOUTS = ['normal', 'compact', 'full'];
  var BEFORE = 'skills-bench-layout-before';
  U.layout = function () { var m = U.store.get(LAYOUT); return U.LAYOUTS.indexOf(m) >= 0 ? m : 'normal'; };
  U.applyLayout = function () {
    var m = U.layout();
    root().setAttribute('data-layout', m);
    pressAll('compact', m === 'compact');
    pressAll('full', m === 'full');
  };
  U.setLayout = function (m) { U.store.set(LAYOUT, U.LAYOUTS.indexOf(m) >= 0 ? m : 'normal'); U.applyLayout(); };

  /** Asks the browser for full screen, or to leave it. Refused, missing or rejected, nothing happens and nothing throws. */
  U.browserFullscreen = function (on) {
    try {
      var p = null;
      if (on && root().requestFullscreen && !document.fullscreenElement) p = root().requestFullscreen();
      else if (!on && document.fullscreenElement && document.exitFullscreen) p = document.exitFullscreen();
      if (p && typeof p.then === 'function') p.then(null, function () { /* refused: the layout still changed */ });
    } catch (err) { /* no full screen here */ }
  };
  U.toggleCompact = function () { U.setLayout(U.layout() === 'compact' ? 'normal' : 'compact'); };
  U.enterFull = function () {
    if (U.layout() !== 'full') U.store.set(BEFORE, U.layout());
    U.setLayout('full');
    U.browserFullscreen(true);
  };
  /** Leaves full screen for the layout before it, kept so that it holds after a reload too. */
  U.exitFull = function () {
    var b = U.store.get(BEFORE);
    U.setLayout(b === 'compact' ? 'compact' : 'normal');
    U.browserFullscreen(false);
  };
  U.toggleFull = function () { if (U.layout() === 'full') U.exitFull(); else U.enterFull(); };

  /** Applies the theme and layout, follows the system theme, and binds every [data-action] button. */
  U.initChrome = function () {
    U.applyTheme();
    U.applyLayout();
    var m = media('(prefers-color-scheme: dark)');
    if (m && m.addEventListener) m.addEventListener('change', U.applyTheme);
    document.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (!b) return;
      var a = b.getAttribute('data-action');
      if (a === 'theme') U.setTheme(U.theme() === 'dark' ? 'light' : 'dark');
      else if (a === 'compact') U.toggleCompact();
      else if (a === 'full') U.toggleFull();
      else if (a === 'exit-full') U.exitFull();
    });
  };

  /** Moves focus to a screen's heading after a route change, so a keyboard or screen reader follows. */
  U.focusHeading = function (el) {
    var h = el && el.querySelector('h1, h2');
    if (!h) return;
    h.setAttribute('tabindex', '-1');
    try { h.focus({ preventScroll: true }); } catch (err) { h.focus(); }
  };

  // Settings kept in this browser: auth, model and cap. The API key never is.
  U.settings = function () {
    var s = {};
    try { s = JSON.parse(U.store.get(SETTINGS) || '{}') || {}; } catch (err) { s = {}; }
    return {
      auth: s.auth === 'api-key' ? 'api-key' : 'login',
      model: typeof s.model === 'string' ? s.model : '',
      capUsd: typeof s.capUsd === 'string' && U.parseUsdMicros(s.capUsd) ? s.capUsd : '15',
    };
  };
  U.saveSettings = function (patch) {
    var s = U.settings();
    ['auth', 'model', 'capUsd'].forEach(function (k) { if (Object.prototype.hasOwnProperty.call(patch, k)) s[k] = patch[k]; });
    U.store.set(SETTINGS, JSON.stringify(s));
    return s;
  };
})(window.Bench = window.Bench || {});
