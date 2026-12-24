import '../../src/core/parse';
import { describe, expect, test } from 'vitest';
import type { Env } from '../../src/core/fast';
import { CONSTANTS } from '../../src/core/constants';
import { check, example, FORMULA_GROUPS, type Formula, FORMULAS, fromBase, GEOMETRY, type Known, readNumber, searchFormulas, solve, toBase, unitOf, unitsFor } from '../../src/core/formulas';
import { unit } from '../../src/core/units';
import { EN } from '../../src/i18n';

/** Von Hand oder mit bekannten Tabellen gerechnet, in der voreingestellten Einheit der ersten Größe. */
const EXPECTED: Record<string, number[]> = {
  percent: [30], change: [15], discount: [63.92], vat: [119], tip: [23.1], rule3: [91.2], interest: [30], compound: [1480.24428492], savings: [15528.2279446], loan: [188.712336442],
  fuel: [27.3], fuelcost: [47.775], speed: [100], pace: [55], powercost: [2.1], bmi: [22.8571428571],
  circle: [28.2743338823], circumference: [31.4159265359], sector: [12.5663706144], arc: [4.18879020479], ring: [50.2654824574], ellipse: [47.1238898038], rectangle: [24], perimeter: [20], trianglearea: [20], trapezoid: [16.5],
  polygon: [10.3923048454], cube: [27], cuboid: [60], cuboidsurface: [94], diagonal: [13], cylinder: [282.743338823], cylindersurface: [245.04422698], cone: [37.6991118431], conesurface: [75.3982236862], sphere: [113.097335529], spheresurface: [314.159265359], pyramid: [48], torus: [394.784176044],
  pythagoras: [5], sine: [7.07106781187], cosine: [7], heron: [84], sas: [7.5], anglesum: [70], rightsin: [30], rightcos: [60], righttan: [45],
  quadratic: [2, 3], slope: [3], distance: [5], logarithm: [3], arithmetic: [39], arithmeticsum: [5050], geometric: [162], geometricsum: [1023], halflife: [12.5],
  accelerate: [14], way: [32], speedway: [20], fall: [19.6133], stopping: [25.9452160494], throw: [40.7886485191], newton: [6], weight: [686.4655], friction: [30], hooke: [5], torque: [10], lever: [25], centripetal: [8000], circular: [6.28318530718],
  gravitation: [687.38], momentum: [10], density: [2.7], pressure: [10], depth: [98.0665], buoyancy: [19.6133],
  work: [50], potential: [196.133], kinetic: [50], spring: [1], power: [50], efficiency: [80], einstein: [8.987551787e13],
  ohm: [5], electricpower: [460], heatpower: [40], voltagepower: [24], series: [320], parallel: [20], divider: [8], led: [150], charge: [1], wire: [0.118666666667], capacitor: [1.2], capacitorenergy: [0.05], capacitorseries: [2], rc: [1], coulomb: [8.98755179],
  heat: [335.2], mixing: [60], melting: [334], gas: [1013.2486], gaschange: [2.40934675081], expansion: [3.6], conduction: [40], wien: [501.518],
  wave: [340], period: [20], pendulum: [2.00640929], oscillator: [0.628318530718], lens: [20], image: [4], refraction: [19.4712206345], photon: [2.47968396866], loudness: [60], doppler: [482.172523962],
  moles: [2], gasvolume: [44.8279390900], particles: [6.02214076e23], concentration: [0.25], solution: [2.922], dilution: [50], ph: [3], massfraction: [5], blend: [20],
  download: [112], picture: [6.2208], audio: [10.584], states: [256], ppi: [141.21199807],
};
const env: Env = { vars: {}, ans: null };
const close = (a: number, b: number, digits = 9) => expect(Math.abs(a - b), `${a} statt ${b}`).toBeLessThanOrEqual(10 ** -digits * Math.max(1e-300, Math.abs(b)));
const solvable = FORMULAS.filter((f) => f.quantities.length);
/** Beispielwerte in Grundeinheiten samt der ersten Größe. */
const complete = (f: Formula, first: number): Known => ({ ...example(f), [f.quantities[0]!.id]: first });

