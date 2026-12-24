import { describe, expect, test } from 'vitest';
import { fromText } from '../../src/core/paste';
import { parse } from '../../src/core/parse';
import { evalFast } from '../../src/core/fast';

const value = (text: string, decimal = ',') => {
  const p = fromText(text, decimal);
  if (!p || 'fail' in p) return p;
  const r = parse(p.latex);
  return r.ok ? Number(evalFast(r.value, { vars: {}, ans: null }, 'rad').toPrecision(10)) : r.error;
};
test.each([
  ['2^10 - 24', 1000], ['3 x 4', 12], ['1.234,56 €', 1234.56], ['1,234.56', 1234.56], ['$1.23 + 1', 2.23], ['1.234', 1234], ['1.5', 1.5], ['0.125', 0.125], ['3,14', 3.14],
  ['1 234 567,8', 1234567.8], ['1.234.567', 1234567], ['12,50\n7,30\n4,20', 24], ['Preis\n10 €\n-2,5 €\n', 7.5], ['1\t2\t3', 6], ['=5*3', 15], ['5+3=', 8], ['sqrt(16)+2²', 8], ['2^(1+2)', 8], ['2**-1', 0.5],
  ['10 : 4', 2.5], ['200 + 19 %', 238], ['−5 + 3', -2], ['sin(0)+cos(0)', 1], ['2*pi', 6.283185307], ["1'000'000", 1e6],
])('%s', (text, want) => { expect(value(text)).toBe(want); });
test('mit Dezimalpunkt', () => { expect([value('1,234', '.'), value('1.234', '.'), value('1.234,56', '.')]).toEqual([1234, 1.234, 1234.56]); });
describe('kein Raten', () => {
  test('Zellbezug, Text und Riesenspalten sagen, dass es nicht geht', () => {
    expect([fromText('=A1+5', ','), fromText('a\nb\nc', ','), fromText('1\n'.repeat(500), ',')]).toEqual([{ fail: 'unclear' }, { fail: 'unclear' }, { fail: 'long' }]);
  });
  test('LaTeX bleibt dem Feld', () => { expect(fromText('\\frac{1}{2}', ',')).toBeNull(); });
});
test('Einheiten bleiben Einheiten, Buchstaben bleiben Variablen', () => {
  expect([fromText('120 km/h', ','), fromText('5 m^2', ','), fromText('3x + 1', ',')]).toEqual([{ latex: '120\\,\\mathrm{km}/\\mathrm{h}' }, { latex: '5\\,\\mathrm{m}^{2}' }, { latex: '3x+1' }]);
});
