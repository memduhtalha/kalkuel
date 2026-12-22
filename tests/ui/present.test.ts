import { afterEach, expect, test } from 'vitest';
import { canonical } from '../../src/core/parse';
import { localLatex, NORMAL, numberFormat } from '../../src/core/format';
import { plainText, present } from '../../src/ui/result';

const at = (set: Partial<typeof NORMAL>) => { numberFormat.value = { ...NORMAL, ...set }; };
afterEach(() => { numberFormat.value = NORMAL; });
const eighth = { latex: '\\frac{1}{8}', approx: ['0.125', '0'] as [string, string], plusC: false };
const big = { latex: '1234567', approx: ['1234567', '0'] as [string, string], plusC: false };

test('Gleich nur, wenn wirklich nichts gerundet ist', () => {
  expect(present(eighth, false).side).toBe('= 0{,}125');
  at({ mode: 'fix', digits: 2 });
  expect(present(eighth, false).side).toBe('\\approx 0{,}13');
});
test('ganze Zahlen folgen dem Zahlenformat', () => {
  expect(present(big, false).main).toBe('1234567');
  at({ group: true });
  expect(present(big, false).main).toBe('1\\,234\\,567');
  at({ mode: 'sci', digits: 2 });
  expect(present(big, false).main).toBe('\\approx 1{,}23\\cdot10^{6}');
});
test('Zwischenablage: ohne Lücken und mit echtem Minus', () => {
  at({ group: true });
  expect(plainText({ latex: null, approx: ['-1234567.5', '0'], plusC: false })).toBe('-1234567,5');
  expect(plainText({ latex: null, approx: ['1.5e-10', '0'], plusC: false })).toBe('1,5E-10');
});
test('Anzeige und Speicherform mit Punkt', () => {
  at({ decimal: '.' });
  const typed = '\\operatorname{gcd}(1.5,18)\\;2';
  expect(localLatex(canonical(typed))).toBe(typed);
});