describe('Daten', () => {
  test('rund hundert Formeln, eindeutig, jede Gruppe gefüllt', () => {
    expect(FORMULAS.length).toBeGreaterThanOrEqual(90);
    expect(new Set(FORMULAS.map((f) => f.id)).size).toBe(FORMULAS.length);
    for (const g of FORMULA_GROUPS) expect(FORMULAS.filter((f) => f.group === g.id).length, g.name).toBeGreaterThanOrEqual(5);
    expect(FORMULAS.every((f) => f.quantities.length || f.lines)).toBe(true);
  });
  test('jede Formel hat einen von Hand geprüften Wert', () => expect(solvable.map((f) => f.id).filter((id) => !EXPECTED[id])).toEqual([]));
  test('Konstanten kommen aus der gemeinsamen Tabelle', () => {
    for (const f of FORMULAS) for (const id of [...f.constants, ...f.quantities.flatMap((q) => q.preset ?? [])]) expect(CONSTANTS.some((c) => c.id === id), `${f.id}: ${id}`).toBe(true);
  });
  test('eigene Einheiten verdecken keine aus units.ts, und jede Vorauswahl ist wählbar', () => {
    for (const q of solvable.flatMap((f) => f.quantities.filter((x) => x.unit))) {
      expect(unitsFor(q.unit), q.unit).toContain(q.unit);
      for (const u of unitsFor(q.unit)) expect(unitOf(u), u).toBeTruthy();
    }
    expect([...new Set(solvable.flatMap((f) => f.quantities.flatMap((q) => unitsFor(q.unit))))].filter((u) => unit(u) && unitOf(u) !== unit(u))).toEqual([]);
  });
  test('alles ist übersetzt', () => {
    const texts = [...FORMULA_GROUPS.map((g) => g.name), ...FORMULAS.flatMap((f) => [f.name, f.note ?? '', ...Object.values(f.none), ...f.where.map((w) => w.text), ...f.quantities.map((q) => q.name)])];
    expect([...new Set(texts)].filter((s) => s && !(s in EN))).toEqual([]);
    // Einheitenzeichen dürfen in beiden Sprachen gleich sein; ausgeschriebene Wörter nicht.
    expect(['Jahre', 'Monate', 'pro l', 'pro kWh'].filter((s) => !(s in EN))).toEqual([]);
  });
  test('eine Skizze zu jeder Fläche, jedem Körper und jedem Dreieck', () => {
    expect(FORMULAS.filter((f) => f.group === 'shapes' || f.group === 'triangle').map((f) => f.id).filter((id) => !GEOMETRY.has(id))).toEqual([]);
  });
});

describe('jede Größe jeder Formel lässt sich ausrechnen', () => {
  test.each(solvable.map((f) => [f.id, f] as const))('%s', (id, f) => {
    const first = f.quantities[0]!;
    const r = solve(f, first.id, example(f));
    if (r.kind !== 'solved') throw new Error(`${id}: ${JSON.stringify(r)}`);
    expect(r.values.length).toBe(EXPECTED[id]!.length);
    r.values.forEach((v, i) => close(fromBase(v, first.unit), EXPECTED[id]![i]!, ['gravitation', 'wien', 'gas'].includes(id) ? 4 : 8));
    const all = complete(f, r.values[0]!);
    for (const q of f.quantities) {
      const back = solve(f, q.id, all);
      if (back.kind !== 'solved') throw new Error(`${id}.${q.id}: ${JSON.stringify(back)}`);
      const best = back.values.reduce((a, b) => (Math.abs(b - all[q.id]!) < Math.abs(a - all[q.id]!) ? b : a));
      close(best, all[q.id]!, 8);
    }
  });
});

