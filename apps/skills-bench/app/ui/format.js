// Skills Bench app UI: formatting, adapted from design/shared/format.js. Intervals as engine/report.mjs writes them,
// dollars as app/server/format.mjs, the short form as engine/plan.mjs, US dollars read as lib/run/common.mjs reads them
// (whole micro-dollars, integer arithmetic, no trim), the escape, the one name order and the error-bar geometry.
// A classic script with no DOM use at load, so tests run it in a bare context (tests/skills-bench-app-ui-format.test.mjs).
(function (U) {
  'use strict';
  var missing = function (x) { return x === null || x === undefined; };

  /** x to `places` decimals, never "-0.000". */
  U.num = function (x, places) {
    if (places === undefined) places = 3;
    if (missing(x)) return 'n/a';
    var v = Number(x.toFixed(places));
    return (Object.is(v, -0) ? 0 : v).toFixed(places);
  };

  /** A point with a sign when it shows above 0. */
  U.signed = function (x) {
    var text = U.num(x);
    return Number(text) > 0 ? '+' + text : text;
  };

  /** "+0.056 [-0.013, 0.125]" with the flag after it; "n/a (<flag>)" when there is no interval. A flag of "" stays. */
  U.intervalText = function (point, w) {
    if (missing(w.lo)) return [missing(point) ? null : U.signed(point), 'n/a (' + (missing(w.flag) ? 'no interval' : w.flag) + ')'].filter(Boolean).join(' ');
    return U.signed(point) + ' [' + U.num(w.lo) + ', ' + U.num(w.hi) + ']' + (w.flag ? ' (' + w.flag + ')' : '');
  };

  /** The point of an interval: a paired one holds it as mean, a Welch or Newcombe one as diff. */
  U.pointOf = function (w) { return Object.prototype.hasOwnProperty.call(w, 'mean') ? w.mean : w.diff; };

  var split = function (micros) { var part = micros % 1000000; return [(micros - part) / 1000000, part]; };

  /** Whole micro-dollars with all six decimals: $11.095626. */
  U.dollars = function (micros) {
    if (missing(micros)) return 'n/a';
    var s = split(micros);
    return '$' + s[0] + '.' + String(s[1]).padStart(6, '0');
  };

  /** The engine's short form: $0.15, $40, the exact amount with no trailing zeros. */
  U.usd = function (micros) {
    if (missing(micros)) return 'n/a';
    var s = split(micros);
    var decimals = String(s[1]).padStart(6, '0').replace(/0+$/, '');
    return '$' + (decimals ? s[0] + '.' + decimals : String(s[0]));
  };

  /** "0.15" as 150000: US dollars with at most 6 decimals, integer arithmetic, nothing trimmed; null when not one. */
  U.parseUsdMicros = function (text) {
    var m = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(String(text));
    if (!m) return null;
    return Number(m[1]) * 1000000 + Number((m[2] || '').padEnd(6, '0'));
  };

  /** A whole number with thousands separators. */
  U.groups = function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };

  var ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '=': '&#61;', '(': '&#40;', ')': '&#41;', ':': '&#58;', '@': '&#64;' };
  /** Text for HTML text or a quoted attribute: markup characters and = ( ) : @ as references, as the server's esc. */
  U.esc = function (s) {
    return String(missing(s) ? '' : s).replace(/[&<>"'=():@]/g, function (c) { return ENTITIES[c]; });
  };

  /** The app's one order of names: by code unit, never by locale or by a result (decision 39). */
  U.byCodeUnit = function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };
  U.byName = function (names) { return names.slice().sort(U.byCodeUnit); };

  /** One skill's axis from its own intervals only: symmetric around 0, at least 0.25, in steps of 0.25. */
  U.axisFor = function (intervals) {
    var top = 0.25;
    intervals.forEach(function (w) {
      [w.lo, w.hi, U.pointOf(w)].forEach(function (x) { if (!missing(x) && Math.abs(x) > top) top = Math.abs(x); });
    });
    top = Math.ceil(top * 4 - 1e-9) / 4;
    return { min: -top, max: top, ticks: [-top, 0, top] };
  };

  /** Where an error bar sits on an axis `width` units wide: x of 0, of the point, of lo and hi. */
  U.bar = function (w, axis, width) {
    var x = function (v) { return ((v - axis.min) / (axis.max - axis.min)) * width; };
    var point = U.pointOf(w);
    var has = !missing(w.lo) && !missing(w.hi);
    return { x0: x(0), xp: missing(point) ? null : x(point), xlo: has ? x(w.lo) : null, xhi: has ? x(w.hi) : null, hasInterval: has, noSpread: has && w.lo === w.hi };
  };

  /** The kind of a unified diff line, for its class: head, hunk, add, del or same. */
  U.diffKind = function (line) {
    if (/^(---|\+\+\+) /.test(line) || /^diff /.test(line)) return 'head';
    if (line.indexOf('@@') === 0) return 'hunk';
    if (line[0] === '+') return 'add';
    if (line[0] === '-') return 'del';
    return 'same';
  };
})(window.Bench = window.Bench || {});
