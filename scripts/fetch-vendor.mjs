// Legt Pyodide und SymPy nach public/pyodide, damit das Programm ohne Internet läuft.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = new URL('../node_modules/pyodide/', import.meta.url);
const target = new URL('../public/pyodide/', import.meta.url);
const coreFiles = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
const wheels = ['sympy', 'mpmath'];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

await mkdir(target, { recursive: true });
for (const name of coreFiles) await copyFile(new URL(name, source), new URL(name, target));

const { version } = JSON.parse(await readFile(new URL('package.json', source), 'utf8'));
const { packages } = JSON.parse(await readFile(new URL('pyodide-lock.json', source), 'utf8'));

for (const name of wheels) {
  const { file_name: fileName, sha256: expected } = packages[name];
  const file = new URL(fileName, target);

  const existing = await readFile(file).catch(() => null);
  if (existing && sha256(existing) === expected) {
    console.log(`${fileName}: vorhanden`);
    continue;
  }

  const url = `https://cdn.jsdelivr.net/pyodide/v${version}/full/${fileName}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = sha256(bytes);
  if (actual !== expected) throw new Error(`${fileName}: Prüfsumme ${actual}, erwartet ${expected}`);

  // Erst vollständig schreiben, dann umbenennen: ein Abbruch hinterlässt keine halbe Datei.
  const partial = new URL(`${fileName}.part`, target);
  await writeFile(partial, bytes);
  await rename(partial, file);
  console.log(`${fileName}: geladen (${(bytes.length / 1e6).toFixed(1)} MB)`);
}
console.log(`Pyodide ${version} liegt in ${fileURLToPath(target)}`);
