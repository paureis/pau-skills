// A test exporter for the Skills Bench plug-in tests. It counts its imports and keeps each exportFiles input on
// globalThis.demoExport, and returns one note per skill in scope plus a copy of each run's result.json and
// transcript.jsonl. globalThis.demoExport.mode makes it misbehave: 'throw', 'bad-path', 'case-dup', 'bad-last',
// 'outside-scope', 'not-object', 'bad-skipped'. globalThis.demoExport.gate, a promise, holds it until it settles.
const g = (globalThis.demoExport ??= { imports: 0, calls: [], mode: null, gate: null });
g.imports += 1;

export const contract = 'skills-bench-plugin/1';

export async function exportFiles(input) {
  g.calls.push(input);
  if (g.gate) await g.gate;
  if (g.mode === 'throw') throw new Error(`demo failed ${'x'.repeat(400)}`);
  if (g.mode === 'not-object') return [];
  const id = input.scope.experiment;
  const files = [];
  for (const s of input.skills) {
    files.push({ path: ['notes', s.name, `${s.name}--${id}.md`], text: `# ${s.name} in ${id}\n` });
    for (const t of s.tasks) {
      for (const r of t.runs) {
        for (const name of ['result.json', 'transcript.jsonl']) {
          files.push({ path: ['raw', id, s.name, t.task, r.arm, String(r.n), name], copy: { skill: s.name, task: t.task, arm: r.arm, n: r.n, name } });
        }
      }
    }
  }
  if (g.mode === 'bad-path') files.push({ path: ['..', 'x.md'], text: 'x' });
  // The first note's name with its stem in capitals: the same path once lower-cased.
  if (g.mode === 'case-dup') files.push({ path: files[0].path.map((p, i, all) => (i === all.length - 1 ? p.replace(/^[^.]+/, (x) => x.toUpperCase()) : p)), text: 'x' });
  if (g.mode === 'bad-last') files.push({ path: ['z.md'], text: 5 });
  if (g.mode === 'outside-scope') files.push({ path: ['raw', 'other.json'], copy: { skill: 'bug-fix', task: 'off-by-one', arm: 'with', n: 1, name: 'result.json' } });
  const skipped = g.mode === 'bad-skipped' ? ['ok', ''] : ['demo: nothing left out'];
  return { files, skipped };
}