const f = (id: string) => FORMULAS.find((x) => x.id === id)!;
const deg = (v: number) => toBase(v, 'deg');
describe('mehrere und unmögliche Lösungen', () => {
  test('Sinussatz: zwei Dreiecke passen', () => {
    const r = solve(f('sine'), 'alpha', { a: 7, b: 5, beta: deg(30) });
    expect(r).toMatchObject({ kind: 'solved' });
    if (r.kind === 'solved') expect(r.values.map((v) => Math.round(fromBase(v, 'deg') * 100) / 100)).toEqual([44.43, 135.57]);
  });
  test('Sinussatz: ist a kürzer als b, bleibt nur der spitze Winkel', () => {
    const r = solve(f('sine'), 'alpha', { a: 4, b: 5, beta: deg(30) });
    expect(r.kind === 'solved' && r.values.length).toBe(1);
  });
  test('Kosinussatz: zwei Seiten möglich', () => {
    const r = solve(f('cosine'), 'a', { b: 8, c: 7, gamma: deg(60) });
    if (r.kind !== 'solved') throw new Error(r.kind);
    expect(r.values.length).toBe(2);
    r.values.forEach((v, i) => close(v, [3, 5][i]!));
  });
  test('Wurf: flach und steil', () => {
    const r = solve(f('throw'), 'alpha', { s: 30, v: 20, g: 9.80665 });
    expect(r.kind === 'solved' && r.values.length).toBe(2);
  });
  test('Kathete länger als Hypotenuse', () => expect(solve(f('pythagoras'), 'b', { a: 5, c: 3 })).toMatchObject({ kind: 'where', text: 'Die Hypotenuse ist die längste Seite.' }));
  test('keine reelle Lösung', () => expect(solve(f('quadratic'), 'x', { a: 1, b: 0, c: 1 })).toMatchObject({ kind: 'none' }));
  test('doppelte Lösung nur einmal', () => expect(solve(f('quadratic'), 'x', { a: 1, b: -2, c: 1 })).toEqual({ kind: 'solved', values: [1] }));
  test('x² = 0', () => expect(solve(f('quadratic'), 'x', { a: 1, b: 0, c: 0 })).toEqual({ kind: 'solved', values: [0] }));
  test('unmögliches Ergebnis wird genannt', () => expect(solve(f('series'), 'R2', { R: 80, R1: 100 })).toEqual({ kind: 'outside', value: -20 }));
  test('Angabe außerhalb des Bereichs', () => expect(solve(f('circle'), 'A', { r: -2 })).toEqual({ kind: 'range', id: 'r' }));
  test('Totalreflexion', () => expect(solve(f('refraction'), 'beta', { n1: 1.5, n2: 1, alpha: deg(60) })).toMatchObject({ kind: 'none' }));
  test('jeder Wert passt', () => expect(solve(f('slope'), 'x2', { m: 0, x1: 1, y1: 2, y2: 2 })).toEqual({ kind: 'any' }));
  test('kein Wert passt', () => expect(solve(f('slope'), 'x2', { m: 0, x1: 1, y1: 2, y2: 3 })).toEqual({ kind: 'none' }));
  test('ganze Zahl verlangt', () => expect(solve(f('tip'), 'A', { R: 10, t: 0, n: 2.5 })).toEqual({ kind: 'range', id: 'n' }));
  test('Sparplan ohne Zinsen', () => expect(solve(f('savings'), 'p', { E: 12000, R: 100, n: 10 })).toMatchObject({ kind: 'where' }));
  test.each([0.001, 0.02, 0.4])('Zinssatz %s aus Kredit und Rate', (p) => {
    const loan = solve(f('loan'), 'R', { K: 250000, p, n: 30 });
    if (loan.kind !== 'solved') throw new Error(loan.kind);
    const r = solve(f('loan'), 'p', { K: 250000, R: loan.values[0]!, n: 30 });
    if (r.kind !== 'solved') throw new Error(r.kind);
    close(r.values[0]!, p, 7);
  });
});

