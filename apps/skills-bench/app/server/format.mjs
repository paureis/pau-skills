// Skills Bench app: the formatting of the share report, ported from apps/skills-bench/design/shared/format.js (numbers,
// intervals and money as engine/report.mjs prints them, the error-bar geometry), with an escape that also writes
// = ( : @ as character references, so no text from the data can read as a URL, an attribute or a CSS load.
// It also holds the app's one name order, by code unit, which every server module imports from here.
const missing = (x) => x === null || x === undefined;

/** Sort by code unit, never by locale: the one order of names in the app (decision 39). */
export const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** x to `places` decimals, never "-0.000". */
export function num(x, places = 3) {
  if (missing(x)) return 'n/a';
  const v = Number(x.toFixed(places));
  return (Object.is(v, -0) ? 0 : v).toFixed(places);
}

/** A point with a sign when it shows above 0. */
export function signed(x) {
  const text = num(x);
  return Number(text) > 0 ? `+${text}` : text;
}

/** "+0.056 [-0.013, 0.125]" with the flag after it; "n/a (<flag>)" when there is no interval. */
export function intervalText(point, w) {
  if (missing(w.lo)) return [missing(point) ? null : signed(point), `n/a (${w.flag || 'no interval'})`].filter(Boolean).join(' ');
  return `${signed(point)} [${num(w.lo)}, ${num(w.hi)}]${w.flag ? ` (${w.flag})` : ''}`;
}

/** The point of an interval: a paired one holds it as mean, a Welch or Newcombe one as diff. */
export const pointOf = (w) => (Object.hasOwn(w, 'mean') ? w.mean : w.diff);

const split = (micros) => { const part = micros % 1_000_000; return [(micros - part) / 1_000_000, part]; };

/** Whole micro-dollars as dollars with all six decimals: $11.095626. Integer arithmetic only. */
export function dollars(micros) {
  if (missing(micros)) return 'n/a';
  const [whole, part] = split(micros);
  return `$${whole}.${String(part).padStart(6, '0')}`;
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '=': '&#61;', '(': '&#40;', ')': '&#41;', ':': '&#58;', '@': '&#64;' };
/** Text for HTML: markup characters and = ( ) : @ as character references. */
export const esc = (s) => String(missing(s) ? '' : s).replace(/[&<>"'=():@]/g, (c) => ENTITIES[c]);

/** One skill's axis, from that skill's own intervals only: symmetric around 0, at least 0.25, in steps of 0.25. */
export function axisFor(intervals) {
  let top = 0.25;
  for (const w of intervals) for (const x of [w.lo, w.hi, pointOf(w)]) if (!missing(x) && Math.abs(x) > top) top = Math.abs(x);
  top = Math.ceil(top * 4 - 1e-9) / 4;
  return { min: -top, max: top, ticks: [-top, 0, top] };
}

/** Where an error bar sits on an axis `width` units wide. */
export function bar(w, axis, width) {
  const x = (v) => ((v - axis.min) / (axis.max - axis.min)) * width;
  const point = pointOf(w);
  const has = !missing(w.lo) && !missing(w.hi);
  return { xp: missing(point) ? null : x(point), xlo: has ? x(w.lo) : null, xhi: has ? x(w.hi) : null, hasInterval: has };
}
