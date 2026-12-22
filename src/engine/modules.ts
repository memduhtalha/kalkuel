import type { PyodideAPI } from 'pyodide';

const SOURCES = import.meta.glob<string>('./*.py', { query: '?raw', import: 'default', eager: true });

/**
 * Legt alle Python-Dateien dieses Ordners als Module an und lädt nur exact.py.
 * Anfragen mit `kind: 'steps'` gehen an `run(req)` in steps.py; das Modul wird erst dann geladen.
 */
export function installCore(py: PyodideAPI): { evaluate: (request: string) => string; onText: (emit: (text: string) => void) => void } {
  const dir = '/kalkuel';
  py.FS.mkdirTree(dir);
  for (const [path, code] of Object.entries(SOURCES)) py.FS.writeFile(`${dir}/${path.slice(2)}`, code);
  py.runPython(`import sys; sys.path.insert(0, ${JSON.stringify(dir)})`);
  const core = py.pyimport('exact');
  return { evaluate: core.evaluate, onText: (emit) => { core.emit = emit; } };
}
