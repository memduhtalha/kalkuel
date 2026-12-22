import { expect, test } from 'vitest';
import { formatBase, parseBase, resizeTo } from '../../src/core/bits';

test('liest und schreibt alle Basen', () => {
  expect(parseBase('B6', 16, 8)).toBe(182n);
  expect(parseBase('0x b6', 16, 8)).toBe(182n);
  expect(parseBase('−74', 10, 8)).toBe(182n);
  expect(formatBase(182n, 2, 8, false)).toBe('1011 0110');
  expect(formatBase(182n, 10, 8, true)).toBe('−74');
  expect(formatBase(0xdeadbeefn, 16, 32, false)).toBe('DEAD BEEF');
});
test('Verbreitern behält mit Vorzeichen den Wert', () => {
  expect(resizeTo(200n, 8, 16, true)).toBe(0xffc8n);
  expect(resizeTo(200n, 8, 16, false)).toBe(200n);
  expect(resizeTo(4660n, 16, 8, false)).toBe(52n);
});
test('weist Unpassendes ab', () => {
  expect(parseBase('256', 10, 8)).toBeNull();
  expect(parseBase('1.5', 10, 8)).toBeNull();
  expect(parseBase('-129', 10, 8)).toBeNull();
  expect(parseBase('12', 2, 8)).toBeNull();
  expect(parseBase('', 10, 8)).toBeNull();
});
