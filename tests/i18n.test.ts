import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { EN, message } from '../src/i18n';
import { AREAS } from '../src/ui/areas';
import { CATALOG, KEYS } from '../src/ui/keys';

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.includes('i18n'));
const unescape = (s: string) => s.replace(/\\(.)/g, '$1');
const missing = (texts: Iterable<string>) => [...new Set(texts)].filter((s) => /\p{L}{2}/u.test(s) && !(s in EN));

test.each(files)('%s ist ganz übersetzt', (file) => {
  const code = readFileSync(`src/${file}`, 'utf8');
  expect(missing([...code.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => unescape(m[1]!)))).toEqual([]);
});
test('Meldungen des exakten Kerns sind übersetzt', () => {
  const code = readdirSync('src/engine').filter((f) => f.endsWith('.py')).map((f) => readFileSync(`src/engine/${f}`, 'utf8')).join('\n');
  const texts = [...code.matchAll(/(?:CalcError\("\w+",|notes\.add\(|"text"\] =|"message":|RuntimeError\()\s*"([^"]+)"/g)].map((m) => m[1]!);
  expect(texts.length).toBeGreaterThan(20);
  expect(missing(texts)).toEqual([]);
});
test('Tasten, Bereiche und Suche sind übersetzt', () => {
  expect(missing(AREAS.flatMap((a) => [a.name, a.hint]))).toEqual([]);
  expect(missing(CATALOG.map((f) => f.hint))).toEqual([]);
  expect(missing([...KEYS.values()].flatMap((k) => [k.name, k.second?.name ?? '']).filter((n) => !/^(sin|cos|tan)$/.test(n)))).toEqual([]);
});
test('kein Text hat zwei verschiedene Übersetzungen', () => {
  const seen = new Map<string, string>();
  const files = import.meta.glob<{ default: Record<string, string> }>('../src/i18n/en/*.ts', { eager: true });
  const twice = Object.values(files).flatMap((m) => Object.entries(m.default)).filter(([de, en]) => { const old = seen.get(de); seen.set(de, en); return old !== undefined && old !== en; });
  expect(twice).toEqual([]);
});
test('Platzhalter stimmen in beiden Sprachen überein', () => {
  const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [de, en] of Object.entries(EN)) expect(names(en), de).toEqual(names(de));
});
test('Meldung mit Werten', () => expect(message({ message: '{name} geht nur mit ganzen Zahlen.', args: { name: 'ggT' } })).toBe('ggT geht nur mit ganzen Zahlen.'));