describe('alles ausgefüllt', () => {
  const known = (id: string, texts: Record<string, string>) => check(f(id), Object.fromEntries(f(id).quantities.map((q) => [q.id, { text: texts[q.id]!, unit: q.unit, base: toBase(Number(texts[q.id]), q.unit) }])));
  test('passt genau', () => expect(known('pythagoras', { a: '3', b: '4', c: '5' })).toEqual({ kind: 'fits', exact: true }));
  test('passt gerundet', () => expect(known('circle', { A: '100', r: '5.64' })).toEqual({ kind: 'fits', exact: false }));
  test('passt nicht', () => {
    const r = known('circle', { A: '30', r: '3' });
    expect(r).toMatchObject({ kind: 'differs', id: 'A' });
    if (r.kind === 'differs') close(fromBase(r.value, 'cm2'), 28.2743338823);
  });
});

describe('Eingaben und Einheiten', () => {
  test.each([['3/4', 0.75], ['2,5', 2.5], ['.5', 0.5], ['1,5e-3', 0.0015], ['2*pi', 2 * Math.PI], ['2pi', 2 * Math.PI], ['2π', 2 * Math.PI], ['sqrt(2)', Math.SQRT2], ['√9', 3], ['2**3', 8], ['2^-1', 0.5], ['-3^2', -9], ['(1+2)*3', 9], ['10−4', 6], ['ln(e)', 1], ['log10(1000)', 3], ['sin(30)', 0.5], ['sqrt(sqrt(16))', 2], ['1 000', 1000], ['2(3+4)', 14], ['sqrt(2', Math.SQRT2]] as [string, number][])(
    '%s', (text, value) => { const r = readNumber(text, env, 'deg'); if (!r) throw new Error('nicht gelesen'); close(r.value, value, 12); });
  test.each(['', '3/', 'abc', '1,2,3', '3/0', '2)', 'sqrt(-1)', '2+*3'])('„%s“ ist keine Zahl', (text) => expect(readNumber(text, env, 'deg')).toBeNull());
  test('gespeicherte Werte', () => expect(readNumber('2A', { vars: { A: { t: 'num', v: '5' } }, ans: null }, 'rad')?.value).toBe(10));
  test.each<[number, string, number]>([[1, 'l', 0.001], [180, 'deg', Math.PI], [20, 'degC', 293.15], [32, 'degF', 273.15], [5, 'pct', 0.05], [6.5, 'l100', 6.5e-8], [20, 'kml', 5e-8], [36, 'kmh', 10], [6, 'months', 0.5], [1, 'MBs', 8e6]])(
    '%s %s', (v, u, base) => { close(toBase(v, u), base, 12); close(fromBase(base, u), v, 11); });
});

describe('Suche', () => {
  const ids = (q: string) => searchFormulas(q, EN).map((x) => x.id);
  test.each([['kreis', 'circle'], ['Pythagoras', 'pythagoras'], ['Zinseszins', 'compound'], ['compound interest', 'compound'], ['ohm', 'ohm'], ['Kugel', 'sphere'], ['pH', 'ph'], ['trinkgeld', 'tip'], ['Mwst', 'vat'], ['hypotenuse', 'pythagoras'], ['mitternachtsformel', 'quadratic']])('%s', (q, id) => expect(ids(q).slice(0, 3)).toContain(id));
  test('Dreisatz liest sich wie ein Satz: 5 → 12, 38 → ?', () => {
    expect(f('rule3').quantities.map((q) => q.name)).toEqual(['Neuer Wert', 'Menge', 'Wert dazu', 'Neue Menge']);
    expect(solve(f('rule3'), 'y2', { x1: 5, y1: 12, x2: 38 })).toEqual({ kind: 'solved', values: [expect.closeTo(91.2, 9)] });
  });
  test('Name geht vor Suchwort', () => expect(ids('quadratisch')[0]).toBe('quadratic'));
  test('leer zeigt alle', () => expect(ids('').length).toBe(FORMULAS.length));
  test('Unsinn findet nichts', () => expect(ids('qwxyz')).toEqual([]));
});
