import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPyodide } from 'pyodide';
import { beforeAll, expect, test } from 'vitest';
import type { Env } from '../../src/core/fast';
import { parse, parseEquation } from '../../src/core/parse';

let evaluate: (request: string) => string;
beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../public/pyodide/', import.meta.url));
  const py = await loadPyodide({ indexURL: dir, packageCacheDir: dir });
  await py.loadPackage('sympy', { messageCallback: () => {} });
  py.runPython(readFileSync(new URL('../../src/engine/exact.py', import.meta.url), 'utf8'));
  evaluate = py.globals.get('evaluate');
}, 60_000);

const env: Env = { vars: { A: { t: 'num', v: '5' } }, ans: null };
const calc = (latex: string, angle = 'rad') => {
  const r = parse(latex);
  if (!r.ok) throw new Error(r.error.message);
  return JSON.parse(evaluate(JSON.stringify({ kind: 'calculate', expr: r.value, env, angle })));
};
const solve = (latex: string) => {
  const r = parseEquation(latex);
  if (!r.ok) throw new Error(r.error.message);
  return JSON.parse(evaluate(JSON.stringify({ kind: 'solve', sides: r.value, env, angle: 'rad' })));
};
const plain = (s: string | null) => s?.replace(/\\left|\\right|\s/g, '');
const S = String.raw;

test.each<[string, string]>([
  [S`\frac38+\frac{5}{12}`, S`\frac{19}{24}`], [S`\sqrt{72}`, S`6\sqrt{2}`], ['0{,}1+0{,}2', S`\frac{3}{10}`],
  ['(2+3i)(1-i)', '5+i'], [S`\sqrt{-4}`, '2i'], [S`\sqrt[3]{-8}`, '-2'], [S`(-8)^{\frac13}`, '-2'], [S`\sqrt{x^2}`, '|{x}|'],
  [S`\log(1000)`, '3'], [S`\log_4(8)`, S`\frac{3}{2}`], [S`\log(0{,}01)`, '-2'], ['2A', '10'], ['2B', '2B'], [S`\int_0^{\pi}\sin(x)\,\mathrm{d}x`, '2'], [S`\sum_{k=1}^{n}k`, S`\frac{n(n+1)}{2}`],
  [S`\sum_{i=1}^{10}i`, '55'], [S`\lim_{x\to0}\frac{\sin(x)}{x}`, '1'], [S`\operatorname{faktor}(x^2-1)`, '(x-1)(x+1)'],
  [S`\operatorname{ausmult}((x+1)^3)`, 'x^{3}+3x^{2}+3x+1'], [S`\frac{\mathrm{d}}{\mathrm{d}A}(A^2)`, '2A'],
  [S`\int x\exponentialE^{x}\,\mathrm{d}x`, '(x-1)e^{x}'],
])('%s', (latex, expected) => expect(plain(calc(latex).latex)).toBe(expected));

test('Stammfunktion mit Betrag und Konstante', () => {
  expect(calc(S`\int\frac1x\,\mathrm{d}x`)).toMatchObject({ plusC: true });
  expect(plain(calc(S`\int\frac1x\,\mathrm{d}x`).latex)).toContain('|{x}|');
  expect(plain(calc(S`\int\ln(x)\,\mathrm{d}x`).latex)).not.toContain('|');
});
test('Konstante nur, wo sie ein Summand ist', () => {
  expect(calc(S`2\int x\,\mathrm{d}x`).plusC).toBe(true);
  expect(calc(S`\frac{3}{\int x\,\mathrm{d}x}`)).toMatchObject({ plusC: false, notes: ['Integrationskonstante weggelassen'] });
});
test('Grad', () => expect(calc(S`\sin(30)`, 'deg').latex).toBe(S`\frac{1}{2}`));
test('Näherung', () => expect(Number(calc(S`\sqrt2`).approx[0])).toBeCloseTo(Math.SQRT2, 14));
test('numerisches Integral', () => {
  const r = calc(S`\int_0^1x^x\,\mathrm{d}x`);
  expect(r.latex).toBeNull();
  expect(Number(r.approx[0])).toBeCloseTo(0.7834305107, 9);
}, 20_000);
test.each([S`\frac10`, S`\int_{-1}^1\frac{1}{x^2}\,\mathrm{d}x`, S`\int_{-1}^1\frac1x\,\mathrm{d}x`, S`\lim_{x\to0}\frac1x`, S`\tan(\frac{\pi}{2})`, '(-3)!'])(
  '%s meldet einen Fehler', (latex) => expect(calc(latex)).toMatchObject({ ok: false, error: { kind: 'math' } }));
test.each([['9^{9^9}', '369693099'], ['100000!', '456573']])('%s bleibt schnell', (latex, exponent) => {
  const start = performance.now();
  expect(calc(latex).approx[0]).toContain(`e+${exponent}`);
  expect(performance.now() - start).toBeLessThan(2000);
});

