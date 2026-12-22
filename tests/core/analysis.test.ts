import { describe, expect, test } from 'vitest';
import { type Angle, evalFast } from '../../src/core/fast';
import { parse } from '../../src/core/parse';
import { area, crossings, derivative, differentiate, exactly, extrema, type F, fit, inflections, integrate, marks, tangent, zeros } from '../../src/core/analysis';

const near = (got: number[], want: number[], digits = 7) => {
  expect(got.map((v) => Number(v.toFixed(5)))).toHaveLength(want.length);
  got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, digits));
};
const xs = (ps: { x: number }[]) => ps.map((p) => p.x);
const cubic: F = (x) => x ** 3 - 3 * x;
const inv: F = (x) => (x === 0 ? NaN : 1 / x);
const tan: F = (x) => (Math.cos(x) === 0 ? NaN : Math.tan(x));

describe('Nullstellen', () => {
  test('Polynom', () => near(zeros(cubic, -4, 4), [-Math.sqrt(3), 0, Math.sqrt(3)]));
  test('glatte Werte werden genau getroffen', () => expect(zeros((x) => x * x - 0.25, -3, 3)).toEqual([-0.5, 0.5]));
  test('doppelte Nullstelle, nur berührt', () => near(zeros((x) => (x - 1) ** 2, -4, 4), [1]));
  test('vierfach und doppelt gemischt', () => near(zeros((x) => x ** 4 * (x - 2), -4, 4), [0, 2], 5));
  test('knapp daneben ist keine', () => expect(zeros((x) => x * x + 1e-6, -4, 4)).toEqual([]));
  test('zwei dicht beieinander', () => near(zeros((x) => (x - 1) * (x - 1.002), -4, 4), [1, 1.002]));
  test('Betrag', () => near(zeros(Math.abs, -4, 4), [0]));
  test('Pol ist keine', () => { expect(zeros(inv, -4, 4)).toEqual([]); near(zeros(tan, -4, 4), [-Math.PI, 0, Math.PI]); });
  test('Sprung ist keine', () => { expect(zeros((x) => Math.sign(x) || 1, -4, 4)).toEqual([]); expect(zeros((x) => Math.floor(x) + 0.5, -4, 4)).toEqual([]); });
  test('konstant 0 hat keine einzelnen', () => { expect(zeros(() => 0, -4, 4)).toEqual([]); expect(zeros((x) => Math.max(0, x), -4, 4)).toEqual([]); });
  test('am Rand des Definitionsbereichs', () => near(zeros((x) => (x <= 0 ? NaN : Math.log(x)), -4, 4), [1]));
});

describe('Hoch- und Tiefpunkte', () => {
  test('Polynom', () => expect(extrema(cubic, -4, 4)).toEqual([{ kind: 'max', x: -1, y: 2 }, { kind: 'min', x: 1, y: -2 }]));
  test('Knick', () => expect(extrema((x) => Math.abs(x - 1), -4, 4)).toEqual([{ kind: 'min', x: 1, y: 0 }]));
  test('schiefer Knick', () => near(xs(extrema((x) => Math.max(-x, 3 * x), -4, 4)), [0]));
  test('sehr flach', () => near(xs(extrema((x) => x ** 4, -4, 4)), [0], 4));
  test('Sattelpunkt, konstant, Gerade, Pole, Sprünge: keine', () => {
    const jumps: F = (x) => x - Math.floor(x);
    for (const f of [(x: number) => x ** 3, () => 5, (x: number) => 2 * x + 1, inv, tan, (x: number) => (x ? 1 / x ** 2 : NaN), Math.floor, jumps, (x: number) => Math.sin(x) ** 2 + Math.cos(x) ** 2]) expect(extrema(f, -4, 4)).toEqual([]);
  });
  test('genau', () => near(xs(extrema((x) => x * Math.exp(-x) + 100, -4, 4)), [1], 6));
});

