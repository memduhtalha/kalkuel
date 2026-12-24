import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPyodide } from 'pyodide';
import { beforeAll, expect, test } from 'vitest';
import { installCore } from '../../src/engine/modules';
import type { Env } from '../../src/core/fast';
import { parse, parseEquation } from '../../src/core/parse';
import { findUnit, NO_UNITS } from '../../src/core/quantity';

let evaluate: (request: string) => string;
beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../public/pyodide/', import.meta.url));
  const py = await loadPyodide({ indexURL: dir, packageCacheDir: dir });
  await py.loadPackage('sympy', { messageCallback: () => {} });
  evaluate = installCore(py).evaluate;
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

/* Einheiten */
const withAns = (latex: string, ans: string) => {
  const r = parse(ans);
  const e = parse(latex);
  if (!r.ok || !e.ok) throw new Error(latex);
  return JSON.parse(evaluate(JSON.stringify({ kind: 'calculate', expr: e.value, env: { vars: { B: r.value }, ans: r.value }, angle: 'rad' })));
};
/** Kurzschreibweise: Namen in <> sind Einheiten. */
const u = (s: string) => s.replace(/<([^>]+)>/g, '\\,\\mathrm{$1}').replaceAll('*', '\\cdot ').replaceAll('→', '\\to ');
const tight = (s: string | null) => s?.replace(/\\cdot /g, '*').replace(/\\,/g, '').replace(/\\mathrm\{([^}]*)\}/g, '<$1>');
test.each<[string, string]>([
  ['5<km>+300<m>', '5{,}3<km>'], ['300<m>+5<km>', '5300<m>'], ['120<km>/<h>→<m>/<s>', S`\frac{100}{3}<m>/<s>`], ['9{,}81<m>/<s>^2*80<kg>', '784{,}8<N>'],
  ['1<GB>/(50<Mbit>/<s>)', '160<s>'], ['1<GB>/50<Mbit>/<s>', '160<s>'], ['3<ft>+2<in>→<cm>', '96{,}52<cm>'], ['1<h>30<min>→<min>', '90<min>'], ['5<ft>11<in>→<cm>', '180{,}34<cm>'],
  [S`\sqrt{16<m>^2}`, '4<m>'], ['3<km>*2<km>', '6<km>^{2}'], ['3<m>*200<cm>', '6<m>^{2}'], ['100<km>/2<h>', '50<km>/<h>'], ['120<km>/<h>*30<min>', '60<km>'], ['60<km>/(50<km>/<h>)', '1{,}2<h>'],
  ['2<kW>*3<h>', '6<kWh>'], ['230<V>*10<A>', '2300<W>'], ['12<V>/4<Ω>', '3<A>'], ['5<V>/10<kΩ>', '0{,}5<mA>'], ['100<mA>*10<h>', '1000<mAh>'], ['5<N>/(2<m>^2)', '2{,}5<Pa>'], ['5<kN>*3<m>', '15<kJ>'],
  ['1/(2<ms>)', '0{,}5<kHz>'], ['30/<min>', '30<min>^{-1}'], ['7<l>/(100<km>)', '7<l/100km>'], ['45<l>/600<km>', '7{,}5<l/100km>'], ['5<km>/2<m>', '2500'], ['10<l>/2<m>^2', '0{,}005<m>'],
  [S`\frac12*1500<kg>*(100<km>/<h>)^2`, S`\frac{15625}{27}<kJ>`], ['4{,}2<kJ>/(<kg>*<K>)*2<kg>*10<K>', '84<kJ>'], ['5<kg>*<m>/<s>^2→<kg>*<m>/<s>^2', '5<kg>*<m>/<s>^{2}'], ['5<km>→<m>', '5000<m>'],
  ['5<rad>/<s>*2<m>', '10<m>/<s>'], ['3000<rpm>→<Hz>', '50<Hz>'], ['20<°C>→<°F>', '68<°F>'], ['-40<°C>→<°F>', '-40<°F>'], ['20<°C>+5<K>', '25<°C>'], ['20<°C>-15<°C>', '5<K>'], ['300<K>→<°C>', '26{,}85<°C>'], ['-5<°C>+3<K>', '-2<°C>'],
  [S`200<km>+10\%`, '220<km>'], [S`\operatorname{runden}(5{,}37<km>;1)`, '5{,}4<km>'], [S`\left|-3<m>\right|`, '3<m>'], [S`\operatorname{max}(1<km>;1200<m>)`, '1{,}2<km>'], ['0+5<km>', '5<km>'], ['5<km>-5000<m>', '0<km>'],
  [S`\sqrt{2}<m>`, S`\sqrt{2}<m>`], ['1<eV>→<J>', S`1{,}602176634\cdot10^{-19}<J>`.replace('\\cdot', '\\cdot')], ['1<Nm>+2<Nm>', '3<Nm>'], ['72<h>→<d>', '3<d>'], [S`\sqrt{2*9{,}81<m>/<s>^2*5<m>}`, S`\frac{3 \sqrt{1090}}{10}<m>/<s>`],
])('Einheiten: %s = %s', (latex, expected) => expect(tight(calc(u(latex)).latex ?? JSON.stringify(calc(u(latex))))).toBe(tight(expected)));
test.each<[string, string, Record<string, string>?]>([
  ['5<km>+3<kg>', 'zusammenzählen', { a: 'Länge', b: 'Masse' }], ['5<km>+3', 'zusammenzählen', { a: 'Länge', b: 'reine Zahl' }], ['3+5<km>', 'zusammenzählen', { a: 'Länge', b: 'reine Zahl' }], ['5<km>→<kg>', 'umrechnen', { a: 'Länge', b: 'kg' }],
  ['5→<km>', 'fehlt eine Einheit'], ['20<°C>+5<°C>', 'zusammenzählen'], ['(20<°C>)*3<kg>', 'eindeutig'], ['20<°C>/2', 'eindeutig'], ['-300<°C>→<K>', 'Nullpunkt'], ['50<Hz>→<rad>/<s>', '2π'], ['20<°C>-15<°C>→<°F>', 'Temperaturunterschied'],
  ['2^{3<m>}', 'Hochzahl'], [S`\ln(5<m>)`, 'reine Zahl'], [S`\sin(5<m>)`, 'Winkel'], [S`\int_0^1 x<m>\,\mathrm{d}x`, 'nur ohne Einheiten'], ['5<km>/(0<h>)', '0 kann man nicht'], ['5<km>!', 'reine Zahl'],
])('Einheiten: %s meldet „%s“', (latex, part, args) => {
  const r = calc(u(latex));
  expect(r).toMatchObject({ ok: false, error: { kind: 'math', ...(args && { args }) } });
  expect(r.error.message).toContain(part);
});
test('Winkel als Einheit', () => {
  expect(calc(S`\sin(30\degree)`).latex).toBe(S`\frac{1}{2}`);
  expect(calc(u(S`\sin(100<gon>)`), 'deg').latex).toBe('1');
  expect(tight(calc(u(S`180\degree→<rad>`)).latex)).toBe(S`\pi<rad>`);
  expect(calc(S`\arctan(1)\to\degree`, 'rad').latex).toBe(S`45\,\degree`);
});
test('Ergebnisse mit Einheit lassen sich weiterrechnen', () => {
  for (const [start, next, end] of [['120<km>/<h>→<m>/<s>', S`\mathrm{Ans}*3<s>`, '100<m>'], ['3<ft>+2<in>', S`B→<in>`, '38<in>'], ['20<°C>', S`\mathrm{Ans}+5<K>`, '25<°C>'], ['-5<°C>', S`B→<K>`, '268{,}15<K>'],
    ['5<W>/(<m>^2*<K>)', S`\mathrm{Ans}*2<m>^2`, '10<W>/<K>'], ['1<eV>→<J>', S`2B/B`, '2'], ['1/(20<min>)', S`1/\mathrm{Ans}`, '20<min>'], ['3<d>', S`B→<h>`, '72<h>']] as const) {
    expect(tight(withAns(u(next), calc(u(start)).latex).latex), start).toBe(end);
  }
});
test('Näherungen behalten ihre Einheit', () => {
  const r = calc(u(S`\operatorname{zufall}()<km>`));
  expect(r.latex).toMatch(/^\d+\{,\}\d+\\,\\mathrm\{km\}$/);
  expect(parse(r.latex).ok).toBe(true);
});
test('Lösen lehnt Einheiten ab', () => expect(solve(u('x+5<km>=7<km>')).error.message).toBe(NO_UNITS));
test('Einheiten, die der Kern selbst wählt, stimmen mit units.ts überein', () => {
  for (const [from, to] of [['1<kg>*<m>/<s>^2', 'N'], ['1<t>*<m>/<s>^2', 'kN'], ['1<N>/<m>^2', 'Pa'], ['1<N>/<dm>^2', 'hPa'], ['1<N>/<mm>^2', 'MPa'], ['1<A>*<s>', 'C'], ['1<J>/<C>', 'V'], ['1<V>/<mA>', 'kΩ'], ['1<C>/<V>', 'F'], ['1<V>*<s>/<A>', 'H'],
    ['1<V>*<s>/<m>^2', 'T'], ['1<MW>*<h>', 'MWh'], ['1<A>*<h>', 'Ah'], ['1<µA>*<s>', 'µC'], ['1<J>/<s>', 'W']]) expect(tight(calc(u(from!)).latex)).toBe(`1<${to}>`);
});
test('jede selbst gewählte Einheit ist auch lesbar', () => {
  const rows = [...readFileSync('src/engine/exact.py', 'utf8').matchAll(/\("(\w+|Ω)", "( [a-zA-Zµ]+)"\)/gu)];
  expect(rows.length).toBe(14);
  expect(rows.flatMap(([, name, prefixes]) => [...prefixes!].map((x) => x.trim() + name)).filter((n) => !findUnit(n))).toEqual([]);
});

