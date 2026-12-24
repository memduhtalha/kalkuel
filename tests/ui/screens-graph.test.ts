import { describe, expect, test, vi } from 'vitest';

vi.stubGlobal('Worker', class { postMessage() {} });
vi.stubGlobal('window', { setTimeout: () => 0 });
vi.stubGlobal('addEventListener', () => {});
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
vi.mock('mathlive', () => ({ MathfieldElement: class {}, convertLatexToMarkup: String }));
const { around, arrivals } = await import('../../src/ui/screens/Graph');

test('was aus dem Rechnen kommt, wird gewählt, auch wenn es schon dastand', () => {
  expect(arrivals(['x^2-4', 'x'], ['x^2-4', 'x'], new Set(['x^2-4']))).toEqual([0]);
  expect(arrivals(['x', 'x^2-4'], ['x'], new Set(['x^2-4']))).toEqual([1]);
});
test('beide Seiten einer Gleichung', () => expect(arrivals(['x', 'x^2', '5x-6'], ['x'], new Set(['x^2', '5x-6']))).toEqual([1, 2]));
test('Neues aus Tabelle oder Statistik zählt auch ohne Ansage, Altes und Leeres nicht', () => {
  expect(arrivals(['x', '2x+1', ''], ['x'], new Set())).toEqual([1]);
  expect(arrivals(['x', ''], ['x'], new Set())).toEqual([]);
});
describe('Ausschnitt um die Schnittpunkte', () => {
  test('x² = x + 12: −3 und 4 im Bild, die Nullstelle −12 der rechten Seite nicht', () => {
    const w = around((x) => x * x, (x) => x + 12)!;
    expect(w.x0).toBeGreaterThan(-8); expect(w.x0).toBeLessThan(-3); expect(w.x1).toBeGreaterThan(4);
    expect(w.y0).toBeLessThan(0); expect(w.y1).toBeGreaterThan(16); expect(w.y1).toBeLessThan(30);
  });
  test('ein Schnittpunkt weit draußen', () => { const w = around((x) => 2 * x, () => 100)!; expect(w.x0).toBeLessThan(50); expect(w.x1).toBeGreaterThan(50); expect(w.y1).toBeGreaterThan(100); });
  test('kein Schnittpunkt', () => expect(around((x) => x * x, () => -1)).toBeNull());
});
