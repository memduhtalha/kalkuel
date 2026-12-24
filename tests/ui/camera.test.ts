import { expect, test } from 'vitest';
import { curve, framed, glide, gridStep, pan, readWheel, settledAt, toPixel, toWorld, zoomAt } from '../../src/ui/camera';

const cam = { x: 1, y: 2, sx: 0.02, sy: 0.02 };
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
test('Kurven: steil verbunden, Pole und Sprünge getrennt, Rand genau', () => {
  expect(curve((x) => 1000 * x, -6, 6, 400, 0.1)).toHaveLength(1);
  expect(curve((x) => 1 / x, -6.01, 6, 400, 0.1)).toHaveLength(2);
  const jump = curve((x) => Math.abs(x) / x, -6.01, 6, 400, 0.1);
  expect(jump).toHaveLength(2);
  const [root] = curve((x) => (x < 0 ? NaN : Math.sqrt(x)), -6.01, 6, 400, 0.1);
  expect(root![0]![0]).toBeCloseTo(0, 6);
  expect(root![0]![1]).toBeCloseTo(0, 3);
});
test('nur eine Achse zoomen', () => {
  const c = zoomAt(cam, size, 50, 80, 0.5, 'y');
  expect(c.sx).toBe(cam.sx);
  expect(c.sy).toBe(0.01);
  expect(toWorld(c, size, 50, 80).y).toBeCloseTo(toWorld(cam, size, 50, 80).y, 12);
});
test('Gleiten: die festgehaltene Stelle wandert unterwegs nicht', () => {
  const goal = zoomAt(cam, size, 50, 80, 0.2);
  const fixed = toWorld(cam, size, 50, 80);
  let c = cam;
  for (let i = 0; i < 40; i++) {
    c = glide(c, goal, 0.3);
    const { px, py } = toPixel(c, size, fixed.x, fixed.y);
    expect(px).toBeCloseTo(50, 6);
    expect(py).toBeCloseTo(80, 6);
  }
  expect(settledAt(c, goal, size)).toBe(true);
  expect(settledAt(cam, goal, size)).toBe(false);
});
test('Gleiten beim Verschieben', () => {
  const half = glide(cam, pan(cam, 100, 0), 0.5);
  expect(half.x).toBeCloseTo((cam.x + pan(cam, 100, 0).x) / 2, 12);
  expect(half.sx).toBe(cam.sx);
});
test('Ausschnitt füllt die Fläche', () => {
  const c = framed({ x0: -2, x1: 6, y0: 0, y1: 30 }, size);
  expect(toPixel(c, size, -2, 30)).toEqual({ px: 0, py: 0 });
  expect(toPixel(c, size, 6, 0)).toEqual({ px: 400, py: 300 });
});
test('Platz für den Term: der Ausschnitt beginnt darunter', () => {
  const c = framed({ x0: -2, x1: 6, y0: 0, y1: 30 }, size, 40);
  expect(toPixel(c, size, 0, 30).py).toBeCloseTo(40, 9);
  expect(toPixel(c, size, 0, 0).py).toBeCloseTo(300, 9);
});
