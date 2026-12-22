import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { numberFormat } from '../../src/core/format';
import type { Expr, FnName } from '../../src/core/ast';
import { canonical, isEquation, parse, parseEquation } from '../../src/core/parse';
import { findUnit } from '../../src/core/quantity';

const num = (v: string | number): Expr => ({ t: 'num', v: String(v) });
const sym = (n: string): Expr => ({ t: 'sym', n });
const add = (...a: Expr[]): Expr => ({ t: 'add', a });
const mul = (...a: Expr[]): Expr => ({ t: 'mul', a });
const neg = (x: Expr): Expr => ({ t: 'neg', x });
const div = (n: Expr, d: Expr): Expr => ({ t: 'div', n, d });
const pow = (b: Expr, e: Expr): Expr => ({ t: 'pow', b, e });
const fn = (n: FnName, ...a: Expr[]): Expr => ({ t: 'fn', n, a });
const x = sym('x');
const pi: Expr = { t: 'const', n: 'pi' };
const e: Expr = { t: 'const', n: 'e' };
const i: Expr = { t: 'const', n: 'i' };

const VALID: [string, Expr][] = [
  [String.raw`\frac38+\frac{5}{12}`, add(div(num(3), num(8)), div(num(5), num(12)))],
  ['0{,}1', num('0.1')], ['0,1', num('0.1')], ['0.1', num('0.1')],
  ['3-2', add(num(3), neg(num(2)))],
  ['2xy', mul(num(2), x, sym('y'))],
  ['2A', mul(num(2), { t: 'var', n: 'A' })],
  [String.raw`6\div2(1+2)`, div(num(6), mul(num(2), add(num(1), num(2))))],
  [String.raw`2\frac{3}{4}`, mul(num(2), div(num(3), num(4)))],
  [String.raw`2\!\frac{3}{4}`, { t: 'mixed', w: '2', n: '3', d: '4' }],
  // Prozent nach Plus oder Minus bezieht sich auf den Wert davor
  [String.raw`200+19\%`, { t: 'mul', a: [num(200), add(num(1), { t: 'pct', x: num(19) })], of: true }],
  [String.raw`200-19\%`, { t: 'mul', a: [num(200), add(num(1), neg({ t: 'pct', x: num(19) }))], of: true }],
  [String.raw`10\%+5\%`, add({ t: 'pct', x: num(10) }, { t: 'pct', x: num(5) })],
  [String.raw`200\cdot19\%`, mul(num(200), { t: 'pct', x: num(19) })],
  [String.raw`30\degree`, { t: 'deg', x: num(30) }], [String.raw`30°`, { t: 'deg', x: num(30) }], [String.raw`30^{\circ}`, { t: 'deg', x: num(30) }],
  [String.raw`\operatorname{gcd}(12;18)`, fn('ggT', num(12), num(18))], [String.raw`\operatorname{round}(2.5)`, fn('runden', num('2.5'))],
  ['-2^2', neg(pow(num(2), num(2)))],
  ['2^{3^2}', pow(num(2), pow(num(3), num(2)))],
  [String.raw`\sqrt[3]{-8}`, { t: 'root', x: neg(num(8)), n: num(3) }],
  [String.raw`\sin^{2}(x)`, pow(fn('sin', x), num(2))],
  [String.raw`\sin^{-1}(x)`, fn('arcsin', x)],
  [String.raw`\sin x\cos x`, mul(fn('sin', x), fn('cos', x))],
  [String.raw`\ln{\left(x \right)}`, fn('ln', x)],
  [String.raw`\log_{2}(8)`, fn('log', num(8), num(2))],
  ['5!', { t: 'fact', x: num(5) }],
  ['(2+3i)(1-i)', mul(add(num(2), mul(num(3), i)), add(num(1), neg(i)))],
  [String.raw`\left|x-1\right|`, fn('abs', add(x, neg(num(1))))],
  [String.raw`\mathrm{Ans}+1`, add({ t: 'ans' }, num(1))],
  [String.raw`\int_0^{\pi}\sin(x)\,\mathrm{d}x`, { t: 'int', x: fn('sin', x), v: 'x', lo: num(0), hi: pi }],
  [String.raw`\int_0^1xdx`, { t: 'int', x, v: 'x', lo: num(0), hi: num(1) }],
  [String.raw`\int x\exponentialE^{x}\differentialD x`, { t: 'int', x: mul(x, pow(e, x)), v: 'x' }],
  [String.raw`\frac{\mathrm{d}}{\mathrm{d}A}(A^2)`, { t: 'diff', x: pow(sym('A'), num(2)), v: 'A', k: 1 }],
  [String.raw`\frac{\mathrm{d}^2}{\mathrm{d}x^2}(x^3)|_{x=2}`, { t: 'diff', x: pow(x, num(3)), v: 'x', k: 2, at: num(2) }],
  [String.raw`\sum_{i=1}^{n}i`, { t: 'sum', x: sym('i'), v: 'i', lo: num(1), hi: sym('n') }],
  [String.raw`\lim_{x\to0^+}\frac1x`, { t: 'lim', x: div(num(1), x), v: 'x', to: num(0), dir: '+' }],
  [String.raw`5\to A`, { t: 'store', x: num(5), to: 'A' }],
  [String.raw`\operatorname{ggT}(12;18)`, fn('ggT', num(12), num(18))],
  [String.raw`\operatorname{\mathrm{ggT}}\left(12;18\right)`, fn('ggT', num(12), num(18))],
  [String.raw`\sin(30`, fn('sin', num(30))],
];

