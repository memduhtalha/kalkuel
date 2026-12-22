import { expect, test } from 'vitest';
import { nearest } from '../../src/ui/nav';

const box = (left: number, top: number, width = 40, height = 20) => ({ left, top, right: left + width, bottom: top + height });
const grid = [box(0, 0), box(50, 0), box(100, 0), box(0, 30), box(50, 30)];

test('rechts und links bleiben in der Zeile', () => {
  expect(nearest('right', grid[0]!, grid)).toBe(1);
  expect(nearest('right', grid[2]!, grid)).toBe(-1);
  expect(nearest('left', grid[4]!, grid)).toBe(3);
});
test('hoch und runter nehmen die nächste Zeile an gleicher Stelle', () => {
  expect(nearest('down', grid[1]!, grid)).toBe(4);
  expect(nearest('up', grid[4]!, grid)).toBe(1);
  expect(nearest('down', grid[2]!, grid)).toBe(4);
});
test('eine breite Zeile erreicht man von überall', () => expect(nearest('down', grid[2]!, [box(0, 30, 200)])).toBe(0));
test('unten ist Schluss', () => expect(nearest('down', grid[3]!, grid)).toBe(-1));
