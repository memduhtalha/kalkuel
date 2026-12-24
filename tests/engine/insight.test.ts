import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPyodide } from 'pyodide';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Expr } from '../../src/core/ast';
import { type Angle, type Env, evalFast } from '../../src/core/fast';
import { parse, parseEquation } from '../../src/core/parse';
import { installCore } from '../../src/engine/modules';
import { EN } from '../../src/i18n';

interface Fact { id: string; name: string; args?: Record<string, unknown>; latex?: string; approx?: [string, string]; text?: string; note?: string; guess?: boolean; use?: string }
interface Facts { ok: boolean; kind: string; facts: Fact[]; error?: { message: string } }
interface Check { ok: boolean; verdict: string; title: string; latex?: string; facts: Fact[]; error?: { message: string } }

let evaluate: (request: string) => string;
const streamed: string[] = [];
beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../public/pyodide/', import.meta.url));
  const py = await loadPyodide({ indexURL: dir, packageCacheDir: dir });
  await py.loadPackage('sympy', { messageCallback: () => {} });
  const core = installCore(py);
  evaluate = core.evaluate;
  core.onText((s) => streamed.push(s));
}, 60_000);

const S = String.raw;
const env: Env = { vars: {}, ans: null };
const expr = (latex: string): Expr => { const r = parse(latex); if (!r.ok) throw new Error(`${latex}: ${r.error.message}`); return r.value; };
const ask = (what: string, more: object, angle: Angle) => JSON.parse(evaluate(JSON.stringify({ kind: 'insight', what, env, angle, ...more })));
const facts = (latex: string, angle: Angle = 'rad'): Facts => ask('facts', { expr: expr(latex) }, angle);
const digits = (latex: string, count: number) => ask('digits', { expr: expr(latex), count }, 'rad');
const check = (latex: string, angle: Angle = 'rad'): Check => {
  const r = parseEquation(latex);
  if (!r.ok) throw new Error(`${latex}: ${r.error.message}`);
  return ask('check', { sides: r.value, expr: r.value[0] }, angle);
};
const plain = (s?: string) => s?.replace(/\\left|\\right|\\,|\\;|\s/g, '');
const pick = (r: { facts: Fact[] }, id: string) => r.facts.find((f) => f.id === id);
const shown = (r: { facts: Fact[] }, id: string) => { const f = pick(r, id); return f && (plain(f.latex) ?? f.text ?? f.approx?.[0]); };

describe('ganze Zahlen', () => {
  test.each<[string, string, string]>([
    ['360', 'factors', S`2^{3}\cdot3^{2}\cdot5`], ['144', 'square', '12^{2}'], ['125', 'cube', '5^{3}'], ['1024', 'power', '2^{10}'],
    ['28', 'triangle', S`1+2+\dots+7`], ['28', 'perfect', '1+2+4+7+14'], ['120', 'factorial', '5!'], ['2026', 'roman', 'MMXXVI'], ['255', 'hex', 'FF'], ['10', 'binary', '1010'],
    ['493', 'digitsum', '16'], ['90', 'next', '97'], ['12', 'divisors', '1;2;3;4;6;12'], ['72', 'root', S`6\sqrt{2}`], ['-12', 'factors', S`-2^{2}\cdot3`],
  ])('%s: %s', (n, id, want) => expect(shown(facts(n), id)).toBe(want));
  test('Primzahl', () => {
    const r = facts('97');
    expect(r.kind).toBe('integer');
    expect(pick(r, 'prime')).toMatchObject({ args: { n: '25' } });
    expect(shown(r, 'next')).toBe('101');
    expect(pick(r, 'next')!.args).toMatchObject({ n: '89' });
    expect(pick(r, 'factors')).toBeUndefined();
  });
  test('Fibonacci', () => expect(pick(facts('144'), 'fibonacci')!.args).toMatchObject({ n: '12' }));
  test('Anzahl der Teiler', () => expect(pick(facts('360'), 'divisors')!.args).toMatchObject({ n: '24' }));
  test('Grad im Bogenmaß', () => expect(shown(facts('30', 'deg'), 'radians')).toBe(S`\frac{\pi}{6}`));
  test('sehr große Zahl', () => { const r = facts('100!'); expect(pick(r, 'length')!.args).toMatchObject({ n: '158' }); expect(pick(r, 'roman')).toBeUndefined(); });
  test.each(['0', '1'])('%s sagt auch etwas', (n) => expect(facts(n).facts.length).toBeGreaterThan(0));
});

