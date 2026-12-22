import { expect, test } from 'vitest';
import { type Angle, evalFast, type Env } from '../../src/core/fast';
import { approxLatex, approxText } from '../../src/core/format';
import { parse } from '../../src/core/parse';

const env: Env = { vars: { A: { t: 'num', v: '5' } }, ans: { t: 'num', v: '7' } };
const run = (latex: string, angle: Angle = 'rad', free = {}) => {
  const r = parse(latex);
  if (!r.ok) throw new Error(r.error.message);
  return evalFast(r.value, env, angle, free);
};

test.each<[string, number]>([
  [String.raw`\frac38+\frac{5}{12}`, 19 / 24], [String.raw`\sin(\pi)`, 0], [String.raw`\cos(\frac{\pi}{2})`, 0],
  [String.raw`\sqrt[3]{-8}`, -2], [String.raw`(-8)^{\frac13}`, -2], [String.raw`100+10\%`, 110], [String.raw`200-19\%`, 162], [String.raw`100+10\%+5`, 115], [String.raw`\operatorname{sgn}(-3)`, -1],
  [String.raw`\operatorname{arsinh}(0)`, 0], [String.raw`\operatorname{abrunden}(-2{,}5)`, -3], [String.raw`\operatorname{aufrunden}(2{,}1)`, 3], [String.raw`\operatorname{max}(3;9;4)`, 9], ['5!', 120],
  [String.raw`2\!\frac34`, 2.75], ['2A', 10], [String.raw`\mathrm{Ans}+1`, 8], [String.raw`\log_2(8)`, 3],
  [String.raw`\operatorname{mod}(-7;3)`, 2], [String.raw`\operatorname{nCr}(5;2)`, 10], [String.raw`\operatorname{ggT}(12;18)`, 6],
])('%s', (latex, value) => expect(run(latex)).toBeCloseTo(value, 12));
test('Grad', () => expect(run(String.raw`\sin(30)`, 'deg')).toBe(0.5));
test('Gon', () => expect(run(String.raw`\sin(100)`, 'gon')).toBe(1));
test('Gradzeichen gilt immer', () => {
  expect(run(String.raw`\sin(30°)`)).toBe(0.5);
  expect(run(String.raw`\sin(30°)`, 'deg')).toBe(0.5);
});
test('Zufall', () => {
  const v = run(String.raw`\operatorname{zufall}(1;6)`);
  expect([1, 2, 3, 4, 5, 6]).toContain(v);
});
test('freie Variable', () => expect(run('x^2', 'rad', { x: 3 })).toBe(9));
test.each([String.raw`\frac10`, String.raw`\sqrt{-4}`, String.raw`\tan(\frac{\pi}{2})`, 'x', String.raw`\frac{1}{5!-120}`])(
  '%s ist hier nicht berechenbar', (latex) => expect(run(latex)).toBeNaN());

test.each<[string, string]>([
  ['0.7916666666666666', '0,7916666667'], ['120', '120'], ['1e+21', '1·10^21'], ['-2.5', '−2,5'], ['0.005', '0,005'],
  ['9999999999.9', '1·10^10'], ['1.234e-7', '1,234·10^−7'], ['-0', '0'], ['0.30000000000000004', '0,3'],
])('%s als Text', (v, text) => expect(approxText([v, '0'])).toBe(text));
test('komplex', () => {
  expect(approxText(['5', '1'])).toBe('5+i');
  expect(approxText(['0', '-2'])).toBe('−2i');
  expect(approxLatex(['-1.5', '-2.5'])).toBe('-1{,}5-2{,}5i');
});
