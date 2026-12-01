// A test exporter that the tests leave off. It counts its imports and calls on globalThis.secondExport.
const g = (globalThis.secondExport ??= { imports: 0, calls: 0 });
g.imports += 1;

export const contract = 'skills-bench-plugin/1';

export function exportFiles(input) {
  g.calls += 1;
  return { files: [{ path: ['second.md'], text: `${input.scope.experiment}\n` }], skipped: [] };
}