describe('Wendepunkte', () => {
  test('Polynom', () => near(inflections(cubic, -4, 4), [0]));
  test('Sinus', () => near(inflections(Math.sin, -4, 4), [-Math.PI, 0, Math.PI]));
  test('Glocke', () => near(inflections((x) => Math.exp(-x * x), -4, 4), [-Math.SQRT1_2, Math.SQRT1_2], 5));
  test('keine bei Gerade, Parabel, Betrag, Pol, Sprung und Knick', () => {
    for (const f of [(x: number) => 0.1 * x + 7, (x: number) => x * x, (x: number) => x ** 4, Math.abs, inv, (x: number) => Math.sign(x), Math.floor, (x: number) => Math.abs(x * x - 1), () => 3]) expect(inflections(f, -4, 4)).toEqual([]);
  });
});

describe('Schnittpunkte und Liste', () => {
  test('Kurve und Gerade', () => near(crossings(cubic, (x) => x, -4, 4), [-2, 0, 2]));
  test('Berührung', () => near(crossings((x) => x * x, (x) => 2 * x - 1, -4, 4), [1]));
  test('gleiche Kurven schneiden sich nicht einzeln', () => expect(crossings(cubic, cubic, -4, 4)).toEqual([]));
  test('über einen Pol hinweg', () => expect(crossings(inv, () => 0, -4, 4)).toEqual([]));
  test('alles zusammen, nach x geordnet', () => {
    const all = marks([cubic, (x) => x], -4, 4);
    expect(all.filter((m) => m.kind === 'cross').map((m) => [m.x, m.y, m.curve, m.other])).toEqual([[-2, -2, 0, 1], [0, 0, 0, 1], [2, 2, 0, 1]]);
    expect(all.filter((m) => m.kind === 'intercept').map((m) => [m.y, m.curve])).toEqual([[0, 0], [0, 1]]);
    expect(xs(all)).toEqual(xs(all).sort((a, b) => a - b));
  });
  test('zu dicht gedrängte einer Art fallen weg, andere bleiben', () => {
    const all = marks([(x) => Math.sin(50 * x), (x) => x - 1], -4, 4);
    expect(all.length).toBeLessThan(60);
    expect(all.some((m) => m.kind === 'zero' && m.curve === 1 && m.x === 1)).toBe(true);
  });
  test('kein y-Achsenabschnitt an einer Lücke', () => expect(marks([inv], -4, 4)).toEqual([]));
});

describe('Ableitung und Tangente', () => {
  test('Tangente', () => { const t = tangent((x) => x * x, 3)!; expect(t.m).toBeCloseTo(6, 9); expect(t.b).toBeCloseTo(-9, 8); });
  test('Knick, Sprung, Pol, senkrecht und Rand: keine', () => {
    for (const f of [Math.abs, Math.floor, inv, Math.cbrt, Math.sqrt]) expect(tangent(f, 0)).toBeNull();
  });
  test('steil ist nicht senkrecht', () => expect(tangent((x) => 1e4 * x, 0)!.m).toBeCloseTo(1e4, 5));
  test('Ableitung', () => {
    const d = derivative(Math.sin);
    for (const x of [-3, 0, 0.7, 40]) expect(d(x)).toBeCloseTo(Math.cos(x), 8);
    expect(derivative(Math.abs)(0)).toBeNaN();
    expect(derivative(() => 4)(2)).toBe(0);
  });
});