describe('Brüche und Dezimalzahlen', () => {
  test.each<[string, string, string]>([
    [S`\frac17`, 'period', S`0{,}\overline{142857}`], [S`\frac16`, 'period', S`0{,}1\overline{6}`], ['0{,}125', 'fraction', S`\frac{1}{8}`], [S`\frac{22}{7}`, 'mixed', S`3\!\frac{1}{7}`],
    [S`\frac38`, 'reciprocal', S`\frac{8}{3}`], [S`\frac{355}{113}`, 'continued', '[3; 7, 16]'], ['3{,}14159', 'near1', S`\frac{22}{7}`], ['1{,}75', 'time', '{h} h {m} min'],
    ['0{,}000047', 'scientific', S`4{,}7\cdot10^{-5}`], ['0{,}375', 'percent', '37.50000000000000'],
  ])('%s: %s', (n, id, want) => expect(shown(facts(n), id)).toBe(want));
  test('Abweichung der einfachen Brüche', () => {
    const r = facts('3{,}14159');
    expect(Number((pick(r, 'near1')!.args!.e as string[])[0])).toBeCloseTo(0.00126714, 7);
    expect(shown(r, 'near2')).toBe(S`\frac{355}{113}`);
  });
});

describe('Wurzeln, π und komplexe Zahlen', () => {
  test.each<[string, string, string, Angle?]>([
    [S`\frac{1+\sqrt5}{2}`, 'polynomial', 'x^{2}-x-1=0'], [S`\sqrt5`, 'squared', '5'], [S`\sqrt5`, 'reciprocal', S`\frac{\sqrt{5}}{5}`], [S`\sqrt{3+2\sqrt2}`, 'form', S`1+\sqrt{2}`],
    [S`\frac{\pi}{6}`, 'degrees', S`30^{\circ}`], [S`\pi`, 'near1', S`\frac{22}{7}`], ['3+4i', 'modulus', '5'], ['1+i', 'argument', S`\frac{\pi}{4}`], ['1+i', 'argument', S`45^{\circ}`, 'deg'],
    ['1+i', 'polar', S`\sqrt{2}e^{\frac{i\pi}{4}}`], ['3+4i', 'conjugate', '3-4i'], ['1+i', 'polynomial', 'x^{2}-2x+2=0'],
  ])('%s: %s', (n, id, want, angle) => expect(shown(facts(n, angle), id)).toBe(want));
  test('Art der Zahl', () => { expect(pick(facts(S`\sqrt5`), 'nature')!.text).toMatch(/^Irrational/); expect(pick(facts(S`\pi`), 'nature')!.text).toMatch(/^Transzendent/); });
});

describe('Terme mit x', () => {
  test.each<[string, string, string]>([
    ['x^2-5x+6', 'factored', '(x-3)(x-2)'], ['(x+1)^3', 'expanded', 'x^{3}+3x^{2}+3x+1'], ['x^2-5x+6', 'zeros', '2;3'], ['x^3-3x', 'derivative', '3x^{2}-3'],
    ['x^3-3x', 'integral', S`\frac{x^{4}}{4}-\frac{3x^{2}}{2}+C`], ['x^3-3x', 'maximum', S`(-1\mid2)`], ['x^3-3x', 'minimum', S`(1\mid-2)`], ['x^3-3x', 'inflection', S`(0\mid0)`],
    [S`\frac{1}{x-2}`, 'domain', S`x\neq2`], [S`\sqrt{x-1}`, 'domain', S`x\geq1`], [S`\frac1x`, 'right', '0'], ['x^2', 'left', S`\infty`],
  ])('%s: %s', (n, id, want) => expect(shown(facts(n), id)).toBe(want));
  test('Symmetrie und Periode', () => {
    expect(pick(facts('x^2+1'), 'symmetry')!.text).toContain('Achse');
    expect(pick(facts('x^3-x'), 'symmetry')!.text).toContain('Ursprung');
    expect(shown(facts(S`\sin(x)`), 'period')).toBe(S`2\pi`);
    expect(pick(facts('x^2+x'), 'symmetry')).toBeUndefined();
  });
  test('Buchstaben ohne x', () => { const r = facts('(a+b)^2'); expect(r.kind).toBe('term'); expect(shown(r, 'expanded')).toBe('a^{2}+2ab+b^{2}'); });
});

