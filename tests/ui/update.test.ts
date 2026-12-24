import { expect, test, vi } from 'vitest';

vi.stubGlobal('Worker', class { postMessage() {} });
vi.stubGlobal('window', { setTimeout: () => 0 });
const { due, isNewer } = await import('../../src/ui/update');

test('Versionen zählen Zahl für Zahl', () => {
  expect([isNewer('0.10.0', '0.9.1'), isNewer('1.0.0', '0.9.9'), isNewer('0.9.1', '0.9.1'), isNewer('0.9.0', '0.9.1'), isNewer('', '0.9.1')]).toEqual([true, true, false, false, false]);
});
test('höchstens einmal am Tag, nie wenn abgeschaltet, auch nach verstellter Uhr', () => {
  const day = 86_400_000;
  expect([due({ auto: true, last: 0, known: '' }, 5 * day), due({ auto: true, last: 4.5 * day, known: '' }, 5 * day), due({ auto: false, last: 0, known: '' }, 5 * day), due({ auto: true, last: 9 * day, known: '' }, 5 * day)]).toEqual([true, false, false, true]);
});
