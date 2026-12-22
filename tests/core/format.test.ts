import { afterEach, expect, test } from 'vitest';
import { approxLatex, approxText, numberFormat, NORMAL } from '../../src/core/format';

afterEach(() => { numberFormat.value = NORMAL; });
const show = (v: string, set: Partial<typeof NORMAL>) => { numberFormat.value = { ...NORMAL, ...set }; return approxText([v, '0']).replaceAll('\u202f', ' '); };

test.each<[string, Partial<typeof NORMAL>, string]>([
  ['1234.5678', {}, '1234,5678'], ['1234.5678', { decimal: '.' }, '1234.5678'],
  ['1234567.891', { group: true }, '1 234 567,891'], ['1234', { group: true }, '1234'],
  ['2.5', { mode: 'fix', digits: 2 }, '2,50'], ['0.005', { mode: 'fix', digits: 2 }, '0,01'], ['999.996', { mode: 'fix', digits: 2 }, '1000,00'],
  ['-0.001', { mode: 'fix', digits: 2 }, '0,00'], ['12', { mode: 'fix', digits: 0 }, '12'],
  ['123456', { mode: 'sci', digits: 3 }, '1,235·10^5'], ['0.00012', { mode: 'sci', digits: 2 }, '1,20·10^−4'],
  ['123456', { mode: 'eng', digits: 3 }, '123,456·10^3'], ['0.00012', { mode: 'eng', digits: 1 }, '120,0·10^−6'], ['5', { mode: 'eng', digits: 0 }, '5'],
  ['1e25', { mode: 'fix', digits: 2 }, '1,00·10^25'],
])('%s mit %o', (v, set, text) => expect(show(v, set)).toBe(text));
test('LaTeX', () => {
  numberFormat.value = { ...NORMAL, decimal: '.', group: true };
  expect(approxLatex(['12345.5', '0'])).toBe('12\\,345.5');
});
