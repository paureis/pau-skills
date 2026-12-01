// The Skills Bench app's `stopped` field (apps/skills-bench/app/server/data.mjs): an experiment is stopped when any of
// its run records has aborted: true, as the engine writes it after SIGINT or SIGTERM. The History screen shows the
// engine's resume command for such an experiment, so the list and the detail both carry the field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appSandbox, start, get, json, copyExperiment } from './fixtures/skills-bench/app/helpers.mjs';

const T = { timeout: 60000 };

test('stopped is true exactly when a run record of the experiment has aborted: true', T, async () => {
  const s = appSandbox();
  copyExperiment(s, '2026-11-29');
  const halted = copyExperiment(s, '2026-11-30', { patch: (x) => ({ ...x, startedAt: '2026-11-30T09:00:00Z' }) });
  const rec = join(halted, 'tdd', 'parse-dates', 'with', '1', 'result.json');
  writeFileSync(rec, JSON.stringify({ ...JSON.parse(readFileSync(rec, 'utf8')), aborted: true }, null, 2));
  const app = await start(s);
  try {
    const list = json(await get(app, '/api/experiments')).experiments;
    assert.deepEqual(list.map((x) => [x.id, x.stopped]), [['2026-11-30', true], ['2026-11-29', false]]);
    assert.equal(json(await get(app, '/api/experiments/2026-11-30')).stopped, true);
    assert.equal(json(await get(app, '/api/experiments/2026-11-29')).stopped, false);
  } finally {
    await app.close();
  }
});