test('Gleichungen', () => {
  expect(solve('x^2-5x+6=0').solutions.map((s: { latex: string }) => s.latex)).toEqual(['2', '3']);
  expect(solve('x^2+1=0').text).toContain('Keine reelle');
  expect(solve('2x+4').solutions[0].latex).toBe('-2');
  expect(solve(S`\cos(x)=x`).solutions).toHaveLength(1);
});
test('Matrix und Programm', () => {
  const m = JSON.parse(evaluate(JSON.stringify({ kind: 'matrix', rows: [['2', '1'], ['1', '3']] })));
  expect(m.det).toBe('5');
  const p = JSON.parse(evaluate(JSON.stringify({ kind: 'python', code: 'print(6*7)\n1/0' })));
  expect(p.output).toBe('42\n');
  expect(p.error.line).toBe(2);
});

const values = (r: { solutions: { approx: [string, string] }[] }) => r.solutions.map((s) => Number(Number(s.approx[0]).toFixed(3)));
test('Lösen: Betrag, Parameter, Familien, lange Wurzeln', () => {
  expect(values(solve(S`\left|x-3\right|=5`))).toEqual([-2, 8]);
  expect(solve(S`\left|x\right|=-1`)).toMatchObject({ solutions: [], text: 'Keine reelle Lösung.' });
  expect(values(solve('x^4-x-1=0'))).toEqual([-0.724, 1.221]);
  const p = solve('ax+b=0');
  expect(plain(p.solutions[0].latex)).toBe(S`-\frac{b}{a}`);
  expect(p.conditions).toEqual([S`a \neq 0`]);
  expect(p.args).toEqual({ v: 'x', letters: 'a, b' });
  const s = solve(S`\sin(x)=\frac12`);
  expect(s.families).toHaveLength(2);
  expect(plain(s.families[0])).toContain('k');
  expect(values(solve(S`\sqrt{x}=3`))).toEqual([9]);
  expect(solve(S`\exponentialE^x=5`).solutions[0].latex).toContain('ln');
  expect(solve(S`\frac{1}{x-1}=2`).solutions[0].latex).toBe(S`\frac{3}{2}`);
  expect(solve('x^2+2x+5=0').solutions).toHaveLength(2);
});
test('Programm: Ausgabe, Eingabe, Ende', () => {
  const run = (code: string) => JSON.parse(evaluate(JSON.stringify({ kind: 'python', code })));
  expect(run('print(factorial(5), sqrt(9))').output).toBe('120 3.0\n');
  expect(run('input("a")').error.text).toContain('input()');
  expect(run('import sys\nprint(1)\nsys.exit(0)')).toMatchObject({ output: '1\n', error: null });
  expect(run('x = = 1').error).toEqual({ line: 1, text: 'SyntaxError: invalid syntax' });
  expect(run('print("a" * 300000)').output.length).toBeLessThan(210_000);
});
test('Matrix liefert Zeilen', () => {
  const m = JSON.parse(evaluate(JSON.stringify({ kind: 'matrix', rows: [['2', '1'], ['1', '3']] })));
  expect(m.inverse).toEqual([[S`\frac{3}{5}`, S`- \frac{1}{5}`], [S`- \frac{1}{5}`, S`\frac{2}{5}`]]);
});
test('Winkel in Grad, Gon und mit Gradzeichen', () => {
  expect(calc(S`\sin(30°)`).latex).toBe(S`\frac{1}{2}`);
  expect(calc(S`\sin(50)`, 'gon').latex).toBe(S`\frac{\sqrt{2}}{2}`);
  expect(calc(S`\arctan(1)`, 'gon').latex).toBe('50');
});
test('Prozent nach Plus, neue Funktionen', () => {
  expect(calc(S`200+19\%`)).toMatchObject({ latex: '238', notes: ['Prozent vom Wert davor'] });
  expect(calc(S`\operatorname{abrunden}(-2{,}5)`).latex).toBe('-3');
  expect(calc(S`\operatorname{max}(\sqrt{2};1)`).latex).toBe(S`\sqrt{2}`);
  expect(calc(S`\operatorname{arsinh}(0)`).latex).toBe('0');
  expect(calc(S`\operatorname{sgn}(-\pi)`).latex).toBe('-1');
  expect(calc(S`\operatorname{zufall}(1;1)`).latex).toBe('1');
  expect(calc(S`\operatorname{istprim}(97)`)).toMatchObject({ latex: '1' });
});
test('Meldungen tragen ihre Werte getrennt, damit sie übersetzbar sind', () => {
  expect(calc(S`\operatorname{ggT}(1{,}5;2)`).error).toMatchObject({ message: '{name} geht nur mit ganzen Zahlen.', args: { name: 'ggT' } });
});