describe('parse liest', () => {
  test.each(VALID)('%s', (latex, tree) => expect(parse(latex)).toEqual({ ok: true, value: tree }));
  test('leere Seite einer Gleichung', () => {
    const r = parseEquation('=5');
    expect(!r.ok && r.error.message).toContain('leer');
  });
  test('Gleichungen', () => expect(parseEquation('x^2=4')).toEqual({ ok: true, value: [pow(x, num(2)), num(4)] }));
});

describe('parse meldet Fehler', () => {
  const error = (latex: string) => {
    const r = parse(latex);
    if (r.ok) throw new Error(`unerwartet gültig: ${latex}`);
    return r.error;
  };
  test.each<[string, string, string]>([
    ['leere Eingabe', '', 'zuerst'],
    ['fehlendes Glied', '3+', 'fehlt'],
    ['leeres Kästchen', String.raw`\frac{\placeholder{}}{2}`, 'fehlt'],
    ['Speichern nur in A bis Z', String.raw`5\to x`, 'A bis Z'],
    ['Komma statt Semikolon', String.raw`\operatorname{ggT}(12{,}18)`, ';'],
    ['unbekannte Funktion', String.raw`\operatorname{foo}(1)`, 'foo'],
    ['Klammer zu viel', '1+2)', 'Klammer'],
    ['Integral ohne dx', String.raw`\int x`, 'dx'],
    ['Gleichung', 'x=2', 'Lösen'],
    ['Rechenzeichen am Anfang', String.raw`\cdot2`, 'Vor diesem Rechenzeichen'],
  ['unbekanntes Zeichen', String.raw`2\heartsuit`, 'passt'],
  ['Ungleichung', 'x^2<4', 'Ungleichungen'],
  ['Tausenderpunkt', '1.234,56', 'Komma'],
  ])('%s', (_n, latex, part) => expect(error(latex).message).toContain(part));
});
describe('Einheiten', () => {
  const S = String.raw;
  const u = (name: string): Expr => ({ ...findUnit(name)! });
  const [km, h, m, s, kg] = ['km', 'h', 'm', 's', 'kg'].map(u) as [Expr, Expr, Expr, Expr, Expr];
  test.each<[string, Expr]>([
    [S`5\mathrm{km}`, mul(num(5), km)], [S`5\,\mathrm{km}+300\,\mathrm{m}`, add(mul(num(5), km), mul(num(300), m))],
    [S`5\operatorname{\mathrm{km}}`, mul(num(5), km)],
    [S`120\,\mathrm{km}/\mathrm{h}\to\mathrm{m}/\mathrm{s}`, { t: 'to', x: mul(num(120), div(km, h)), u: div(m, s) }],
    [S`\frac{120\mathrm{km}}{\mathrm{h}}`, div(mul(num(120), km), h)],
    [S`5\,\mathrm{m}/\mathrm{s}^2`, mul(num(5), div(m, pow(s, num(2))))],
    [S`5\,\mathrm{kg}\cdot\mathrm{m}/\mathrm{s}^{2}`, mul(num(5), div(mul(kg, m), pow(s, num(2))))],
    [S`100\,\mathrm{km}/2\,\mathrm{h}`, div(mul(num(100), km), mul(num(2), h))],
    [S`100\div50\,\mathrm{km}/\mathrm{h}`, div(num(100), mul(num(50), div(km, h)))],
    [S`1\,\mathrm{h}\,30\,\mathrm{min}`, add(mul(num(1), h), mul(num(30), u('min')))],
    [S`5\,\mathrm{km}\to A`, { t: 'store', x: mul(num(5), km), to: 'A' }],
    [S`5\,\mathrm{km}\to\mathrm{m}\to A`, { t: 'store', x: { t: 'to', x: mul(num(5), km), u: m }, to: 'A' }],
    [S`3\,\mathrm{d}`, mul(num(3), u('d'))], [S`30\degree\to\mathrm{rad}`, { t: 'to', x: { t: 'deg', x: num(30) }, u: u('rad') }],
    // Alles Bisherige bleibt, was es war
    ['2m', mul(num(2), sym('m'))], ['5A', mul(num(5), { t: 'var', n: 'A' })], ['3a', mul(num(3), sym('a'))], ['km', mul(sym('k'), sym('m'))],
    [S`\operatorname{min}(3;4)`, fn('min', num(3), num(4))], [S`2\mathrm{min}(3;4)`, mul(num(2), fn('min', num(3), num(4)))], ['6/2(1+2)', div(num(6), mul(num(2), add(num(1), num(2))))],
    [S`\mathrm{Ans}\cdot2\,\mathrm{km}`, mul({ t: 'ans' }, num(2), km)],
  ])('%s', (latex, tree) => expect(parse(latex)).toEqual({ ok: true, value: tree }));
  test.each([[S`5\,\mathrm{km}\,3`, 'Rechenzeichen'], [S`5\mathrm{foo}`, 'foo'], [S`5\,\mathrm{km}\to`, 'A bis Z']])('%s meldet einen Fehler', (latex, part) => {
    const r = parse(latex);
    expect(!r.ok && r.error.message).toContain(part);
  });
});
describe('mit Dezimalpunkt', () => {
  beforeEach(() => { numberFormat.value = { ...numberFormat.value, decimal: '.' }; });
  afterEach(() => { numberFormat.value = { ...numberFormat.value, decimal: ',' }; });
  test('trennt das Komma Werte', () => expect(parse(String.raw`\operatorname{gcd}(12,18)`)).toEqual({ ok: true, value: fn('ggT', num(12), num(18)) }));
  test('bleibt {,} aus gespeicherten Ergebnissen ein Dezimalzeichen', () => expect(parse('0{,}5')).toEqual({ ok: true, value: num('0.5') }));
  test('canonical speichert unabhängig von der Einstellung', () => expect(canonical(String.raw`\operatorname{gcd}(1.5,18)`)).toBe(String.raw`\operatorname{gcd}(1{,}5;18)`));
});

test('das = unter dem Summenzeichen macht noch keine Gleichung', () => {
  expect(isEquation('\\sum_{k=1}^{4}k^2')).toBe(false);
  expect(isEquation('\\sum_{k=1}^{4}k=10')).toBe(true);
});
