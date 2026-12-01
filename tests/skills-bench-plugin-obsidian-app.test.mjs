// The Obsidian export plug-in through the app: started on the repository's own plug-ins folder with a state file in
// the sandbox, turned on, its vault set to a temp folder, then exports over raw node:http. The vault holds exactly the
// files the answer names, the bench's marker included; a re-export overwrites them and a stray file survives; a task
// export writes only that task's files and the skill note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './helpers.mjs';
import { appSandbox, start, get, send, json, copyExperiment, tree } from './fixtures/skills-bench/app/plugin-helpers.mjs';
import { FIXTURE, EXP, TASKS, RUNS } from './fixtures/skills-bench/plugins/obsidian/helpers.mjs';

const T = { timeout: 60000 };
const PATH = '/api/plugins/obsidian';

/** An app on the repository's plug-ins folder with obsidian on and its vault set: { s, app, vault }. */
async function ready() {
  const s = appSandbox();
  copyExperiment(s, EXP, { from: FIXTURE });
  const run = join(s.runs, EXP, 'tdd', 'parse-dates', 'with', '1');
  writeFileSync(join(run, 'transcript.jsonl'), '{"type":"result"}\n');
  writeFileSync(join(run, 'changes.diff'), '--- a/x\n+++ b/x\n');
  mkdirSync(join(run, 'files'));
  writeFileSync(join(run, 'files', 'a.txt'), 'alpha\n');
  const vault = join(s.dir, 'vault');
  mkdirSync(vault);
  const app = await start(s, { plugins: repo('apps', 'skills-bench', 'plugins'), pluginsState: join(s.dir, 'state.json') });
  const listed = json(await get(app, '/api/plugins')).plugins.find((p) => p.name === 'obsidian');
  assert.deepEqual([listed.title, listed.problem, listed.enabled, listed.export], ['Obsidian export', null, false, { label: 'Export to Obsidian', scopes: ['experiment', 'task'] }]);
  const on = await send(app, `${PATH}/enabled`, { enabled: true });
  assert.equal(on.status, 200, on.body);
  const set = await send(app, `${PATH}/settings`, { settings: { vault } });
  assert.equal(set.status, 200, set.body);
  return { s, app, vault };
}

/** The files under the vault's export folder, as relative paths, the marker left out. */
const written = (vault) => tree(join(vault, 'skills-bench')).filter((l) => l.includes(' file ')).map((l) => l.split(' ')[0]).filter((p) => p !== '.skills-bench-export').sort();

test('an experiment export writes every note and copy into the vault; a re-export overwrites and deletes nothing', T, async () => {
  const { app, vault } = await ready();
  const r = await send(app, `${PATH}/export`, { experiment: EXP });
  assert.equal(r.status, 200, r.body);
  const answer = json(r);
  assert.deepEqual(answer.skipped, []);
  assert.deepEqual(written(vault), answer.files);
  const notes = Object.entries(TASKS).flatMap(([skill, tasks]) => [skill, ...tasks.map((t) => `${skill}--${t}`)]);
  assert.equal(answer.files.filter((f) => f.startsWith('wiki/')).length, notes.length);
  assert.equal(answer.files.filter((f) => f.startsWith('outputs/')).length, 6 * RUNS.length);
  assert.equal(answer.files.filter((f) => f.startsWith('raw/')).length, 6 * RUNS.length + 2);
  const raw = join(vault, 'skills-bench', 'raw', 'tdd', EXP, 'parse-dates', 'with', '1');
  assert.equal(readFileSync(join(raw, 'transcript.jsonl'), 'utf8'), '{"type":"result"}\n');
  const note = join(vault, 'skills-bench', 'wiki', 'tdd', `tdd--${EXP}.md`);
  const before = readFileSync(note, 'utf8');
  assert.match(before, /^# tdd in 2026-11-29$/m);
  writeFileSync(note, 'edited by hand\n');
  const stray = join(vault, 'skills-bench', 'wiki', 'tdd', 'my-own-note.md');
  writeFileSync(stray, 'mine\n');
  const again = await send(app, `${PATH}/export`, { experiment: EXP });
  assert.equal(again.status, 200, again.body);
  assert.equal(readFileSync(note, 'utf8'), before, 'overwritten');
  assert.equal(readFileSync(stray, 'utf8'), 'mine\n', 'a stray file survives');
});

test('a task export writes the skill note and only that task\'s files', T, async () => {
  const { app, vault } = await ready();
  const r = await send(app, `${PATH}/export`, { experiment: EXP, skill: 'bug-fix', task: 'null-config' });
  assert.equal(r.status, 200, r.body);
  const want = [
    `wiki/bug-fix/bug-fix--${EXP}.md`, `wiki/bug-fix/bug-fix--${EXP}--null-config.md`,
    ...RUNS.map((n) => `outputs/bug-fix/bug-fix--${EXP}--null-config--${n}.md`),
    ...RUNS.map((n) => `raw/bug-fix/${EXP}/null-config/${n.replace('-', '/')}/result.json`),
  ].sort();
  assert.deepEqual(json(r).files, want);
  assert.deepEqual(written(vault), want);
});

test('the manifest is the contract\'s example', () => {
  const m = JSON.parse(readFileSync(repo('apps', 'skills-bench', 'plugins', 'obsidian', 'manifest.json'), 'utf8'));
  assert.deepEqual([m.format, m.name, m.title, m.version, m.server], ['skills-bench-plugin/1', 'obsidian', 'Obsidian export', '1.0.0', 'server.mjs']);
  assert.deepEqual(m.settings.map((x) => [x.id, x.type, x.label]), [['vault', 'folder', 'Vault folder']]);
  assert.deepEqual(m.export, { label: 'Export to Obsidian', scopes: ['experiment', 'task'], target: 'vault', folder: 'skills-bench' });
});
