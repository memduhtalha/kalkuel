import { expect, test } from 'vitest';
import { gridStep, pan, readWheel, specialPoints, toPixel, toWorld, zoomAt } from '../../src/ui/camera';

const cam = { x: 1, y: 2, scale: 0.02 };
const size = { w: 400, h: 300 };
const wheel = { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, shiftKey: false };

test('Zoom hält die Stelle unter dem Zeiger fest', () => {
  const before = toWorld(cam, size, 50, 80);
  const { px, py } = toPixel(zoomAt(cam, size, 50, 80, 0.5), size, before.x, before.y);
  expect(px).toBeCloseTo(50);
  expect(py).toBeCloseTo(80);
});
test('Verschieben folgt dem Zeiger', () => expect(toWorld(pan(cam, 30, 10), size, 30, 10)).toEqual(toWorld(cam, size, 0, 0)));

test('Mausrad zoomt, Touchpad verschiebt, Aufziehen zoomt', () => {
  expect(readWheel({ ...wheel, deltaY: 100, wheelDeltaY: -120 }, false)).toEqual({ kind: 'zoom', factor: 1.2 });
  expect(readWheel({ ...wheel, deltaY: 7, deltaX: 2, wheelDeltaY: -21 }, false)).toEqual({ kind: 'pan', dx: -2, dy: -7 });
  const pinch = readWheel({ ...wheel, deltaY: -5, ctrlKey: true, wheelDeltaY: 15 }, false);
  expect(pinch.kind === 'zoom' && pinch.factor < 1).toBe(true);
  expect(readWheel({ ...wheel, deltaY: 100, wheelDeltaY: -120 }, true).kind).toBe('pan');
});
test('Gitterabstand', () => {
  expect(gridStep(0.02, 50)).toBe(1);
  expect(gridStep(0.03, 50)).toBe(2);
});
test('besondere Punkte ohne Polstellen', () => {
  const ps = specialPoints([(x) => x ** 3 - 3 * x, (x) => x], -4, 4);
  const at = (kind: string) => ps.filter((p) => p.kind === kind).map((p) => Number(p.x.toFixed(4)));
  expect(at('extremum').sort()).toEqual([-1, 1]);
  expect(at('cross').sort((a, b) => a - b)).toEqual([-2, 0, 2]);
  expect(specialPoints([(x) => 1 / x], -4, 4)).toEqual([]);
});
import { curve } from '../../src/ui/camera';
test('Kurven: steil verbunden, Pole und Sprünge getrennt, Rand genau', () => {
  expect(curve((x) => 1000 * x, -6, 6, 400, 0.1)).toHaveLength(1);
  expect(curve((x) => 1 / x, -6.01, 6, 400, 0.1)).toHaveLength(2);
  const jump = curve((x) => Math.abs(x) / x, -6.01, 6, 400, 0.1);
  expect(jump).toHaveLength(2);
  const [root] = curve((x) => (x < 0 ? NaN : Math.sqrt(x)), -6.01, 6, 400, 0.1);
  expect(root![0]![0]).toBeCloseTo(0, 6);
  expect(root![0]![1]).toBeCloseTo(0, 3);
});
test('zu dichte Punkte einer Art fallen weg, andere bleiben', () => {
  const ps = specialPoints([(x) => Math.sin(50 * x), (x) => x - 1], -4, 4);
  expect(ps.some((p) => p.kind === 'zero' && Math.abs(p.x - 1) < 1e-6)).toBe(true);
  expect(ps.length).toBeLessThan(60);
});
