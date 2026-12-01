// A test plug-in whose module throws when it is imported.
globalThis.throwsOnImport = (globalThis.throwsOnImport ?? 0) + 1;
throw new Error('throws-on-import: refused to load');