describe('Integral', () => {
  const value = (f: F, a: number, b: number) => { const r = integrate(f, a, b); expect(r.status).toBe('ok'); return r.value; };
  test('Vorzeichenwechsel', () => { expect(value(cubic, -1, 2)).toBeCloseTo(-0.75, 10); expect(value(Math.sin, 0, 2 * Math.PI)).toBeCloseTo(0, 10); });
  test('Betrag und Sprung', () => { expect(value(Math.abs, -1, 2)).toBeCloseTo(2.5, 9); expect(value(Math.floor, 0, 3.5)).toBeCloseTo(4.5, 7); });
  test('Lücke, die man schließen kann', () => expect(value((x) => (x ? Math.sin(x) / x : NaN), -1, 1)).toBeCloseTo(1.8921661407, 9));
  test('am Rand unendlich hoch, Fläche trotzdem endlich', () => { expect(value((x) => (x > 0 ? 1 / Math.sqrt(x) : NaN), 0, 1)).toBeCloseTo(2, 6); expect(value((x) => (x > 0 ? Math.log(x) : NaN), 0, 1)).toBeCloseTo(-1, 8); });
  test.each<[string, F, number, number]>([['1/x', inv, -1, 1], ['1/x schief', inv, -1, 2], ['1/x ab 0', inv, 0, 1], ['1/x²', (x) => (x ? 1 / x ** 2 : NaN), -1, 1], ['tan', tan, 0, 2]])('%s: Pol, keine endliche Fläche', (_n, f, a, b) => expect(integrate(f, a, b).status).toBe('infinite'));
  test('außerhalb des Definitionsbereichs', () => expect(integrate(Math.sqrt, -1, 1).status).toBe('gap'));
  test('Breite 0', () => expect(integrate(inv, 2, 2)).toEqual({ value: 0, status: 'ok' }));
});

describe('Fläche', () => {
  test('über und unter der Achse', () => {
    const r = area(cubic, null, -1, 2);
    expect(r.status).toBe('ok');
    expect(r.above).toBeCloseTo(1.5, 8); expect(r.below).toBeCloseTo(2.25, 8);
    expect(r.integral).toBeCloseTo(-0.75, 9); expect(r.total).toBeCloseTo(3.75, 8);
    near(r.cuts, [0, Math.sqrt(3)]);
  });
  test('zwischen zwei Kurven', () => { const r = area((x) => x, (x) => x * x, 0, 1); expect(r.total).toBeCloseTo(1 / 6, 10); expect(r.below).toBe(0); });
  test('Reihenfolge der Grenzen ist egal', () => expect(area((x) => x, null, 2, 0)).toEqual(area((x) => x, null, 0, 2)));
  test('Sprung über die Achse', () => { const r = area((x) => Math.sign(x), null, -1, 2); expect(r.above).toBeCloseTo(2, 6); expect(r.below).toBeCloseTo(1, 6); });
  test('Pol', () => expect(area(inv, null, -1, 1).status).toBe('infinite'));
});

describe('Passender Ausschnitt', () => {
  const holds = (w: { x0: number; x1: number; y0: number; y1: number }, x: number, y: number) => x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1;
  test('zeigt alle wichtigen Punkte', () => { const w = fit([cubic, (x) => x], 1.5); for (const [x, y] of [[-2, -2], [2, 2], [-1, 2], [1, -2]]) expect(holds(w, x!, y!)).toBe(true); expect(w.x1 - w.x0).toBeLessThan(12); });
  test('hohe Parabel, weit weg', () => { const w = fit([(x) => (x - 40) ** 2 - 900], 1.5); for (const [x, y] of [[10, 0], [70, 0], [40, -900]]) expect(holds(w, x!, y!)).toBe(true); });
  test('Sinus in Grad zeigt mindestens eine Periode', () => { const w = fit([(x) => Math.sin((x * Math.PI) / 180)], 1.5); expect(w.x1 - w.x0).toBeGreaterThanOrEqual(360); expect(w.y1 - w.y0).toBeLessThan(6); });
  test('Sinus im Bogenmaß bleibt lesbar', () => { const w = fit([Math.sin], 1.5); expect(w.x1 - w.x0).toBeLessThan(20); expect(w.x1 - w.x0).toBeGreaterThan(6); });
  test('ein Pol sprengt die Höhe nicht', () => { const w = fit([inv], 1.5); expect(w.y1 - w.y0).toBeLessThan(40); expect(holds(w, 0, 0)).toBe(true); });
  test('ohne Kurven und mit konstanter Kurve', () => { expect(holds(fit([], 1.5), 0, 0)).toBe(true); expect(holds(fit([() => 250], 1.5), 0, 250)).toBe(true); });
});

