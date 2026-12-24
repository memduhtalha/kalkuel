import { expect, test, vi } from 'vitest';

vi.stubGlobal('Worker', class { postMessage() {} });
vi.stubGlobal('window', { setTimeout: () => 0 });
vi.stubGlobal('addEventListener', () => {});
vi.mock('mathlive', () => ({ MathfieldElement: class {}, convertLatexToMarkup: String }));
const { fitDigits, rescale, xAt, xDigits } = await import('../../src/ui/screens/Table');

test('Zeilen in beide Richtungen ohne Rundungsrauschen', () => {
  expect([-4, -3, 0, 3, 7].map((n) => xAt(-0.3, 0.1, n))).toEqual([-0.7, -0.6, -0.3, 0, 0.4]);
  expect(xAt(-5, 1, 100_000)).toBe(99_995);
  expect(xAt(0, Math.PI / 6, 6)).toBe(Math.PI);
});
test('Schritt ändern lässt die Cursorzeile stehen', () => {
  expect(rescale({ start: '0', step: '1', n: 3 }, 0.5, 3, 1)).toEqual({ start: '0', step: '0.5', n: 6 });
  expect(rescale({ start: '0', step: '1', n: 4 }, 2, 4, 1)).toEqual({ start: '0', step: '2', n: 2 });
  // Zeile 3 gibt es mit doppeltem Schritt nicht mehr: Von hier aus geht es weiter.
  expect(rescale({ start: '0', step: '1', n: 3 }, 2, 3, 1)).toEqual({ start: '3', step: '2', n: 0 });
});
test('Zahlen werden nur so weit gekürzt, wie die Spalte es verlangt', () => {
  expect(fitDigits(1 / 3, 20)).toBeCloseTo(1 / 3, 9);
  expect(fitDigits(1 / 3, 8)).toBe(0.33333);
  expect(fitDigits(-1234.5678, 8)).toBe(-1234.57);
  expect(fitDigits(1.23456789e-12, 10)).toBe(1.235e-12);
  expect(fitDigits(0, 5)).toBe(0);
  expect(fitDigits(NaN, 5)).toBeNaN();
});
test('benachbarte große x bleiben unterscheidbar', () => {
  expect([9999999998, 9999999999, 10000000001, -5, 0].map(xDigits)).toEqual(['9999999998', '9999999999', '10000000001', '−5', '0']);
  expect(xDigits(-1234567890123)).toBe('−1234567890123');
  expect(xDigits(0.1 + 0.2)).toBe('0,3');
  expect(xDigits(1e15)).toBe('');
});
