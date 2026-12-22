import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPyodide } from 'pyodide';
import { beforeAll, expect, test } from 'vitest';
import type { Env } from '../../src/core/fast';
import { parse, parseEquation } from '../../src/core/parse';
import { installCore } from '../../src/engine/modules';
import { EN } from '../../src/i18n';

interface Step { rule: string; args?: Record<string, string>; math: string; detail?: string[]; sub?: Step[] }
interface Way { ok: boolean; title: string; steps: Step[]; ways?: { name: string; steps: Step[] }[]; result: any; error?: { kind: string; message: string } }

let evaluate: (request: string) => string;
let texts: string[] = [];
/** Sammelt jeden Regeltext aus steps.py, auch die in Verzweigungen. */
const COLLECT = `
import ast, json
def strings(n):
    if isinstance(n, ast.Constant): return [n.value] if isinstance(n.value, str) else []
    if isinstance(n, ast.IfExp): return strings(n.body) + strings(n.orelse)
    return []
name = lambda f: f.attr if isinstance(f, ast.Attribute) else getattr(f, "id", "")
json.dumps(sorted({s for n in ast.walk(ast.parse(source)) if isinstance(n, ast.Call) and name(n.func) in ("step", "T") and n.args for s in strings(n.args[0])}))
`;
beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../public/pyodide/', import.meta.url));
  const py = await loadPyodide({ indexURL: dir, packageCacheDir: dir });
  await py.loadPackage('sympy', { messageCallback: () => {} });
  evaluate = installCore(py).evaluate;
  py.globals.set('source', readFileSync('src/engine/steps.py', 'utf8'));
  texts = JSON.parse(py.runPython(COLLECT) as string) as string[];
}, 60_000);