const read = (latex: string) => { const r = parse(latex); if (!r.ok) throw new Error(r.error.message); return r.value; };
const none = { vars: { A: { t: 'num', v: '3' } as const }, ans: null };
const run = (e: ReturnType<typeof read>, x: number, angle: Angle = 'rad') => evalFast(e, none, angle, { x, a: 2 });
describe('Ableiten nach Regeln', () => {
  test.each<[string, number[]]>([
    ['x^3-3x', [-2, 0, 1.3]], [String.raw`\frac{x^2+1}{x-4}`, [-2, 1.3]], [String.raw`a\sin(2x)+A`, [-2, 0.4]], [String.raw`\exponentialE^{-x^2}`, [-1, 0.7]], ['2^x', [-1, 3]], ['x^x', [0.5, 2]],
    [String.raw`\sqrt{x}`, [0.5, 9]], [String.raw`\sqrt[3]{x}`, [-8, 2]], [String.raw`x^{\frac13}`, [-8, 2]], [String.raw`x^{\frac23}`, [-8, 2]], [String.raw`\tan(x)`, [0.3, 2]], [String.raw`\arcsin(x)\arctan(x)+\arccos(x)`, [0.3]],
    [String.raw`\ln(x)\log(x)+\log_2(x)`, [0.4, 5]], [String.raw`\left|x-1\right|`, [-2, 3]], [String.raw`\sinh(x)\cosh(x)-\tanh(x)`, [0.6]], [String.raw`\cot(x)+\sec(x)-\csc(x)`, [0.6]],
    [String.raw`\operatorname{arsinh}(x)+\operatorname{artanh}(\frac{x}{9})`, [0.6, -3]], [String.raw`\operatorname{arcosh}(x)`, [2]], ['x\\%+3', [1]],
  ])('%s', (latex, at) => {
    const e = read(latex);
    for (const angle of ['rad', 'deg'] as const) {
      const d = differentiate(e, angle)!;
      for (const x of at) expect(run(d, x, angle)).toBeCloseTo(derivative((v) => run(e, v, angle))(x), 6);
    }
  });
  test('am Knick nicht definiert', () => expect(run(differentiate(read(String.raw`\left|x\right|`), 'rad')!, 0)).toBeNaN());
  test('was keine Regel hat', () => { for (const s of ['x!', String.raw`\operatorname{abrunden}(x)`]) expect(differentiate(read(s), 'rad')).toBeNull(); });
  test('die Ableitung einer Geraden ist glatt', () => { const d = differentiate(read('2x+1'), 'rad')!; expect(marks([(x) => run(d, x)], -4, 4).map((m) => m.kind)).toEqual(['intercept']); });
});
describe('Exakter Wert zu einer Dezimalzahl', () => {
  test.each([[0, '0'], [-3, '-3'], [0.5, '\\frac{1}{2}'], [-1 / 3, '-\\frac{1}{3}'], [Math.sqrt(3), '\\sqrt{3}'], [-Math.SQRT1_2, '-\\sqrt{\\frac{1}{2}}'], [Math.PI, '\\pi'], [-Math.PI / 6, '-\\frac{\\pi}{6}'], [2.5 * Math.PI, '\\frac{5\\pi}{2}'], [1.25, '\\frac{5}{4}']])('%d', (v, latex) => {
    expect(exactly(v)).toBe(latex);
    expect(run(read(latex), 0)).toBeCloseTo(v, 12);
  });
  test('sonst nichts', () => { for (const v of [Math.E, 0.123456789, 1e9 + 0.1, NaN]) expect(exactly(v)).toBeNull(); });
});
