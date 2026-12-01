// Skills Bench engine: the registry of runner adapters. The engine takes its adapter from here, by the settings'
// `adapter` or `run --adapter <id>`, and never imports an adapter module itself. The interface: ../ADAPTERS.md.
import { claude } from './claude.mjs';
import { codex } from './codex.mjs';

/** Every adapter by id. A Map, so a name such as `constructor` or `__proto__` is never found on Object. */
export const ADAPTERS = new Map([[claude.id, claude], [codex.id, codex]]);

/** The adapter with this id, or an Error that lists the ids. */
export function adapterOf(id) {
  const adapter = ADAPTERS.get(id);
  if (!adapter) throw new Error(`adapter must be ${[...ADAPTERS.keys()].map((k) => `"${k}"`).join(' or ')}`);
  return adapter;
}

/** The auth of a new run without --auth: the settings' auth when the adapter takes it, else the adapter's first. */
export const defaultAuth = (adapter, settings) => (adapter.auths.includes(settings.auth) ? settings.auth : adapter.auths[0]);