const S = String.raw;
const env: Env = { vars: { A: { t: 'num', v: '5' } }, ans: { t: 'num', v: '12' } };
const ask = (kind: string, latex: string, angle = 'rad') => {
  const eq = /=/.test(latex.replace(/_\{\w=/g, ''));
  const r = eq ? parseEquation(latex) : parse(latex);
  if (!r.ok) throw new Error(`${latex}: ${r.error.message}`);
  const what = eq ? { sides: r.value } : { expr: r.value };
  return JSON.parse(evaluate(JSON.stringify({ kind, ...what, env, angle })));
};
const seen = new Set<string>();
const collect = (steps: Step[]) => steps.forEach((s) => { seen.add(s.rule); for (const [, n] of s.rule.matchAll(/\{(\w+)\}/g)) expect(s.args?.[n!], s.rule).toBeTypeOf('string'); collect(s.sub ?? []); });
const way = (latex: string, angle?: string): Way => {
  const w = ask('steps', latex, angle) as Way;
  if (w.ok) {
    seen.add(w.title);
    collect(w.steps);
    w.ways?.forEach((x) => { seen.add(x.name); collect(x.steps); });
  }
  return w;
};
const plain = (s: string | null | undefined) => (s ?? '').replace(/\\left|\\right|\\displaystyle|\s/g, '').replaceAll('{,}', ',');
const maths = (steps: Step[]): string[] => steps.flatMap((s) => [plain(s.math), ...(s.detail ?? []).map(plain), ...maths(s.sub ?? [])]);
const rules = (steps: Step[]): string[] => steps.flatMap((s) => [s.rule, ...rules(s.sub ?? [])]);
const D = (f: string) => S`\frac{\mathrm{d}}{\mathrm{d}x}(${f})`;
const I = (f: string, at = '') => S`\int${at} ${f}\,\mathrm{d}x`;

test.each([
  [S`\frac{1}{4}+\frac{1}{6}`, S`\frac{5}{12}`], [S`\frac{3}{4}-\frac{1}{4}`, S`\frac{1}{2}`], [S`\frac{2}{3}\cdot\frac{9}{4}`, S`\frac{3}{2}`], [S`\frac{2}{3}\div\frac{4}{9}`, S`\frac{3}{2}`], [S`\frac{84}{126}`, S`\frac{2}{3}`],
  ['2+3\\cdot4', '14'], ['(2+3)\\cdot4', '20'], ['2+3\\cdot(4-1)^2', '29'], ['2^{10}', '1024'], ['(-2)^3', '-8'], ['-2^2', '-4'], ['10^{-2}', S`\frac{1}{100}`], [S`8^{\frac{2}{3}}`, '4'],
  [S`200+19\%`, '238'], [S`200-15\%`, '170'], [S`19\%\cdot50`, S`\frac{19}{2}`], [S`\sqrt{72}`, S`6\sqrt{2}`], [S`\sqrt{144}`, '12'], [S`\sqrt[3]{54}`, S`3\sqrt[3]{2}`], [S`\sqrt{6}\cdot\sqrt{10}`, S`2\sqrt{15}`], [S`\frac{1}{\sqrt2}`, S`\frac{\sqrt{2}}{2}`],
  [S`2\!\frac{1}{2}+\frac{3}{4}`, S`\frac{13}{4}`], [S`\operatorname{ggT}(84;36)`, '12'], [S`\operatorname{kgV}(12;18)`, '36'], ['360', S`2^{3}\cdot3^{2}\cdot5`], ['5!', '120'], [S`\operatorname{nCr}(6;2)`, '15'], [S`\left|-\frac34\right|`, S`\frac{3}{4}`],
  [S`(2+3i)(1-i)`, '5+i'], ['0{,}25\\cdot4+1{,}5', S`\frac{5}{2}`], ['A^2+1', '26'], ['\\mathrm{Ans}\\div4', '3'],
  [S`\operatorname{ausmult}((x+1)^2)`, 'x^{2}+2x+1'], [S`\operatorname{faktor}(x^2-9)`, '(x-3)(x+3)'], [S`\operatorname{faktor}(x^3-6x^2+11x-6)`, '(x-3)(x-2)(x-1)'], [S`\operatorname{faktor}(x^4-16)`, '(x-2)(x+2)(x^{2}+4)'],
  [D('x^2'), '2x'], [D('3x^2+2x-5'), '6x+2'], [D(S`\sin(x)\cdot x`), S`x\cos{(x)}+\sin{(x)}`], [D(S`\sin(2x)`), S`2\cos{(2x)}`], [D(S`\ln(3x)`), S`\frac{1}{x}`], [D('2^x'), S`2^{x}\ln{(2)}`], [D(S`\frac{1}{x^2+1}`), S`-\frac{2x}{(x^{2}+1)^{2}}`], [D(S`\frac{x}{x+1}`), S`\frac{1}{(x+1)^{2}}`], [D('5'), '0'],
  [I('x^2'), S`\frac{x^{3}}{3}`], [I(S`\sin(2x)`), S`-\frac{\cos{(2x)}}{2}`], [I(S`x\exponentialE^x`), S`(x-1)e^{x}`], [I(S`\frac{2x}{x^2+1}`), S`\ln{(x^{2}+1)}`], [I(S`\arctan(x)`), S`x\arctan{(x)}-\frac{\ln{(x^{2}+1)}}{2}`],
  [I('x^2', '_0^3'), '9'], [I(S`\sin(x)`, S`_0^{\pi}`), '2'], [I(S`\frac{1}{x^2}`, S`_1^{\infty}`), '1'], [I(S`x\exponentialE^x`, '_0^1'), '1'],
  [S`\lim_{x\to2}(x^2+1)`, '5'], [S`\lim_{x\to1}\frac{x^2-1}{x-1}`, '2'], [S`\lim_{x\to0}\frac{\sin(x)}{x}`, '1'], [S`\lim_{x\to\infty}\frac{3x^2+1}{x^2-x}`, '3'], [S`\lim_{x\to\infty}(1+\frac2x)^x`, 'e^{2}'], [S`\lim_{x\to\infty}(\sqrt{x^2+x}-x)`, S`\frac{1}{2}`], [S`\lim_{x\to\infty}(x^3-x)`, S`\infty`],
  [S`\sum_{k=1}^{4}k^2`, '30'], [S`\sum_{k=1}^{100}k`, '5050'], [S`\sum_{k=0}^{\infty}(\frac12)^k`, '2'], [S`\prod_{k=1}^{5}k`, '120'],
])('%s = %s', (latex, want) => {
  const w = way(latex);
  expect(w.error).toBeUndefined();
  expect(w.steps.length).toBeGreaterThan(0);
  expect(plain(w.result.latex)).toBe(want);
  // Der letzte Schritt endet wirklich beim Ergebnis, nicht nur daneben.
  const goal = { [S`\frac{5}{2}`]: '2,5', [S`\frac{19}{2}`]: '9,5' }[want] ?? want;
  expect(plain(w.steps.at(-1)!.math).replace(/\+C$/, '').endsWith(goal), maths(w.steps).join('\n')).toBe(true);
});

test.each<[string, string[]]>([
  ['2x+3=7', ['2']], ['5x-3=2x+9', ['4']], [S`\frac{x}{2}+\frac{x}{3}=5`, ['6']], ['0{,}5x+1{,}5=3', ['3']], ['3(x+2)=18', ['4']],
  ['x^2-5x+6=0', ['2', '3']], ['x^2-9=0', ['-3', '3']], ['2x^2-4x-6=0', ['-1', '3']], ['x^2+2x+1=0', ['-1']], ['x(x-2)=8', ['-2', '4']], ['x^2-2=0', [S`-\sqrt{2}`, S`\sqrt{2}`]],
  ['x^3-6x^2+11x-6=0', ['1', '2', '3']], ['x^4-5x^2+4=0', ['-2', '-1', '1', '2']], ['x^3-2x^2=0', ['0', '2']], ['x^5-x=0', ['-1', '0', '1']], ['(x^2-4)(x+3)=0', ['-3', '-2', '2']],
  [S`\frac{2}{x}=\frac{x}{8}`, ['-4', '4']], [S`\frac{x^2-1}{x-1}=0`, ['-1']], [S`\sqrt{x+2}=x`, ['2']], [S`\sqrt{x}+x=6`, ['4']], [S`\left|x-1\right|=3`, ['-2', '4']],
  ['2^x=8', ['3']], ['3^{2x}=81', ['2']], ['10^x=1000', ['3']], [S`\ln(x)=2`, ['e^{2}']], [S`2\ln(x)=\ln(9)`, ['3']], [S`\ln(x)+\ln(x-1)=\ln(6)`, ['3']], [S`\frac1x=0`, []], [S`\sin(2x)=2`, []],
])('%s hat die Lösungen %s', (latex, want) => {
  const w = way(latex);
  expect(w.error).toBeUndefined();
  expect(w.result.solutions.map((s: any) => plain(s.latex))).toEqual(want);
  const all = maths(w.steps);
  for (const x of want) expect(all.some((m) => m.endsWith(`=${x}`) || m.includes(`=${x},`)), `${x} in\n${all.join('\n')}`).toBe(true);
});

const has = (latex: string, parts: string[], angle?: string) => {
  const w = way(latex, angle);
  const all = maths(w.steps);
  for (const p of parts) expect(all.some((m) => m.includes(p)), `${p} in\n${all.join('\n')}`).toBe(true);
  return w;
};
test('Bruch: Hauptnenner und Erweitern', () => { has(S`\frac{1}{4}+\frac{1}{6}`, [S`\frac{3}{12}+\frac{2}{12}`, S`\frac{1\cdot3}{4\cdot3}`, S`\frac{3+2}{12}`]); });
test('Punkt vor Strich in der richtigen Reihenfolge', () => { expect(maths(way('2+3\\cdot(4-1)^2').steps).filter((m) => m.startsWith('2+'))).toEqual(['2+3\\cdot3^{2}', '2+3\\cdot9', '2+27', '2+27=29']); });
test('Prozentaufschlag', () => { has(S`200+19\%`, [S`200\cdot\frac{19}{100}`, '38']); });
test('Wurzel: größte Quadratzahl', () => { has(S`\sqrt{72}`, [S`72=36\cdot2`, S`\sqrt{36}\cdot\sqrt{2}`]); });
test('Euklid', () => { has(S`\operatorname{ggT}(84;36)`, [S`84=2\cdot36+12`, S`36=3\cdot12`]); });
test('pq, Mitternacht und Ergänzung führen zum selben Ergebnis', () => {
  const w = has('2x^2-4x-6=0', ['p=-2']);
  expect(w.ways!.map((x) => x.name)).toEqual(['pq-Formel', 'Mitternachtsformel', 'Quadratische Ergänzung']);
  expect(maths(w.ways![1]!.steps).some((m) => m.includes(S`2\cdot2`) && m.includes(S`\pm\sqrt{`))).toBe(true);
  for (const x of w.ways!) expect(maths(x.steps).some((m) => m.includes('x_{1}=-1,') && m.includes('x_{2}=3'))).toBe(true);
});
test('Wurzelgleichung wirft die falsche Lösung nach der Probe weg', () => { expect(rules(way(S`\sqrt{x+2}=x`).steps)).toEqual(expect.arrayContaining(['Quadriere beide Seiten.', 'Probe: {a} passt.', 'Probe: {a} passt nicht und fällt weg.'])); });
test('Bruchgleichung schließt den Nenner 0 aus', () => { has(S`\frac{x^2-1}{x-1}=0`, [S`x\neq1`]); });
test('Biquadratisch über Substitution', () => { has('x^4-5x^2+4=0', ['z=x^{2}', 'z^{2}-5z+4=0']); });
test('Polynomdivision nach geratener Nullstelle', () => { expect(rules(way('x^3-6x^2+11x-6=0').steps)).toEqual(expect.arrayContaining(['Probiere die Teiler von {c}: {v} = {r} ist eine Nullstelle.', 'Teile durch {d} (Polynomdivision).'])); });
test('Kettenregel', () => { has(D(S`\sin(2x)`), ['u=2x', "u'=2"]); });
test('Produktregel', () => { expect(way(D(S`\sin(x)\cdot x`)).steps[0]!.rule).toMatch(/^Produktregel/); });
test('Partielle Integration', () => { has(I(S`x\exponentialE^x`), ["u=x", "v'=e^{x}", "u'=1"]); });
test('Partialbrüche', () => { has(I(S`\frac{1}{x^2-1}`), [S`\frac{A}{x-1}+\frac{B}{x+1}`, S`A=\frac{1}{2}`]); });
test('Grenzen werden eingesetzt', () => { has(I('x^2', '_0^3'), ['F(3)=', 'F(0)=', '9-0=9']); });
test('0/0 wird gekürzt', () => { has(S`\lim_{x\to1}\frac{x^2-1}{x-1}`, ['(x-1)(x+1)']); });
test('Grad: Ableitung und Gleichung', () => {
  expect(plain(way(D(S`\sin(x)`), 'deg').result.latex)).toContain(S`\pi`);
  has(S`\sin(x)=\frac12`, ['=30', '180-30=150'], 'deg');
});
test('Kein Weg heißt kein Weg', () => {
  for (const [latex, text] of [['\\sqrt{2}', 'Hier gibt es nichts'], ['x^4-x-1=0', 'keine glatten'], ['0^0', 'Festlegung'], [S`\cos(x)=x`, 'noch keinen Weg']] as const) {
    const w = way(latex);
    expect(w.ok).toBe(false);
    expect(w.error).toMatchObject({ kind: 'noform', message: expect.stringContaining(text) });
  }
  expect(way(S`\frac{5}{0}`).ok).toBe(false);
});

/** Fester Zufall, damit ein Fehlschlag wiederholbar ist. */
let seed = 20261;
const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const num = () => String(rnd(12) + 1);
const term = (depth: number): string => {
  if (!depth) return rnd(4) ? num() : S`\frac{${num()}}{${num()}}`;
  const [a, b] = [term(depth - 1), term(depth - 1)];
  return [`${a}+${b}`, `(${a}-${b})`, S`(${a})\cdot(${b})`, S`\frac{${a}}{${b}}`, `(${a})^2`, S`\sqrt{(${a})^2}+${b}`][rnd(6)]!;
};
test('Zufällige Rechnungen: Weg und Rechenkern sind sich einig', () => {
  let count = 0;
  for (let i = 0; i < 120; i++) {
    const latex = term(1 + rnd(3));
    const core = ask('calculate', latex);
    const w = way(latex);
    if (!w.ok) { if (!core.ok) continue; expect(w.error!.message, latex).toMatch(/nichts mehr/); continue; }
    count++;
    expect(plain(w.result.latex), latex).toBe(plain(core.latex));
    // Rechte Seite des letzten Schritts noch einmal unabhängig ausrechnen.
    const last = w.steps.at(-1)!.math.split(/=(?!.*=)/).at(-1)!;
    expect(Number(ask('calculate', last).approx[0]), `${latex} → ${last}`).toBeCloseTo(Number(core.approx[0]), 6);
  }
  expect(count).toBeGreaterThan(90);
}, 60_000);
test('Zufällige Gleichungen aus bekannten Lösungen', () => {
  for (let i = 0; i < 40; i++) {
    const [a, p, q] = [rnd(4) + 1, rnd(19) - 9, rnd(19) - 9];
    const latex = i % 2 ? `${a}(x-(${p}))(x-(${q}))=0` : `${a}x^2+(${-a * (p + q)})x+(${a * p * q})=0`;
    const w = way(latex);
    expect(w.error, latex).toBeUndefined();
    expect(w.result.solutions.map((s: any) => Number(s.latex)), latex).toEqual([...new Set([p, q])].sort((x, y) => x - y));
  }
}, 60_000);
test('Jeder Text ist übersetzt', () => {
  expect(texts.length).toBeGreaterThan(200);
  expect([...new Set([...texts, ...seen])].filter((s) => !(s in EN))).toEqual([]);
});
