import { expect, test, vi } from 'vitest';

vi.stubGlobal('Worker', class { postMessage() {} });
vi.stubGlobal('window', { setTimeout: () => 0 });
vi.stubGlobal('addEventListener', () => {});
vi.mock('mathlive', () => ({ MathfieldElement: class {}, convertLatexToMarkup: String }));
const { nextColumns, nudge } = await import('../../src/ui/screens/Statistics');

test('F-Taste geht durch alle vier Spaltenbilder und wieder zum ersten', () => {
  const seen = [{ two: false, freq: false }];
  for (let i = 0; i < 4; i++) seen.push(nextColumns(seen.at(-1)!));
  expect(seen).toEqual([{ two: false, freq: false }, { two: true, freq: false }, { two: false, freq: true }, { two: true, freq: true }, { two: false, freq: false }]);
});
test('Verstellen rastet auf runde Werte ein', () => {
  expect(nudge('1', 0.1, -1)).toBe('0.9');
  expect(nudge('0.2', 0.1, 1)).toBe('0.3');
  expect(nudge('1.234', 0.1, 1)).toBe('1.3');
  expect(nudge('1.234', 0.1, -1)).toBe('1.2');
  expect(nudge('-0,1', 0.1, 1)).toBe('0');
});
test('Verstellen bleibt in den Grenzen, leere Felder beginnen am Anfangswert', () => {
  expect(nudge('0.99', 0.01, 1, { max: 0.99 })).toBe('0.99');
  expect(nudge('0', 1, -1, { min: 0 })).toBe('0');
  expect(nudge('', 5, 1, { start: 170 })).toBe('170');
  expect(nudge('abc', 1, 1)).toBe('0');
});
