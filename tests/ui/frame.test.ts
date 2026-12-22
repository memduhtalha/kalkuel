import { expect, test } from 'vitest';
import { frameFor } from '../../src/ui/frame';

test('zeigt alle Lösungen mit Rand', () => {
  const f = frameFor([2, 3], (x) => x * x, (x) => 5 * x - 6);
  expect(f.x0).toBeLessThan(2); expect(f.x1).toBeGreaterThan(3);
  expect(f.y0).toBeLessThan(4); expect(f.y1).toBeGreaterThan(9);
});
test('eine Lösung bei 0', () => expect(frameFor([0], (x) => x, () => 0)).toMatchObject({ x0: -2, x1: 2 }));
test('ein Pol reißt den Ausschnitt nicht auf', () => expect(frameFor([1], (x) => 1 / (x - 0.001), () => 1).y1).toBeLessThan(200));
test('gleiche Höhe überall bleibt darstellbar', () => { const f = frameFor([1], () => 5, () => 5); expect(f.y1).toBeGreaterThan(f.y0); });