const known: [string, string][] = [
  ['1{,}6180339887', S`\frac{1+\sqrt5}{2}`], ['0{,}7071067812', S`\frac{\sqrt2}{2}`], ['1{,}6449340668', S`\frac{\pi^2}{6}`], ['0{,}6931471806', S`\ln(2)`], ['1{,}7182818285', S`\exponentialE-1`],
  ['1{,}4142135624', S`\sqrt2`], ['1{,}7320508076', S`\sqrt3`], ['3{,}1415926536', S`\pi`], ['2{,}7182818285', S`\exponentialE`], ['0{,}3333333333', S`\frac13`],
  ['0{,}1428571429', S`\frac17`], ['0{,}8660254038', S`\frac{\sqrt3}{2}`], ['1{,}0471975512', S`\frac{\pi}{3}`], ['0{,}3678794412', S`\frac{1}{\exponentialE}`], ['1{,}7724538509', S`\sqrt{\pi}`],
  ['2{,}5066282746', S`\sqrt{2\pi}`], ['0{,}3989422804', S`\frac{1}{\sqrt{2\pi}}`], ['1{,}2599210499', S`\sqrt[3]{2}`], ['1{,}0594630944', S`2^{\frac{1}{12}}`], ['0{,}3010299957', S`\log(2)`],
  ['2{,}3025850930', S`\ln(10)`], ['0{,}6180339887', S`\frac{\sqrt5-1}{2}`], ['3{,}1462643699', S`\sqrt2+\sqrt3`], ['0{,}2588190451', S`\sin(\frac{\pi}{12})`], ['0{,}3183098862', S`\frac1{\pi}`],
  ['9{,}8696044011', S`\pi^2`], ['-0{,}7071067812', S`-\frac{\sqrt2}{2}`], ['2{,}4142135624', S`1+\sqrt2`], ['0{,}4636476090', S`\arctan(\frac12)`], ['7{,}3890560989', S`\exponentialE^2`],
  ['0{,}7071068', S`\frac{\sqrt2}{2}`], ['1{,}4142135', S`\sqrt2`],
];
describe('Erkennen', () => {
  test.each(known)('%s ist vermutlich %s', (typed, exact) => {
    const f = facts(typed).facts[0]!;
    expect(f).toMatchObject({ id: 'guess', guess: true });
    expect(evalFast(expr(f.use!), env, 'rad')).toBeCloseTo(evalFast(expr(exact), env, 'rad'), 12);
  });
  test('Zufallszahlen melden nichts', () => {
    // Fester Zufall, damit der Test immer dasselbe prüft.
    let seed = 20261222;
    const next = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0; return (seed >>> 0) / 2 ** 32; };
    const hits: string[] = [];
    for (let i = 0; i < 300; i++) {
      const v = `${Math.floor(next() * [1, 10, 100][i % 3]!)}.${Array.from({ length: 10 }, () => Math.floor(next() * 10)).join('')}`;
      if (ask('guess', { expr: { t: 'num', v } }, 'rad').facts.length) hits.push(v);
    }
    expect(hits).toEqual([]);
  }, 60_000);
  test.each(['0{,}5', '1{,}41', '3{,}14', '3{,}1416', '1{,}6180', '0{,}1234567', '6{,}02214076', '9{,}80665', '1{,}602176634', '8{,}314462618', '19{,}99', '1234567{,}89', '1{,}0000001', '0{,}1000001'])(
    '%s bleibt, was es ist', (n) => expect(pick(facts(n), 'guess')).toBeUndefined());
});

