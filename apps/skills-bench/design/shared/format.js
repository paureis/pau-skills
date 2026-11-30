// Skills Bench design prototypes: formatting that matches engine/report.mjs and engine/plan.mjs, money parsing as
// skill-eval does it (whole micro-dollars, integer arithmetic only), HTML escaping and the error-bar geometry.
// A classic script with no DOM use at load, so tests can run it in a bare context.
(function (U) {
  'use strict';
  var missing = function (x) { return x === null || x === undefined; };
  U.missing = missing;

  /** x to `places` decimals, never "-0.000" (report.mjs num). */
  U.num = function (x, places) {
    if (places === undefined) places = 3;
    if (missing(x)) return 'n/a';
    var v = Number(x.toFixed(places));
    return (Object.is(v, -0) ? 0 : v).toFixed(places);
  };

  /** A point with a sign when it shows above 0 (report.mjs signed). */
  U.signed = function (x) {
    var text = U.num(x);
    return Number(text) > 0 ? '+' + text : text;
  };

  /** "+0.056 [-0.013, 0.125]" with the flag after it; "n/a (<flag>)" when there is no interval (report.mjs). */
  U.intervalText = function (point, w) {
    if (missing(w.lo)) return [missing(point) ? null : U.signed(point), 'n/a (' + (w.flag || 'no interval') + ')'].filter(Boolean).join(' ');
    return U.signed(point) + ' [' + U.num(w.lo) + ', ' + U.num(w.hi) + ']' + (w.flag ? ' (' + w.flag + ')' : '');
  };

  /** The point of an interval: a paired one holds it as mean, a Welch or Newcombe one as diff. */
  U.pointOf = function (w) { return Object.prototype.hasOwnProperty.call(w, 'mean') ? w.mean : w.diff; };

  var split = function (micros) { var part = micros % 1000000; return [(micros - part) / 1000000, part]; };

  /** Whole micro-dollars as dollars with all six decimals, as report.mjs prints them: $11.095626. */
  U.dollars = function (micros) {
    if (missing(micros)) return 'n/a';
    var s = split(micros);
    return '$' + s[0] + '.' + String(s[1]).padStart(6, '0');
  };

  /** The engine's terminal money (plan.mjs usd): $0.15, $40, the exact amount with no trailing zeros. */
  U.usd = function (micros) {
    var s = split(micros);
    var decimals = String(s[1]).padStart(6, '0').replace(/0+$/, '');
    return '$' + (decimals ? s[0] + '.' + decimals : String(s[0]));
  };

  /** "0.15" as 150000: US dollars with at most 6 decimals, read with integer arithmetic; null when not one. */
  U.parseUsdMicros = function (text) {
    var m = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(String(text).trim());
    if (!m) return null;
    return Number(m[1]) * 1000000 + Number((m[2] || '').padEnd(6, '0'));
  };

  /** A whole number with thousands separators, for micro-dollars and counts. */
  U.groups = function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };

  U.esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /**
   * The axis of one skill's figure, from that skill's own intervals only: symmetric around 0, at least -0.25 to
   * 0.25, rounded out to a multiple of 0.25. Never shared between skills (decision 39).
   */
  U.axisFor = function (intervals) {
    var top = 0.25;
    intervals.forEach(function (w) {
      [w.lo, w.hi, U.pointOf(w)].forEach(function (x) { if (!missing(x) && Math.abs(x) > top) top = Math.abs(x); });
    });
    top = Math.ceil(top * 4 - 1e-9) / 4;
    return { min: -top, max: top, ticks: [-top, -top / 2, 0, top / 2, top] };
  };

  /**
   * Where an error bar sits on an axis `width` units wide: x of 0, of the point, of lo and hi. hasInterval is false
   * when there is no interval (only the point, or nothing, is drawn); noSpread when lo, point and hi are one value.
   */
  U.bar = function (w, axis, width) {
    var x = function (v) { return ((v - axis.min) / (axis.max - axis.min)) * width; };
    var point = U.pointOf(w);
    var has = !missing(w.lo) && !missing(w.hi);
    return {
      x0: x(0),
      xp: missing(point) ? null : x(point),
      xlo: has ? x(w.lo) : null,
      xhi: has ? x(w.hi) : null,
      hasInterval: has,
      noSpread: has && w.lo === w.hi,
      tick: function (v) { return x(v); },
    };
  };
})(window.BenchUI = window.BenchUI || {});
