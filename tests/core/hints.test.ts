import { expect, test } from 'vitest';
import { nudgeGoal, shortest, solveFor } from '../../src/core/backwards';
import { evalFast } from '../../src/core/fast';
import { compare, hints } from '../../src/core/hints';
import { parse } from '../../src/core/parse';

const none = { vars: {}, ans: null };
const of = (latex: string, angle: 'rad' | 'deg' = 'rad') => { const r = parse(latex); if (!r.ok) throw new Error(latex); return hints(r.value, latex, none, angle); };

test('sin(30) in Rad weist auf Grad hin, sin(π/2) in Grad auf Rad', () => {
  expect(of('\\sin(30)')).toMatchObject([{ t: 'angle', angle: 'deg' }]);
  expect(of('\\sin(\\frac{\\pi}{2})', 'deg')).toMatchObject([{ t: 'angle', angle: 'rad', approx: ['1', '0'] }]);
});
test.each(['\\sin(2)', '\\sin(30°)', '\\sin(30\\pi)', '\\sin(1{,}5)', 'x+30', '\\arcsin(1)'])('kein Winkelhinweis: %s', (s) => { expect(of(s)).toEqual([]); });
test('6÷2(1+2) zeigt, wie es gelesen wird', () => {
  expect(of('6\\div2(1+2)')).toEqual([{ t: 'reading', latex: '6\\div\\left(2(1+2)\\right)' }]);
  expect(of('6\\div2(1+2)+1')).toEqual([{ t: 'reading', latex: '6\\div\\left(2(1+2)\\right)+1' }]);
  expect(of('1/2x')).toMatchObject([{ t: 'reading' }]);
});
test.each(['6\\div2\\cdot(1+2)', '6\\div(2(1+2))', '\\frac{6}{2(1+2)}', '6\\div2', '120\\mathrm{km}/2\\mathrm{h}'])('kein Lesehinweis: %s', (s) => { expect(of(s)).toEqual([]); });
test('Vergleich: Prozent in der Nähe, sonst Vielfaches', () => {
  expect([compare(80, 90), compare(100, 320), compare(100, 40), compare(0, 5), compare(-1, 2), compare(4, 4)]).toEqual([{ by: 'percent', value: 12.5 }, { by: 'times', value: 3.2 }, { by: 'percent', value: -60 }, null, null, null]);
});

const f = (make: (n: string) => string) => (n: number) => { const r = parse(make(n.toFixed(12))); return r.ok ? evalFast(r.value, none, 'rad') : NaN; };
test('Rückwärts findet die nächste Zahl', () => {
  const vat = f((n) => `${n}\\cdot1.19`);
  expect(shortest(vat, solveFor(vat, 48, 60)!, 60, 0.005)).toBe(50.42);
  const pct = f((n) => `200+${n}\\%`);
  expect(solveFor(pct, 19, 250)).toBeCloseTo(25, 9);
  const years = f((n) => `1000\\cdot1.03^{${n}}`);
  expect(solveFor(years, 10, 2000)).toBeCloseTo(23.4498, 3);
  const root = f((n) => `(${n}-5)^2`);
  expect(solveFor(root, 6, 4)).toBeCloseTo(7, 9);
});
test('Rückwärts erkennt Unerreichbares', () => {
  expect([solveFor(f((n) => `${n}^2+3`), 5, 1), solveFor(f((n) => `\\sin(${n})`), 1, 2), solveFor(f((n) => `100\\div${n}`), 8, 0)]).toEqual([null, null, null]);
});
test('Das Ziel rastet auf runde Werte ein', () => {
  expect([nudgeGoal(57.12, 0, 1), nudgeGoal(57.12, 0, -1), nudgeGoal(58, 0, 1), nudgeGoal(57.12, -1, 1), nudgeGoal(-0.5, 0, 1), nudgeGoal(-0.5, 0, -1), nudgeGoal(57, 1, 1)]).toEqual([58, 57, 59, 57.2, 0, -1, 60]);
});
