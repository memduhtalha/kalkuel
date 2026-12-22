import { expect, test, vi } from 'vitest';
import { unit } from '../../src/core/units';

vi.stubGlobal('Worker', class { postMessage() {} });
vi.stubGlobal('window', { setTimeout: () => 0 });
vi.stubGlobal('addEventListener', () => {});
vi.mock('mathlive', () => ({ MathfieldElement: class {}, convertLatexToMarkup: String }));
const { link, power, reachOf, SAME, scaleTicks, slide } = await import('../../src/ui/screens/Units');
const u = (id: string) => unit(id)!;
const by = (x: number, dir: 1 | -1, id = 'km') => slide(x, dir, u(id));

test('Umrechnung als Gerade oder Kehrwert', () => {
  expect(link(u('mi'), u('km'))).toEqual({ a: 1.609344, b: 0, inverse: false });
  const f = link(u('degC'), u('degF'));
  expect(f.a).toBeCloseTo(1.8, 10);
  expect(f.b).toBeCloseTo(32, 10);
  expect(link(u('l100'), u('kml'))).toEqual({ a: 100, b: 0, inverse: true });
});
test('Teilstriche: gleiche Größen liegen übereinander', () => {
  const top = scaleTicks(SAME, 1, 1.6, 12);
  expect(top.find((k) => k.v === 1)!.at).toBe(0);
  expect(top.filter((k) => k.size === 2).map((k) => k.v)).toEqual([-0.5, 0, 0.5, 1, 1.5, 2, 2.5]);
  // 1,5 km liegen bei 0,932 mi.
  expect(scaleTicks(link(u('mi'), u('km')), 1, 1.6, 12).find((k) => k.v === 1.5)!.at).toBeCloseTo((1.5 / 1.609344 - 1) / 1.6, 9);
});
test('umgekehrte Skala läuft rückwärts und bleibt überschaubar', () => {
  const ticks = scaleTicks(link(u('l100'), u('kml')), 5, 1.75, 12);
  expect(ticks.length).toBeGreaterThan(10);
  expect(ticks.length).toBeLessThan(200);
  expect(ticks[0]!.at).toBeGreaterThan(ticks.at(-1)!.at);
  expect(ticks.every((k) => Math.abs(k.at) <= 1.0001)).toBe(true);
});
test('nie zu viele Striche und keine bei unbrauchbaren Werten', () => {
  expect(scaleTicks(SAME, 1e200, 1e200, 40).length).toBeLessThan(601);
  expect(scaleTicks({ a: NaN, b: 0, inverse: false }, 1, 1, 10)).toEqual([]);
});
test('Reichweite', () => {
  expect(reachOf(0, u('km'), false)).toBe(1.6);
  expect(reachOf(250, u('km'), false)).toBe(160);
  expect(reachOf(1, u('degC'), false)).toBe(16);
});
test('große und kleine Zahlen bekommen eine Zehnerpotenz', () => {
  expect([0, 1, 99999, 1e5, 2.5e7, 0.02, 0.001, 1.6e-9].map(power)).toEqual([0, 0, 0, 3, 6, 0, -3, -9]);
});
test('Verschieben geht in Teilstrichen und wieder zurück', () => {
  expect(by(1, 1)).toBe(1.1);
  expect(by(1.1, -1)).toBe(1);
  expect(by(1, -1)).toBe(0.99);
  expect(by(9.9, 1)).toBe(10);
  expect(by(10, -1)).toBe(9.9);
  expect(by(10, 1)).toBe(11);
  expect(by(0, 1)).toBe(1);
  expect(by(1609.344, 1)).toBe(1700);
  expect(by(0, -1, 'degC')).toBe(-1);
  expect(by(36.6, 1, 'degC')).toBe(37.6);
});
