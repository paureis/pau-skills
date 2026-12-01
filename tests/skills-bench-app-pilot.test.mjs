// The Skills Bench app's pilot reader (apps/skills-bench/app/server/pilot.mjs): the pilot round in the results folder
// read as engine records gives the same summary as the Q47 design data (window.BENCH.summary from design/data/*.js,
// loaded through node:vm as tests/skills-bench-design.test.mjs does) and the same run records per task, controls left
// out, whatever --settings names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { repo } from './helpers.mjs';
import { appSandbox, start, get, json } from './fixtures/skills-bench/app/helpers.mjs';
import { PILOT_NOTES } from '../apps/skills-bench/app/server/pilot.mjs';

const T = { timeout: 60000 };
const DATA = repo('apps', 'skills-bench', 'design', 'data');
const ID = 'pilot-2026-11-28-5fd5';

/** window.BENCH from the design data, through JSON so its values belong to this realm. */
function bench() {
  const ctx = vm.createContext({ window: {} });
  for (const f of readdirSync(DATA).filter((n) => n.endsWith('.js')).sort()) vm.runInContext(readFileSync(join(DATA, f), 'utf8'), ctx, { filename: f });
  return JSON.parse(JSON.stringify(ctx.window.BENCH));
}

test("the app's pilot summary and each task's runs are the design data's", T, async () => {
  const s = appSandbox();
  // The fixture settings name another registry: the pilot still uses this repository's.
  const app = await start(s, { results: repo('apps', 'skills-bench', 'results') });
  try {
    const b = bench();
    const list = json(await get(app, '/api/experiments')).experiments;
    assert.deepEqual(list.map((x) => [x.id, x.kind, x.readError]), [[ID, 'pilot', null]]);
    assert.equal(list[0].runs, Object.values(b.runs).flat().length);
    const d = json(await get(app, `/api/experiments/${ID}`));
    assert.equal(d.kind, 'pilot');
    assert.deepEqual(d.summary, b.summary);
    assert.deepEqual(d.notes, PILOT_NOTES);
    assert.ok(d.notes.some((n) => /control/.test(n)) && d.notes.some((n) => /no output, diffs or files/.test(n)));
    const keys = Object.keys(b.runs).sort();
    assert.equal(keys.length, 10);
    for (const key of keys) {
      const [skill, task] = key.split('/');
      const runs = json(await get(app, `/api/experiments/${ID}/tasks/${skill}/${task}/runs`)).runs;
      for (const r of runs) assert.deepEqual([r.finalText, r.truncated, r.hasDiff, r.hasFiles, r.adapter], [null, false, false, false, 'claude']);
      const bare = runs.map(({ finalText, truncated, hasDiff, hasFiles, adapter, ...rest }) => rest);
      assert.deepEqual(bare, b.runs[key], key);
    }
    assert.equal((await get(app, `/api/experiments/${ID}/tasks/tdd/page-slice/runs/with/1/diff`)).status, 404, 'the pilot kept no diffs');
    const html = (await get(app, `/api/report?experiment=${ID}`)).body;
    assert.match(html, /The pilot kept no output, diffs or files of its runs\./);
  } finally {
    await app.close();
  }
});
