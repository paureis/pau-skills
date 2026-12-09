// skill-eval's INHERITED list and inheritedConfig: the agent config files a run would load from its root or any folder
// above it, and the docs that list them.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tempDir } from './helpers.mjs';
import { INHERITED, inheritedConfig } from '../skills/verification/skill-eval/skill-eval.mjs';

const SKILL = repo('skills', 'verification', 'skill-eval');

// A real folder with nothing in it; build every expected path from it, so a linked temporary folder (macOS) still
// matches what inheritedConfig returns.
const base = () => realpathSync(tempDir('kettle-'));

// Puts a name in a folder: a name with a dot first and no other dot is a folder, anything else a file.
function put(dir, name) {
  mkdirSync(dir, { recursive: true });
  if (/^\.[^.]+$/.test(name)) mkdirSync(join(dir, name));
  else writeFileSync(join(dir, name), '# notes\n');
  return join(dir, name);
}

// What inheritedConfig(dir) finds when the only entries under b are `mine`: those first, nearest folder first, then
// whatever sits above b (nothing, on a machine the skill-eval tests can run on).
const expected = (b, mine) => [...mine, ...inheritedConfig(b)];

describe('INHERITED', () => {
  test('lists the Claude Code and the Codex files a run loads from its folder or above it', () => {
    assert.deepEqual(INHERITED, ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'AGENTS.override.md', '.claude', '.agents', '.codex']);
  });
});

describe('inheritedConfig', () => {
  for (const name of ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'AGENTS.override.md', '.claude', '.agents', '.codex']) {
    test(`returns ${name} in a parent folder as an absolute path`, () => {
      const b = base();
      const found = put(join(b, 'shop'), name);
      assert.deepEqual(inheritedConfig(join(b, 'shop', 'work')), expected(b, [found]));
    });
  }

  test('returns a name in the folder itself and one five levels above it', () => {
    const b = base();
    const dir = join(b, 'one', 'two', 'three', 'four', 'five', 'here');
    const near = put(dir, 'AGENTS.override.md');
    const far = put(join(b, 'one'), '.codex');
    assert.deepEqual(inheritedConfig(dir), expected(b, [near, far]));
  });

  test('returns two names at each of two levels', () => {
    const b = base();
    const dir = join(b, 'shop', 'work');
    // Within a folder, inheritedConfig keeps the order of INHERITED.
    const found = [put(dir, 'AGENTS.md'), put(dir, '.agents'), put(join(b, 'shop'), 'CLAUDE.md'), put(join(b, 'shop'), '.codex')];
    assert.deepEqual(inheritedConfig(dir), expected(b, found));
  });

  test('skips names that only look like one of them', () => {
    const b = base();
    const dir = join(b, 'shop', 'work');
    mkdirSync(dir, { recursive: true });
    for (const name of ['AGENTS.override.txt', '.agents.md']) writeFileSync(join(b, 'shop', name), '# notes\n');
    for (const name of ['agents', '.codexrc']) mkdirSync(join(b, 'shop', name));
    assert.deepEqual(inheritedConfig(dir), expected(b, []));
  });
});

// The text of each doc that lists the names, as one line: comment stars and line breaks gone.
const flat = (file) => readFileSync(join(SKILL, file), 'utf8').replace(/^\s*\*( |$)/gm, '').replace(/\s+/g, ' ');

// The sentence holding `phrase`: from the end of the sentence before it to the end of its own.
function sentence(text, phrase) {
  const at = text.indexOf(phrase);
  assert.ok(at >= 0, `no "${phrase}"`);
  const start = Math.max(0, ...[...text.slice(0, at).matchAll(/[.;:]\s/g)].map((m) => m.index + 2));
  const end = text.slice(at).search(/\.(\s|$)/);
  return text.slice(start, end < 0 ? undefined : at + end + 1);
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('the docs that list INHERITED', () => {
  for (const file of ['ISOLATION.md', 'TRIGGERS.md', 'skill-eval.mjs']) {
    test(`${file} names every entry in the sentence that says "in it or above it"`, () => {
      const s = sentence(flat(file), 'in it or above it');
      for (const name of INHERITED) assert.match(s, new RegExp(`(?<![\\w.])${escape(name)}(?![\\w]|\\.\\w)`), `${name} missing from: ${s}`);
    });
  }
});
