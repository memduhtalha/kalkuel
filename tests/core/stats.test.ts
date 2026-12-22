import { describe, expect, test } from 'vitest';
import { evalFast } from '../../src/core/fast';
import { parse } from '../../src/core/parse';
import { equation, fit, histogram, type Model, summary } from '../../src/core/stats';

// Referenzwerte: Python mit exakten Brüchen (fractions), statistics und SciPy.
describe('Kennzahlen', () => {
  test('Schulbeispiel', () => {
    const s = summary([2, 4, 4, 4, 5, 5, 7, 9])!;
    expect(s).toMatchObject({ n: 8, sum: 40, mean: 5, median: 4.5, modes: [4], min: 2, max: 9, range: 7, varP: 4, sdP: 2, q1: 4, q3: 6 });
    expect(s.varS).toBeCloseTo(4.571428571428571, 13);
    expect(s.sdS).toBeCloseTo(2.138089935299395, 13);
  });
  test('große Werte mit kleiner Streuung', () => {
    const s = summary([1e9 + 4, 1e9 + 7, 1e9 + 13, 1e9 + 16])!;
    expect(s.varS).toBe(30);
    expect(s.varP).toBe(22.5);
  });
  test('Summe ohne Auslöschung', () => expect(summary([1e16, 1, 1, -1e16])!.sum).toBe(2));
  test('gleiche Werte haben genau die Streuung 0', () => expect(summary([0.1, 0.1, 0.1])).toMatchObject({ mean: 0.1, varS: 0, sdP: 0 }));
  test('Quartile nach beiden Methoden', () => {
    const xs = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5];
    expect(summary(xs)).toMatchObject({ q1: 2, median: 4, q3: 5, modes: [5] });
    expect(summary(xs, undefined, 'excel')).toMatchObject({ q1: 2.5, median: 4, q3: 5 });
    expect(summary([1.5, 2.5, 2.5, 2.75, 3.25, 4.75, 8], undefined, 'excel')).toMatchObject({ q1: 2.5, median: 2.75, q3: 4 });
  });
  test('ein einzelner Wert', () => {
    const s = summary([7])!;
    expect(s).toMatchObject({ n: 1, mean: 7, median: 7, q1: 7, q3: 7, varP: 0, modes: [] });
    expect(s.varS).toBeNaN();
    expect(s.sdS).toBeNaN();
  });
  test('Modus: keiner, wenn alles gleich oft vorkommt', () => {
    expect(summary([1, 2, 3])!.modes).toEqual([]);
    expect(summary([1, 1, 2, 2])!.modes).toEqual([]);
    expect(summary([1, 1, 2, 2, 3])!.modes).toEqual([1, 2]);
    expect(summary([4, 4])!.modes).toEqual([4]);
  });
  test('Häufigkeiten wirken wie wiederholte Werte', () => {
    const xs = [5, 2, 8, 3.5];
    const counts = [3, 1, 0, 4];
    const flat = xs.flatMap((x, i) => Array<number>(counts[i]!).fill(x));
    for (const method of ['halves', 'excel'] as const) {
      const a = summary(xs, counts, method)!;
      const b = summary(flat, undefined, method)!;
      expect(a).toMatchObject({ n: 8, min: 2, max: 5, median: b.median, q1: b.q1, q3: b.q3, modes: [3.5] });
      expect(a.mean).toBeCloseTo(b.mean, 14);
      expect(a.varS).toBeCloseTo(b.varS, 14);
    }
  });
  test('riesige Häufigkeiten ohne Ausrollen', () => expect(summary([0, 1], [1e9, 1e9])).toMatchObject({ n: 2e9, mean: 0.5, median: 0.5, varP: 0.25 }));
  test('nichts', () => { expect(summary([])).toBeNull(); expect(summary([3], [0])).toBeNull(); });
});

describe('Histogramm', () => {
  test('jeder Wert liegt in genau einer Klasse', () => {
    const xs = [2, 4, 4, 4, 5, 5, 7, 9];
    const h = histogram(xs);
    expect(h.counts.reduce((a, b) => a + b)).toBe(8);
    expect(h.from).toBeLessThanOrEqual(2);
    expect(h.from + h.step * h.counts.length).toBeGreaterThanOrEqual(9);
  });
  test('Klassengrenzen ohne Rundungsfehler', () => expect(histogram([0.1, 0.2, 0.3, 0.3, 0.4, 0.5, 0.6, 0.7]).counts.reduce((a, b) => a + b)).toBe(8));
  test('ein einziger Wert', () => expect(histogram([3, 3]).counts.reduce((a, b) => a + b)).toBe(2));
  test('ein Ausreißer sprengt die Zahl der Klassen nicht', () => expect(histogram([...Array(500).keys(), 1e12]).counts.length).toBeLessThan(40));
});

