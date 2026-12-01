// POST /api/plugins/<name>/settings (apps/skills-bench/app/server/plugin-api.mjs and the folder rules of
// plugin-write.mjs): an undeclared id is a 400; each folder rule refuses its case with a 400 that names the setting
// (relative, not resolved, missing, a file, a link, inside the repository, inside the runs folder, the runs folder
// inside the owned folder, a NUL, too long, and by real path: through a linked parent, or with --runs a link); a good
// folder is saved and returned, and null clears it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { pluginSandbox, startWith, send, json, enableDemo } from './fixtures/skills-bench/app/plugin-helpers.mjs';

const T = { timeout: 60000 };
const set = (app, settings) => send(app, '/api/plugins/demo-export/settings', { settings });

test('an undeclared setting id is a 400 and nothing is saved', T, async () => {
  const s = pluginSandbox();
  const app = await startWith(s);
  assert.equal((await enableDemo(app)).on.status, 200);
  const before = readFileSync(s.state, 'utf8');
  for (const id of ['other', 'constructor', 'toString']) {
    const r = await set(app, { vault: s.vault, [id]: s.vault });
    assert.equal(r.status, 400, id);
    assert.equal(json(r).error, `settings.${id}: is not a setting of this plug-in`);
  }
  assert.equal(readFileSync(s.state, 'utf8'), before);
  assert.equal((await set(app, { vault: s.vault })).status, 200, 'control: the declared id is saved');
});

test('each folder rule refuses its case with a 400 that names the setting; a good folder is saved; null clears it', T, async () => {
  const s = pluginSandbox();
  writeFileSync(join(s.dir, 'a-file.txt'), 'x');
  symlinkSync(s.vault, join(s.dir, 'vault-link'));
  mkdirSync(join(s.dir, 'holder'));
  const app = await startWith(s);
  assert.equal((await enableDemo(app)).on.status, 200);
  const cases = [
    ['relative', 'vault', /absolute/],
    ['not resolved', `${s.vault}/../vault`, /absolute/],
    ['a trailing /', `${s.vault}/`, /absolute/],
    ['missing', join(s.dir, 'nope'), /does not exist/],
    ['a file', join(s.dir, 'a-file.txt'), /not a folder/],
    ['a link', join(s.dir, 'vault-link'), /link/],
    ['inside the repository', repo('apps'), /inside/],
    ['the repository', repo(), /inside/],
    ['inside the runs folder', join(s.runs, '2026-11-29'), /inside/],
    ['inside the results folder', s.results, /inside/],
    ['a NUL', `${s.vault}\0x`, /NUL/],
    ['too long', `/${'a'.repeat(4096)}`, /4096/],
    ['not text', 5, /folder path/],
  ];
  for (const [what, v, why] of cases) {
    const r = await set(app, { vault: v });
    assert.equal(r.status, 400, what);
    assert.match(json(r).error, /^settings\.vault: /, what);
    assert.match(json(r).error, why, what);
  }
  const ok = await set(app, { vault: s.vault });
  assert.equal(ok.status, 200, ok.body);
  assert.equal(json(ok).settings[0].value, s.vault);
  assert.equal(JSON.parse(readFileSync(s.state, 'utf8')).plugins['demo-export'].settings.vault, s.vault);
  const cleared = await set(app, { vault: null });
  assert.equal(json(cleared).settings[0].value, null);
  assert.deepEqual(JSON.parse(readFileSync(s.state, 'utf8')).plugins['demo-export'].settings, {});
});

test('a target whose owned folder would hold the runs folder is refused', T, async () => {
  const s = pluginSandbox();
  const holder = join(s.dir, 'holder');
  const runs = join(holder, 'skills-bench', 'runs');
  mkdirSync(runs, { recursive: true });
  s.runs = runs;
  const app = await startWith(s);
  assert.equal((await enableDemo(app)).on.status, 200);
  const r = await set(app, { vault: holder });
  assert.equal(r.status, 400);
  assert.match(json(r).error, /^settings\.vault: holds .*runs inside skills-bench/);
  const ok = await set(app, { vault: s.vault });
  assert.equal(ok.status, 200, 'control: a folder that holds no root');
});

test('real paths: a target reached through a linked parent into the runs folder, and --runs given as a link', T, async () => {
  const s = pluginSandbox();
  symlinkSync(s.runs, join(s.dir, 'via'));
  const app = await startWith(s);
  assert.equal((await enableDemo(app)).on.status, 200);
  const r = await set(app, { vault: join(s.dir, 'via', '2026-11-29') });
  assert.equal(r.status, 400, r.body);
  assert.match(json(r).error, /^settings\.vault: is inside /);
  const t = pluginSandbox();
  const realRuns = t.runs;
  t.runs = join(t.dir, 'runs-link');
  symlinkSync(realRuns, t.runs);
  mkdirSync(join(realRuns, 'sub'));
  const linked = await startWith(t);
  assert.equal((await enableDemo(linked)).on.status, 200);
  const under = await send(linked, '/api/plugins/demo-export/settings', { settings: { vault: join(realRuns, 'sub') } });
  assert.equal(under.status, 400, under.body);
  assert.match(json(under).error, /^settings\.vault: is inside /);
  assert.equal((await send(linked, '/api/plugins/demo-export/settings', { settings: { vault: t.vault } })).status, 200, 'control');
});