test('eine getippte Dezimalzahl wird nicht zur Wurzel', () => {
  const r = calc('1{,}4142135624');
  expect(r.latex).not.toContain('sqrt');
  expect(Number(r.approx[0])).toBe(1.4142135624);
});

test('Lösungen, die nicht im Definitionsbereich liegen, fallen weg', () => {
  expect(values(solve(S`\ln(x)+\ln(x-1)=\ln(6)`))).toEqual([3]);
  expect(values(solve(S`\sqrt{x+2}=x`))).toEqual([2]);
  expect(values(solve(S`\ln(x^2)=0`))).toEqual([-1, 1]);
  expect(solve(S`\ln(x)=\ln(x-1)+\ln(x+1)`).solutions).toHaveLength(1);
});
test('faktor zerlegt ganze Zahlen in Primfaktoren, Rechnen damit geht weiter', () => {
  const tex = (n: string) => calc(S`\operatorname{faktor}(${n})`).latex.replace(/\s/g, '');
  expect(['360', '-12', '7', '1', '0', '2^{10}'].map(tex)).toEqual([S`2^{3}\cdot3^{2}\cdot5`, S`-2^{2}\cdot3`, '7', '1', '0', '2^{10}']);
  expect(calc(S`\operatorname{faktor}(360)+1`).latex).toBe('361');
  expect(calc(calc(S`\operatorname{faktor}(360)`).latex).latex).toBe('360');
  expect(calc(S`\operatorname{faktor}(10^{60}+7)`).ok).toBe(true);
}, 20_000);
test('Fällt die Unbekannte weg, ist das eine Antwort', () => {
  expect(solve('x=x')).toMatchObject({ ok: true, solutions: [], text: 'Die Gleichung stimmt immer.' });
  expect(solve('x=x+1')).toMatchObject({ ok: true, solutions: [], text: 'Keine reelle Lösung.' });
  expect(solve('1=2').ok).toBe(false);
});