describe('viele Stellen', () => {
  test('π', () => {
    const r = digits(S`\pi`, 1000).parts[0];
    expect(r).toMatchObject({ sign: '', whole: '3', ends: false });
    expect(r.digits).toHaveLength(1000);
    expect(r.digits.startsWith('14159265358979323846')).toBe(true);
    expect(r.digits.endsWith('2164201989')).toBe(true);
  });
  test('5000 Stellen von √2 stimmen nach dem Quadrieren', () => {
    const start = performance.now();
    const r = digits(S`\sqrt2`, 5000).parts[0];
    const n = BigInt(r.whole + r.digits);
    const two = 2n * 10n ** 10000n;
    expect(n * n <= two && (n + 1n) * (n + 1n) > two).toBe(true);
    expect(performance.now() - start).toBeLessThan(3000);
  });
  test('Brüche', () => {
    expect(digits(S`\frac18`, 50).parts[0]).toEqual({ sign: '', whole: '0', digits: '125', ends: true });
    expect(digits(S`-\frac17`, 50).parts[0]).toMatchObject({ sign: '-', whole: '0', digits: '14285714285714285714285714285714285714285714285714' });
    expect(digits('30!', 50).parts[0]).toMatchObject({ whole: '265252859812191058636308480000000', digits: '', ends: true });
  });
  test('komplex, Term und Näherung', () => {
    expect(digits(S`1+\sqrt2i`, 50).parts).toHaveLength(2);
    expect(digits('x+1', 50)).toMatchObject({ ok: false, error: { kind: 'math' } });
  });
});

describe('Gleichheitsprüfung', () => {
  test.each<[string, string, Angle?]>([
    ['(a+b)^2=a^2+2ab+b^2', 'always'], ['(a+b)^2=a^2+b^2', 'false'], ['0{,}1+0{,}2=0{,}3', 'true'], [S`\sin(x)^2+\cos(x)^2=1`, 'always'], [S`\sin(x)^2+\cos(x)^2=1`, 'always', 'deg'],
    [S`\frac13=0{,}333`, 'false'], [S`\pi=3{,}14`, 'false'], [S`\pi=\frac{22}{7}`, 'false'], [S`\sqrt{12}=2\sqrt3`, 'true'], [S`\sqrt2+\sqrt3=\sqrt5`, 'false'], [S`\sqrt{3+2\sqrt2}=1+\sqrt2`, 'true'],
    ['x^2=4', 'some'], ['2x+1=2x+3', 'never'], ['x^2+1=0', 'never'], ['(x+1)^2=x^2+1', 'some'], ['x^2-1=(x-1)(x+1)', 'always'], [S`\frac{x^2-1}{x-1}=x+1`, 'always'],
    [S`\sqrt{x^2}=x`, 'some'], [S`\sqrt{x^2}=\left|x\right|`, 'always'], [S`\ln(x^2)=2\ln(x)`, 'always'], [S`\frac{1}{a+b}=\frac1a+\frac1b`, 'false'], [S`\sin(2x)=2\sin(x)\cos(x)`, 'always'],
    [S`\sin(2x)=2\sin(x)`, 'some'], ['2^{10}=1024', 'true'], [S`\sin(30)=\frac12`, 'true', 'deg'], [S`\sin(30)=\frac12`, 'false'], [S`\exponentialE^{i\pi}=-1`, 'true'], [S`\sqrt{a+b}=\sqrt a+\sqrt b`, 'false'],
    ['a(b+c)=ab+c', 'false'], ['5=7', 'false'], [S`\ln(2)+\ln(3)=\ln(6)`, 'true'], [S`\cos(x)=x`, 'some'], ['x=x', 'always'], [S`\sin(\pi x)=0`, 'some'],
  ])('%s: %s', (latex, verdict, angle) => expect(check(latex, angle).verdict).toBe(verdict));
  test('beide Werte und Unterschied', () => {
    const r = check(S`\frac13=0{,}333`);
    expect(r.facts.slice(0, 3).map((f) => f.id)).toEqual(['leftside', 'rightside', 'difference']);
    expect(shown(r, 'difference')).toBe(S`\frac{1}{3000}`);
    expect(pick(check(S`\pi=3{,}14`), 'rounded')!.args).toMatchObject({ n: '2' });
  });
  test('Lösungen und Gegenbeispiel', () => {
    expect(plain(check('x^2=4').latex)).toBe('x=-2;x=2');
    const r = check('(a+b)^2=a^2+b^2');
    expect(shown(r, 'counter')).toBe('a=1;b=1');
    expect(shown(r, 'leftside')).toBe('4');
    expect(shown(r, 'rightside')).toBe('2');
    expect(shown(r, 'gap')).toBe('2ab');
    expect(plain(check(S`\sqrt{x^2}=x`).latex)).toBe(S`x\geq0`);
    expect(shown(check(S`\frac{x^2-1}{x-1}=x+1`), 'where')).toBe(S`x\neq1`);
  });
});

