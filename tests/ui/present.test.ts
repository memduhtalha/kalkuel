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

const S = String.raw;
const show = (latex: string, approx: string, decimal = false) => { const { main, side } = present({ latex, approx: [approx, '0'], plusC: false }, decimal); return [main, side]; };
test('mit Einheit', () => {
  expect(show(S`784{,}8\,\mathrm{N}`, '784.8')).toEqual([S`784{,}8\,\mathrm{N}`, '']);
  expect(show(S`784{,}8\,\mathrm{N}`, '784.8', true)).toEqual([S`784{,}8\,\mathrm{N}`, S`= \frac{3924}{5}`]);
  expect(show(S`\frac{100}{3}\,\mathrm{m}/\mathrm{s}`, '33.33333333333333')).toEqual([S`\approx 33{,}33333333\,\mathrm{m}/\mathrm{s}`, '']);
  expect(show(S`\frac{100}{3}\,\mathrm{m}/\mathrm{s}`, '33.33333333333333', true)).toEqual([S`\approx 33{,}33333333\,\mathrm{m}/\mathrm{s}`, S`= \frac{100}{3}`]);
  expect(show(S`0{,}500000000000000\,\mathrm{km}`, '0.5')[0]).toBe(S`\approx 0{,}5\,\mathrm{km}`);
  expect(show(S`5\,\mathrm{km}`, '5')).toEqual([S`5\,\mathrm{km}`, '']);
  at({ mode: 'fix', digits: 1 });
  expect(show(S`1{,}25\,\mathrm{km}`, '1.25')[0]).toBe(S`\approx 1{,}3\,\mathrm{km}`);
});
test('als Zahl kopieren geht ohne Einheit', () => expect(plainText({ latex: S`784{,}8\,\mathrm{N}`, approx: ['784.8', '0'], plusC: false })).toBe('784,8'));

test('lange getippte Dezimalzahlen stehen als Dezimalzahl da', () => {
  const a = { latex: S`\frac{1767766953}{1250000000}`, approx: ['1.4142135624', '0'] as [string, string], plusC: false };
  expect(present(a, false).mainIsDecimal).toBe(true);
  expect(present(a, true).main).toBe(a.latex);
});