const X = [1, 2, 3, 4, 5, 6];
const Y = [2.2, 4.1, 8.3, 15.8, 33, 63];
const good = (m: Model, xs = X, ys = Y, counts?: number[]) => {
  const f = fit(m, xs, ys, counts);
  if (!f.ok) throw new Error(f.why);
  return f;
};
describe('Regression', () => {
  test.each<[Model, number[], number]>([
    ['lin', [11.377142857142859, -18.75333333333334], 0.9100086469169988 ** 2],
    ['quad', [3.4375, -12.685357142857143, 13.33], 0.9893913679124243],
    ['exp', [1.0889221759224952, 0.6763915148181524], 0.999796371897795 ** 2],
    ['pow', [1.5414674692182528, 1.841994247900355], 0.9643786596573211 ** 2],
    ['log', [-9.526498840902644, 27.8996784178628], 0.7904190912300113 ** 2],
  ])('%s', (m, params, r2) => {
    const f = good(m);
    f.params.forEach((p, i) => expect(p / params[i]!).toBeCloseTo(1, 10));
    expect(f.r2).toBeCloseTo(r2, 12);
  });
  test('r hat das Vorzeichen der Steigung', () => {
    expect(good('lin').r).toBeCloseTo(0.9100086469169988, 12);
    expect(good('lin', X, Y.map((y) => -y)).r).toBeCloseTo(-0.9100086469169988, 12);
    expect(good('quad').r).toBeNull();
  });
  test('Jahreszahlen bringen die quadratische Anpassung nicht durcheinander', () => {
    const f = good('quad', [2015, 2016, 2018, 2020, 2023], [3, 5, 4, 8, 13]);
    [0.13599517074853398, -547.960072438772, 551972.1195239738].forEach((p, i) => expect(f.params[i]! / p).toBeCloseTo(1, 9));
    expect(f.at(2020)).toBeCloseTo(7.467919972404277, 12);
  });
  test('Häufigkeiten', () => {
    const f = good('lin', X, Y, [2, 1, 3, 1, 1, 4]);
    expect(f.params[0]).toBeCloseTo(13.1136, 10);
    expect(f.params[1]).toBeCloseTo(-22.4188, 10);
    expect(f.r).toBeCloseTo(0.9381997351176311, 12);
  });
  test('perfekte Gerade', () => expect(good('lin', [0, 1, 2], [1, 3, 5])).toMatchObject({ params: [2, 1], r: 1, r2: 1 }));
  test('waagerechte Gerade hat kein r', () => {
    const f = good('lin', [0, 1, 2], [4, 4, 4]);
    expect(f.params).toEqual([0, 4]);
    expect(f.r2).toBeNaN();
  });
  test('Unmögliches wird begründet', () => {
    const why = (m: Model, xs: number[], ys: number[]) => { const f = fit(m, xs, ys); return f.ok ? null : f.why; };
    expect(why('lin', [1], [2])).toBe('few');
    expect(why('lin', [], [])).toBe('few');
    expect(why('quad', [1, 2], [2, 3])).toBe('few');
    expect(why('lin', [3, 3, 3], [1, 2, 3])).toBe('sameX');
    expect(why('quad', [3, 3, 4, 4], [1, 2, 3, 4])).toBe('sameX');
    expect(why('exp', [1, 2, 3], [1, 0, 3])).toBe('yPositive');
    expect(why('pow', [1, 2, 3], [1, -1, 3])).toBe('yPositive');
    expect(why('pow', [0, 2, 3], [1, 1, 3])).toBe('xPositive');
    expect(why('log', [-1, 2, 3], [1, 1, 3])).toBe('xPositive');
  });
  test('Exponentiell mit Jahreszahlen: der Faktor passt in keine Zahl mehr', () => expect(fit('exp', X.map((x) => x + 2020), Y)).toEqual({ ok: false, why: 'range' }));
  test('kein Rundungsrest in der Gleichung', () => {
    expect(equation('lin', good('lin', [1, 2, 3], [0.1, 0.2, 0.3]).params)).toBe('0{,}1x');
    expect(equation('quad', good('quad', [1, 2, 3, 4], [1, 4, 9, 16]).params)).toBe('x^2');
    expect(equation('quad', good('quad', [1, 2, 3, 4], [3, 5, 7, 9]).params)).toBe('2x+1');
    expect(equation('lin', good('lin', [0, 1], [2, -1]).params)).toBe('-3x+2');
  });
  test('gerundete Gleichung', () => expect(equation('lin', [11.377142857, -18.75333], 4)).toBe('11{,}38x-18{,}75'));
  test.each<Model>(['lin', 'quad', 'exp', 'pow', 'log'])('%s: der Graph liest die Gleichung genau so', (m) => {
    for (const [xs, ys] of [[X, Y], [X, [63, 33, 15.8, 8.3, 4.1, 2.2]], [X, Y.map((y) => y * 1e-7)], [X.map((x) => x + 2000), Y.map((y) => y * 1e12)]] as const) {
      const f = fit(m, xs, ys);
      if (!f.ok) { expect(f.why).toBe('range'); continue; }
      const e = parse(equation(m, f.params));
      if (!e.ok) throw new Error(`${equation(m, f.params)}: ${e.error.message}`);
      const span = Math.max(...ys) - Math.min(...ys);
      for (const x of xs) expect(Math.abs(evalFast(e.value, { vars: {}, ans: null }, 'rad', { x }) - f.at(x)) / span).toBeLessThan(1e-3);
    }
  });
});