describe('Zeitlimits', () => {
  test.each([S`\frac{\sin(x)\exponentialE^{x}\ln(x)}{x^7+x+1}`, '(x+1)^{60}(x^2-3)^{20}', S`\sqrt{\sin(x)+\sqrt{x+\cos(x)}}`, S`\int_0^1x^x\,\mathrm{d}x`, S`3^{800}+7`, 'x^{12}-7x^5+3x-1', S`\tan(x)^{\sin(x)}`])('%s hängt nie', (latex) => {
    const start = performance.now();
    const r = facts(latex);
    expect(r.ok).toBe(true);
    expect(r.facts.length).toBeGreaterThan(0);
    expect(performance.now() - start).toBeLessThan(6500);
  }, 20_000);
  test('Prüfen hängt nie', () => {
    const start = performance.now();
    expect(check(S`\sin(x)^{\cos(x)}+\ln(x^3+1)=\exponentialE^{\sin(x)}`).ok).toBe(true);
    expect(performance.now() - start).toBeLessThan(6500);
  }, 20_000);
});

test('höchstens zwölf Einträge, alle einsetzbaren Werte lassen sich lesen, Zeilen kommen schon unterwegs', () => {
  streamed.length = 0;
  for (const s of ['64', '720', S`\frac{22}{7}`, '3{,}14159', S`\sqrt5`, S`\frac{\pi}{6}`, '1+2i', 'x^3-3x', S`\exponentialE^{-x^2}`]) {
    const r = facts(s);
    expect(r.facts.length).toBeLessThanOrEqual(12);
    for (const f of r.facts) if (f.use) expect(parse(f.use).ok, `${s} ${f.id}: ${f.use}`).toBe(true);
  }
  expect(streamed.length).toBeGreaterThan(40);
  expect(JSON.parse(streamed[0]!)).toHaveProperty('kind');
});
test('alle Texte aus dem Rechenkern sind übersetzt', () => {
  const code = readFileSync('src/engine/insight.py', 'utf8');
  const texts = [...code.matchAll(/de\(\s*"([^"]+)"/g)].map((m) => m[1]!);
  expect(texts.length).toBeGreaterThan(50);
  expect([...new Set(texts)].filter((s) => /\p{L}{2}/u.test(s) && !(s in EN))).toEqual([]);
});
test('Mehrere Unbekannte: auflösen statt „Stimmt nicht“', () => {
  const of = (s: string) => { const r = check(s); return [r.verdict, plain(r.latex)]; };
  expect(of('y=2x+1')).toEqual(['some', 'y=2x+1']);
  expect(of('x+y=3')).toEqual(['some', 'y=3-x']);
  expect(of('a=b')).toEqual(['some', 'a=b']);
  expect(of('2x+y=y+6')).toEqual(['some', 'x=3']);
  expect(check('x+y=x+y+1').verdict).toBe('never');
  expect(check('x^2+y^2=25')).toMatchObject({ verdict: 'false', title: 'Stimmt nicht immer' });
  expect(check('x^2+1=0').title).toBe('Keine reelle Lösung');
});
