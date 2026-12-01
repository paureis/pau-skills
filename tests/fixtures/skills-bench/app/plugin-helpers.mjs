// Shared setup for the Skills Bench plug-in tests (tests/skills-bench-app-plugin*.test.mjs): the fixture plug-ins
// folder, an app started with explicit plugins and pluginsState options (never the repository's own plugins folder),
// plug-in folders made in a sandbox, and a listing of a folder tree with each entry's kind, size and link target, to
// compare a vault before and after. It imports helpers.mjs, so the chat fake and TMPDIR are set in process.env.
import { cpSync, lstatSync, mkdirSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPFIX, appSandbox, start, get, send, json, copyExperiment } from './helpers.mjs';

export const PLUGINS = join(APPFIX, 'plugins');
export const DEMO = join(PLUGINS, 'demo-export');
export { appSandbox, start, get, send, json, copyExperiment };

/** A sandbox with the 2026-11-29 experiment, an empty vault and a state file path: { ...s, vault, state }. */
export function pluginSandbox() {
  const s = appSandbox();
  copyExperiment(s, '2026-11-29');
  s.vault = join(s.dir, 'vault');
  mkdirSync(s.vault);
  s.state = join(s.dir, 'plugins-state.json');
  return s;
}

/** The app of a sandbox with a plug-ins folder (the fixtures by default) and the sandbox state file. */
export const startWith = (s, options = {}) => start(s, { plugins: PLUGINS, pluginsState: s.state, ...options });

/** A plug-ins folder in the sandbox holding a copy of each named fixture plug-in: its path. */
export function pluginsCopy(s, names, folder = 'plugins') {
  const dir = join(s.dir, folder);
  mkdirSync(dir, { recursive: true });
  for (const n of names) cpSync(join(PLUGINS, n), join(dir, n), { recursive: true });
  return dir;
}

/** Writes a plug-in folder: a manifest (an object, or text as it is) and a server module. */
export function writePlugin(dir, name, manifest, server = "export const contract = 'skills-bench-plugin/1';\nexport function exportFiles() { return { files: [], skipped: [] }; }\n") {
  const folder = join(dir, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'manifest.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest, null, 2));
  if (server !== null) writeFileSync(join(folder, 'server.mjs'), server);
  return folder;
}

/** A good manifest for a plug-in named `name`, with `patch` over it. */
export const manifestOf = (name, patch = {}) => ({
  format: 'skills-bench-plugin/1', name, title: 'A test plug-in', version: '1.0.0', description: 'For tests.', server: 'server.mjs',
  settings: [{ id: 'vault', type: 'folder', label: 'Vault folder', help: '' }],
  panel: { title: 'Test', text: 'A panel.' },
  export: { label: 'Export', scopes: ['experiment', 'task'], target: 'vault', folder: 'skills-bench' },
  ...patch,
});

/** Every entry under dir as "<rel> <kind> <size or link target>", in code-unit order. */
export function tree(dir) {
  const out = [];
  const walk = (d, prefix) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const rel = prefix ? `${prefix}/${n}` : n;
      const st = lstatSync(p);
      if (st.isSymbolicLink()) out.push(`${rel} link ${readlinkSync(p)}`);
      else if (st.isDirectory()) { out.push(`${rel} dir`); walk(p, rel); } else out.push(`${rel} file ${st.size}`);
    }
  };
  walk(dir, '');
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Turns demo-export on and sets its vault: the app's answers. */
export async function enableDemo(app, vault, name = 'demo-export') {
  const on = await send(app, `/api/plugins/${name}/enabled`, { enabled: true });
  const set = vault ? await send(app, `/api/plugins/${name}/settings`, { settings: { vault } }) : null;
  return { on, set };
}
