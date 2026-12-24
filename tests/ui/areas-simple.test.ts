import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { EN } from '../../src/i18n';

vi.stubGlobal('Worker', class { postMessage() {} });
vi.stubGlobal('window', { setTimeout: () => 0 });
vi.stubGlobal('addEventListener', () => {});
vi.mock('mathlive', () => ({ MathfieldElement: class {}, convertLatexToMarkup: String }));
const { complete } = await import('../../src/ui/screens/Solve');
const { fitText } = await import('../../src/ui/screens/Hex');
const { glance } = await import('../../src/ui/views/Insight');

test('ohne rechte Seite ist null gemeint', () => {
  expect(['x^2-4', 'x^2-4=', 'x^2-4= ', 'x=2', '', ' '].map(complete)).toEqual(['x^2-4=0', 'x^2-4=0', 'x^2-4=0', 'x=2', '', ' ']);
});
test('Zahlen stehen groß da und bleiben lesbar', () => {
  expect([3, 19, 79].map(fitText)).toEqual([1.6, 27 / 19, 0.9]);
});
test('Einblick zeigt zuerst vier Zeilen, für eine einzige mehr lohnt sich das Aufklappen nicht', () => {
  const n = (k: number, all = false) => glance(Array.from({ length: k }, (_, i) => i), all).length;
  expect([n(3), n(5), n(6), n(12), n(12, true)]).toEqual([3, 5, 4, 4, 12]);
});
test.each(['screens/Solve', 'screens/Matrix', 'screens/Python', 'views/Steps', 'views/Insight', 'views/UnitPicker'])('%s: Beschriftungen passen auf die Tasten', (file) => {
  // Was hinter „Mehr“ steht, darf länger sein.
  const code = readFileSync(`src/ui/${file}.tsx`, 'utf8').split('\n').filter((l) => !l.includes('more: true')).join('\n');
  const labels = [...code.matchAll(/label: (?:[^,\n]*? \? )?t\('([^']+)'/g)].map((m) => m[1]!);
  expect(labels.length).toBeGreaterThan(0);
  expect(labels.flatMap((l) => [l, EN[l] ?? '']).map((l) => l.replace('{name}', 'A')).filter((l) => l.length > 11)).toEqual([]);
});
