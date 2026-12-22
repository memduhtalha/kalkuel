// Schreibt public/licenses.txt: Lizenzen aller Bausteine, die in der fertigen App stecken.
// Mit --check wird nichts geschrieben, sondern nur geprüft, ob die Datei noch stimmt (für CI).
// Nötig sind node_modules (npm ci) und cargo; fehlende Rust-Pakete lädt cargo metadata selbst.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const ALLOWED = /MIT|Apache-2\.0|BSD|ISC|Zlib|Unicode|MPL-2\.0|CC0|Unlicense|0BSD|CDLA-Permissive|PSF|OFL|BSL-1\.0/;
/** @type {{name: string, license: string, source: string, texts: string[]}[]} */
const parts = [];
const textsIn = (dir) =>
  readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice|unlicense)/i.test(f) && !f.endsWith('.spdx'))
    .flatMap((f) => { try { return [readFileSync(join(dir, f), 'utf8').trim()]; } catch { return []; } });

const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
// Nur für Node, nicht in der App: ws und die Typen für emscripten.
const notShipped = new Set(['ws', '@types/emscripten', 'pyodide']);
for (const [path, info] of Object.entries(lock)) {
  const name = path.replace('node_modules/', '');
  if (!path || info.dev || notShipped.has(name)) continue;
  parts.push({ name: `${name} ${info.version}`, license: info.license, source: `https://www.npmjs.com/package/${name}`, texts: textsIn(join(root, path)) });
}

const cargo = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', join(root, 'src-tauri/Cargo.toml')], { maxBuffer: 1e9, encoding: 'utf8' }));
const nodes = new Map(cargo.resolve.nodes.map((n) => [n.id, n]));
const used = new Set();
const walk = (id) => {
  if (used.has(id)) return;
  used.add(id);
  for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) walk(d.pkg);
};
walk(cargo.resolve.root);
for (const p of cargo.packages) {
  if (!used.has(p.id) || p.id === cargo.resolve.root) continue;
  parts.push({ name: `${p.name} ${p.version}`, license: p.license ?? 'unbekannt', source: p.repository ?? `https://crates.io/crates/${p.name}`, texts: textsIn(dirname(p.manifest_path)) });
}

const extra = join(root, 'scripts/licenses');
for (const [name, license, source, file] of [
  ['Pyodide 314.0.8', 'MPL-2.0', 'https://github.com/pyodide/pyodide', 'MPL-2.0.txt'],
  ['CPython (in Pyodide)', 'PSF-2.0', 'https://github.com/python/cpython', 'PSF-2.0.txt'],
  ['SymPy 1.14.0', 'BSD-3-Clause', 'https://github.com/sympy/sympy', 'sympy.txt'],
  ['mpmath 1.4.1', 'BSD-3-Clause', 'https://github.com/mpmath/mpmath', 'mpmath.txt'],
  ['KaTeX-Schriften (in MathLive)', 'MIT', 'https://github.com/KaTeX/katex-fonts', 'katex.txt'],
]) parts.push({ name, license, source, texts: existsSync(join(extra, file)) ? [readFileSync(join(extra, file), 'utf8').trim()] : [] });

// Manche Pakete nennen nur den Namen der Lizenz. Dann kommt der übliche Text mit den genannten Urhebern dazu.
const authors = new Map(cargo.packages.map((p) => [`${p.name} ${p.version}`, p.authors.map((a) => a.replace(/\s*<.*>/, '')).join(', ')]));
const template = (file, name) => readFileSync(join(extra, file), 'utf8').trim().replace('{{owner}}', authors.get(name) || `the authors of ${name.split(' ')[0]}`);
for (const p of parts.filter((p) => p.texts.length === 0)) {
  if (/MIT/.test(p.license)) p.texts.push(template('MIT.txt', p.name));
  else if (/BSD-3/.test(p.license)) p.texts.push(template('BSD-3-Clause.txt', p.name));
  else if (/MPL-2/.test(p.license)) p.texts.push(template('MPL-2.0.txt', p.name));
}

const bad = parts.filter((p) => !ALLOWED.test(p.license) || (/GPL/.test(p.license) && !/ OR /i.test(p.license)));
const missing = parts.filter((p) => p.texts.length === 0);
// Gleiche Texte nur einmal abdrucken.
const byText = new Map();
for (const p of parts) for (const t of p.texts) byText.set(t, [...(byText.get(t) ?? []), p.name]);
const text = [
  'Kalkül enthält freie Software anderer Autorinnen und Autoren. Danke dafür.', '',
  ...parts.map((p) => `${p.name}  |  ${p.license}  |  ${p.source}`), '',
  ...[...byText].flatMap(([t, names]) => ['='.repeat(72), names.join(', '), '='.repeat(72), t, '']),
].join('\n');
const target = join(root, 'public/licenses.txt');
const check = process.argv.includes('--check');
// Git kann Zeilenenden umschreiben, das zählt nicht als Unterschied.
const lines = (s) => s.replaceAll('\r\n', '\n');
const stale = check && (!existsSync(target) || lines(readFileSync(target, 'utf8')) !== lines(text));
if (!check) writeFileSync(target, text);
console.log(`${parts.length} Bausteine, ${byText.size} Lizenztexte, ${(text.length / 1024).toFixed(0)} KB`);
console.log('Arten:', [...new Set(parts.map((p) => p.license))].join(' | '));
if (missing.length) console.log('Ohne eigenen Text:', missing.map((p) => `${p.name} (${p.license})`).join(', '));
if (bad.length) { console.error('Nicht erlaubt:', bad.map((p) => `${p.name} (${p.license})`).join(', ')); process.exit(1); }
if (stale) { console.error('public/licenses.txt ist veraltet, bitte "npm run licenses" ausführen und die Datei mit einchecken.'); process.exit(1); }
