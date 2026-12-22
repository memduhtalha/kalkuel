import { describe, expect, test } from 'vitest';
import { parseTable, readValue, sample, steps } from '../../src/core/values';

const value = (text: string) => { const r = readValue(text); return r.ok ? r.value : r.error.message; };
test.each<[string, number]>([
  ['5', 5], ['-2,5', -2.5], ['−2.5', -2.5], [',5', 0.5], ['5,', 5], ['1e-3', 0.001], ['1/2', 0.5], ['-1/3', -1 / 3], ['pi/6', Math.PI / 6], ['2pi', 2 * Math.PI], ['π', Math.PI],
  ['-π/2', -Math.PI / 2], ['2*3+1', 7], ['2**3', 8], ['2^10', 1024], ['2^-1', 0.5], ['10^(1+1)', 100], ['sqrt(2)', Math.SQRT2], ['√2', Math.SQRT2], ['√(9)/3', 1], ['sqrt(sqrt(16))', 2],
  ['e', Math.E], ['ln(e)', 1], ['log10(100)', 2], ['cos(0)', 1], ['3·2', 6], ['(1+2)/4', 0.75], ['2e3', 2000],
])('liest %s', (text, want) => expect(value(text)).toBeCloseTo(want, 14));
test.each(['abc', '1/0', '1,2,3', '2+', 'x', 'log(3)', 'i', ''])('lehnt %s ab', (text) => expect(value(text)).toBeTypeOf('string'));

describe('Schritte', () => {
  test('0,1er-Schritte ohne Rundungsfehler', () => {
    const { xs } = steps(-0.3, 0.7, 0.1);
    expect(xs).toEqual([-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
    expect(Object.is(xs[3], 0)).toBe(true);
  });
  test('Endwert ist dabei', () => expect(steps(0, 1, 1 / 3).xs).toEqual([0, 1 / 3, 2 / 3, 1]));
  test('Vielfache von π bleiben genau', () => expect(steps(0, Math.PI, Math.PI / 6).xs[3]).toBe(Math.PI / 2));
  test('Ende liegt zwischen zwei Schritten', () => expect(steps(0, 1, 0.4).xs).toEqual([0, 0.4, 0.8]));
  test('rückwärts, das Vorzeichen des Schritts ist egal', () => {
    expect(steps(2, 0, 1).xs).toEqual([2, 1, 0]);
    expect(steps(0, 2, -1).xs).toEqual([0, 1, 2]);
  });
  test('höchstens 1000 Zeilen', () => {
    const s = steps(0, 1e6, 0.5);
    expect(s.xs.length).toBe(1000);
    expect(s.total).toBe(2000001);
  });
  test('Start gleich Ende', () => expect(steps(3, 3, 1).xs).toEqual([3]));
  test('Schritt 0 geht nicht', () => expect(steps(0, 1, 0)).toEqual({ xs: [], total: 0 }));
  test('zu kleiner Schritt bleibt nicht hängen', () => expect(steps(1e20, 2e20, 1).xs.length).toBeLessThanOrEqual(1000));
});

describe('Einfügen aus Excel', () => {
  const rows = (text: string, sign: ',' | '.' = ',') => parseTable(text, sign).rows;
  test('Tab und Dezimalkomma', () => expect(rows('1,5\t2\r\n3\t4,25\r\n')).toEqual([['1.5', '2'], ['3', '4.25']]));
  test('eine Spalte', () => expect(rows('1\n2\n3')).toEqual([['1'], ['2'], ['3']]));
  test('Semikolon', () => expect(rows('1,5;2\n3;4')).toEqual([['1.5', '2'], ['3', '4']]));
  test('eine Zeile mit vielen Werten wird zur Spalte', () => {
    expect(rows('1;2;3;4')).toEqual([['1'], ['2'], ['3'], ['4']]);
    expect(rows('1 2 3 4')).toEqual([['1'], ['2'], ['3'], ['4']]);
    expect(rows('1,5, 2, 3')).toEqual([['1.5'], ['2'], ['3']]);
  });
  test('Tausenderpunkte und -kommas', () => {
    expect(rows('1.234,5\t1.234')).toEqual([['1234.5', '1234']]);
    expect(rows('1,234.5\n1,234', '.')).toEqual([['1234.5'], ['1234']]);
    expect(rows('1.234.567')).toEqual([['1234567']]);
    expect(rows('1\u00a0234,5\n2')).toEqual([['1234.5'], ['2']]);
  });
  test('englische Kommaliste', () => {
    expect(rows('1.5,2.5\n3,4', '.')).toEqual([['1.5', '2.5'], ['3', '4']]);
    expect(rows('1.5,2.5\n3.5,4.5')).toEqual([['1.5', '2.5'], ['3.5', '4.5']]);
  });
  test('Punkt als Dezimalzeichen auch auf Deutsch', () => expect(rows('1.5\n2.25')).toEqual([['1.5'], ['2.25']]));
  test('Kopfzeile und Text werden gezählt und übersprungen', () => {
    expect(parseTable('Größe\tGewicht\n180\t75\nfehlt\t3', ',')).toMatchObject({ rows: [['180', '75']], skipped: 2 });
  });
  test('Lücke in der zweiten Spalte bleibt eine Lücke', () => expect(rows('1\t\n2\t3')).toEqual([['1', ''], ['2', '3']]));
  test('Minuszeichen und Zehnerpotenz', () => expect(rows('−1,5\n2E-3')).toEqual([['-1.5'], ['2E-3']]));
  test('leer', () => expect(rows(' \n ')).toEqual([]));
});

test('Rundungsrauschen um 0 wird 0, echte kleine Werte bleiben', () => {
  expect(sample((x) => x * x - 2, Math.SQRT2)).toBe(0);
  expect(sample((x) => x - 0.1 - 0.2, 0.3)).toBe(0);
  expect(sample((x) => x * 1e-12, 3)).toBe(3 * 1e-12);
  expect(sample((x) => x, 1e-13)).toBe(1e-13);
  expect(sample((x) => 1 / x, 0)).toBeNaN();
  expect(Object.is(sample((x) => -x, 0), 0)).toBe(true);
});
test('Tausenderzeichen werden gemeldet', () => {
  expect(parseTable('1.234\n2.500', ',')).toMatchObject({ rows: [['1234'], ['2500']], thousands: '.' });
  expect(parseTable('0.123\n0.500', ',')).toMatchObject({ rows: [['0.123'], ['0.500']], thousands: null });
  expect(parseTable('1,5\n2', ',').thousands).toBeNull();
  // Hier ist die Bedeutung eindeutig, also keine Meldung.
  expect(parseTable('1.234,5\n1.234', ',').thousands).toBeNull();
  expect(parseTable('1.234.567', ',').thousands).toBeNull();
});
