// skill-eval module: the skill names a blind reader must not see, and how they are replaced by [removed] in the letters,
// in what `run` prints and in `actions`.
import { escapeRe } from './skill-eval-core.mjs';

/**
 * The skill names to replace in what a blind reader sees: the skill under test, and the first word of every Skill call
 * and Skill denial in `runs` (for `kit:name`, also `name`). `exact` holds the skill under test and every name with a
 * character outside a-z, replaced wherever they stand; `context` holds the plain-word names, replaced only next to
 * "skill" or after a "/". Both longest first.
 */
function armWords(skill, runs) {
  const names = new Map();
  const add = (n) => { if (n && !names.has(n.toLowerCase())) names.set(n.toLowerCase(), n); };
  for (const x of runs) {
    for (const t of [...x.steps.filter((s) => s.tool === 'Skill').map((s) => s.target), ...x.denials.filter((d) => d.startsWith('Skill: ')).map((d) => d.slice(7))]) {
      const n = t.split(' ')[0];
      add(n);
      if (n.includes(':')) add(n.slice(n.lastIndexOf(':') + 1));
    }
  }
  const byLength = (a, b) => b.length - a.length;
  const exact = [...new Set([skill, ...names.values()].filter((n) => n && (n === skill || /[^a-z]/.test(n.toLowerCase()))))];
  const context = [...names.values()].filter((n) => !exact.some((e) => e.toLowerCase() === n.toLowerCase()));
  return { exact: exact.sort(byLength), context: context.sort(byLength) };
}

// No letter, digit, _ or - may touch a name. targetOf writes a newline as the two characters \n, so that counts as a
// boundary too. CUT stands for [removed] until the end, so no rule matches a replacement made by another.
const LEFT = String.raw`(?<=^|[^\p{L}\p{N}_-]|\\n)`;
const RIGHT = String.raw`(?![\p{L}\p{N}_-])`;
const CUT = String.fromCharCode(0);
const nameRe = (before, n, after) => new RegExp(`${before}${escapeRe(n)}${after}`, 'giu');

function redactPiece(t, { exact = [], context = [] }) {
  t = t.replace(/\.claude\/skills\/[^/\s'"`)\\;,|&<>]+/g, `.claude/skills/${CUT}`);
  for (const n of exact) t = t.replace(nameRe(LEFT, n, RIGHT), CUT);
  for (const n of context) {
    // After a "/" that starts a word (not one inside a path) and not followed by another "/".
    t = t.replace(nameRe(String.raw`(?<=(?:^|[^\p{L}\p{N}_./~>)\]}-]|\\n)/)`, n, `${RIGHT}(?!/)`), CUT);
    // After "skill" or "skills", with an optional :, (, spaces, quotes, backticks or * between.
    t = t.replace(nameRe(String.raw`(?<=${LEFT}skills?[\s:("'\x60*]*)${LEFT}`, n, RIGHT), CUT);
    // Before "skill" or "skills", with an optional closing quote, backtick or * then spaces.
    t = t.replace(nameRe(LEFT, n, String.raw`(?=["'\x60*]*\s+skills?${RIGHT})`), CUT);
  }
  return t;
}

/**
 * `text` with every name in `words` (from armWords) and the folder after `.claude/skills/` replaced by [removed]. The
 * path markers <project>, <home> and <tmp> are never changed, and a "/" right after one does not start a word.
 */
function redactArm(text, words) {
  const parts = String(text).split(/(<project>|<home>|<tmp>)/);
  return parts.map((p, i) => (i % 2 ? p : redactPiece(i ? `>${p}` : p, words).slice(i ? 1 : 0))).join('').split(CUT).join('[removed]');
}

/** A "Tool: target" denial or a "new: file" line with only the part after the prefix passed through `clean`. */
const afterPrefix = (line, clean) => {
  const at = line.indexOf(': ');
  return at < 0 ? clean(line) : line.slice(0, at + 2) + clean(line.slice(at + 2));
};

export { armWords, redactArm, afterPrefix };
