import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const vendorFile = (name: string) => fileURLToPath(new URL(`../public/pyodide/${name}`, import.meta.url));
const wheels = { sympy: 'sympy-1.14.0-py3-none-any.whl', mpmath: 'mpmath-1.4.1-py3-none-any.whl' };

describe('public/pyodide', () => {
  it.each([
    'pyodide.mjs',
    'pyodide.asm.mjs',
    'pyodide.asm.wasm',
    'python_stdlib.zip',
    'pyodide-lock.json',
    ...Object.values(wheels),
  ])('enthält %s', (name) => {
    expect(existsSync(vendorFile(name)), `${name} fehlt, bitte "npm run vendor" ausführen`).toBe(true);
  });

  it.each(Object.entries(wheels))('%s passt zur Prüfsumme der Lockdatei', (pkg, name) => {
    const lock = JSON.parse(readFileSync(vendorFile('pyodide-lock.json'), 'utf8'));
    expect(lock.packages[pkg].file_name).toBe(name);
    const sha256 = createHash('sha256').update(readFileSync(vendorFile(name))).digest('hex');
    expect(sha256).toBe(lock.packages[pkg].sha256);
  });
});
