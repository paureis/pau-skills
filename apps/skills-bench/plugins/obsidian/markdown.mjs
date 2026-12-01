// Obsidian export: the Markdown pieces every note is made of. Text from a run, a prompt or a file only ever goes
// through fence() or frontMatter(); prose holds checked names, the numbers formatted here, the difficulty words, the
// known flags and fixed words. A Note keeps its size, so the size budget can cut a block before it is added.
import { ONE_TASK, NO_TASK, LOW_START, NO_START, NO_PLAN } from '../../engine/summary.mjs';
import { FEWER_RUNS, NO_SPREAD } from '../../lib/analysis/stats.mjs';
import { DIFFICULTIES } from '../../engine/results.mjs';

export const NONE = 'none';
const MB = 1024 * 1024;
/** A note at most 4 MB and an export at most 128 MB of text; the slack keeps room for a note's fixed lines. */
export const BUDGET = { note: 4 * MB, export: 128 * MB, slack: 64 * 1024 };

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

/** A fenced block: backticks one longer than the longest backtick run in the text, at least 3. */
export function fence(text, info = '') {
  const s = String(text);
  let longest = 0;
  for (const m of s.matchAll(/`+/g)) longest = Math.max(longest, m[0].length);
  const f = '`'.repeat(Math.max(3, longest + 1));
  return `${f}${info}\n${s}${s === '' || s.endsWith('\n') ? '' : '\n'}${f}\n`;
}

// JSON leaves these as they are; YAML does not print them, and U+2028 and U+2029 end a line in some readers.
const UNPRINTABLE = /[\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]/g;
/** A value as JSON, which YAML reads as a double-quoted string, with every character YAML does not print escaped. */
export const quote = (v) => JSON.stringify(v).replace(UNPRINTABLE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Front matter from [key, value] pairs: strings JSON-quoted, numbers as numbers, anything else null. */
export function frontMatter(fields) {
  const scalar = (v) => (typeof v === 'string' || isNum(v) || typeof v === 'boolean' || v === null ? v
    : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null);
  return `---\n${fields.map(([k, v]) => `${k}: ${quote(scalar(v))}`).join('\n')}\n---\n`;
}

/** x to `places` decimals, never "-0.000"; none for a missing number. */
export function num(x, places = 3) {
  if (!isNum(x)) return NONE;
  const v = Number(x.toFixed(places));
  return (Object.is(v, -0) ? 0 : v).toFixed(places);
}
/** A difference with a sign when it shows above 0. */
export const signed = (x) => { const t = num(x); return t !== NONE && Number(t) > 0 ? `+${t}` : t; };
export const count = (x) => (Number.isSafeInteger(x) ? String(x) : NONE);
export const seconds = (x) => (isNum(x) ? String(Number(x.toFixed(3))) : NONE);
export const yesNo = (x) => (x === true ? 'yes' : x === false ? 'no' : NONE);

/** Whole micro-dollars as dollars with six decimals, by integer arithmetic only: $0.100000. */
export function dollars(micros) {
  if (!Number.isSafeInteger(micros)) return NONE;
  const a = Math.abs(micros);
  const part = a % 1_000_000;
  return `${micros < 0 ? '-' : ''}$${(a - part) / 1_000_000}.${String(part).padStart(6, '0')}`;
}

const FLAGS = new Set([ONE_TASK, NO_TASK, LOW_START, NO_START, NO_PLAN, FEWER_RUNS, NO_SPREAD, 'fewer than 2 tasks', 'no tasks', 'no runs']);
/** A flag of the engine's summary as prose: a known one as it is, none, or a fixed word for one this note does not know. */
export const flag = (f) => (f === null || f === undefined ? NONE : FLAGS.has(f) ? f : 'an unknown flag');
export const difficulty = (d) => (DIFFICULTIES.includes(d) ? d : NONE);

/** "+0.400 [-0.053, 0.853]", "+0.300, no interval" or "none"; the flag in brackets when asked. */
export function interval(point, w, withFlag = false) {
  const has = isNum(w?.lo) && isNum(w?.hi);
  const text = has ? `${signed(point)} [${num(w.lo)}, ${num(w.hi)}]` : isNum(point) ? `${signed(point)}, no interval` : NONE;
  return withFlag && w?.flag ? `${text} (${flag(w.flag)})` : text;
}

export const row = (cells) => `| ${cells.join(' | ')} |\n`;
export const table = (head, rows) => row(head) + row(head.map(() => '---')) + rows.map(row).join('');

/** An Obsidian callout of fixed lines. */
export const callout = (title, lines) => `> [!note] ${title}\n${lines.flatMap((l) => String(l).split(/\r\n|\r|\n/)).map((l) => `> ${l}`).join('\n')}\n`;

/**
 * A note being written: add() takes fixed text, block() takes run text into a fence when the note and the export have
 * room for it, else the `cut` line and a skipped line. Every size is in UTF-8 bytes. budget is shared by the export:
 * { limits, used, reserve, spent, skip }. reserve is kept back for the fixed text of every note, so the export cap
 * holds; once a block does not fit the export, spent is true and no more run text is taken. done() counts the note.
 */
export class Note {
  constructor(name, budget) { this.name = name; this.budget = budget; this.parts = []; this.size = 0; }
  add(s) { this.parts.push(s); this.size += Buffer.byteLength(s, 'utf8'); return this; }
  get spent() { return this.budget.spent; }
  block(text, info, what, cut) {
    const f = fence(text, info);
    const b = Buffer.byteLength(f, 'utf8');
    const { limits } = this.budget;
    if (!this.budget.spent && this.budget.used + this.size + b > limits.export - this.budget.reserve) this.budget.spent = true;
    if (!this.budget.spent && this.size + b <= limits.note - limits.slack) return this.add(f);
    this.budget.skip(`${this.name}: ${what} left out: past the size budget`);
    return this.add(`${cut}\n`);
  }
  /** The rest of a run's files as one line, once the export's budget is spent. */
  filesLeftOut() {
    this.budget.skip(`${this.name}: files left out: the export reached its size budget`);
    return this.add('Files left out: the export reached its size budget.\n\n');
  }
  done() { const text = this.parts.join(''); this.budget.used += this.size; return text; }
}
