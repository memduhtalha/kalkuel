import { afterEach, describe, expect, test } from 'vitest';
import type { Env } from '../../src/core/fast';
import { approxText, NORMAL, numberFormat } from '../../src/core/format';
import { convert, decimal, type Exact, GROUPS, groupOf, isShown, readValue, roundTo, searchUnits, unit, valueText } from '../../src/core/units';
import en from '../../src/i18n/en/units';

const env: Env = { vars: { A: { t: 'num', v: '5' } }, ans: { t: 'div', n: { t: 'num', v: '1' }, d: { t: 'num', v: '3' } } };
const read = (text: string): Exact => {
  const r = readValue(text, env, 'rad');
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const run = (text: string, from: string, to: string): string => {
  const r = convert(read(text), unit(from)!, unit(to)!);
  if (!r.ok) throw new Error(r.error);
  return roundTo(r.value, 25);
};
afterEach(() => { numberFormat.value = NORMAL; });

describe('Daten', () => {
  test('alle Gruppen sind da', () => expect(GROUPS.map((g) => g.id)).toEqual([
    'length', 'area', 'volume', 'mass', 'time', 'speed', 'temperature', 'pressure', 'energy', 'power', 'force', 'angle', 'data', 'consumption', 'frequency', 'charge',
  ]));
  test('Kennungen sind eindeutig, Zeichen je Gruppe auch', () => {
    const ids = GROUPS.flatMap((g) => g.units.map((u) => u.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of GROUPS) expect(new Set(g.units.map((u) => u.symbol)).size, g.id).toBe(g.units.length);
  });
  test('jede Gruppe hat eine gültige Vorauswahl', () => {
    for (const g of GROUPS) for (const id of g.start) expect(groupOf(id)?.id).toBe(g.id);
  });
  test('alles ist übersetzt', () => {
    const missing = GROUPS.flatMap((g) => [g.name, ...g.units.map((u) => u.name)]).filter((n) => !(en as Record<string, string>)[n]);
    expect(missing).toEqual([]);
  });
});

/** Unabhängige Werte: NIST Special Publication 811, Anhang B.9, auf sieben Ziffern gerundet. */
test.each<[string, string, string]>([
  ['yd', 'm', '9.144e-1'], ['mi', 'm', '1.609344e3'], ['mil', 'm', '2.54e-5'], ['ly', 'm', '9.46073e15'], ['pc', 'm', '3.085678e16'],
  ['ac', 'm2', '4.046856e3'], ['ft2', 'm2', '9.290304e-2'], ['in2', 'm2', '6.4516e-4'], ['yd2', 'm2', '8.361274e-1'], ['mi2', 'm2', '2.589988e6'],
  ['ft3', 'm3', '2.831685e-2'], ['in3', 'm3', '1.638706e-5'], ['yd3', 'm3', '7.645549e-1'], ['galUS', 'm3', '3.785412e-3'], ['galUK', 'm3', '4.54609e-3'],
  ['ptUS', 'm3', '4.731765e-4'], ['qtUS', 'm3', '9.463529e-4'], ['flozUS', 'm3', '2.957353e-5'], ['flozUK', 'm3', '2.841306e-5'], ['cup', 'm3', '2.365882e-4'],
  ['tbsp', 'm3', '1.478676e-5'], ['tsp', 'm3', '4.928922e-6'], ['bbl', 'm3', '1.589873e-1'],
  ['oz', 'kg', '2.834952e-2'], ['ozt', 'kg', '3.110348e-2'], ['lb', 'kg', '4.535924e-1'], ['tonUS', 'kg', '9.071847e2'], ['tonUK', 'kg', '1.016047e3'], ['gr', 'kg', '6.479891e-5'],
  ['kn', 'mps', '5.144444e-1'], ['mph', 'mps', '4.4704e-1'], ['fps', 'mps', '3.048e-1'],
  ['Torr', 'Pa', '1.333224e2'], ['mmHg', 'Pa', '1.333224e2'], ['inHg', 'Pa', '3.386389e3'], ['at', 'Pa', '9.80665e4'], ['psi', 'Pa', '6.894757e3'], ['atm', 'Pa', '1.01325e5'],
  ['kcal', 'J', '4.184e3'], ['kcalIT', 'J', '4.1868e3'], ['eV', 'J', '1.602177e-19'], ['ftlbf', 'J', '1.355818'], ['BTU', 'J', '1.055056e3'],
  ['hp', 'W', '7.456999e2'], ['PS', 'W', '7.354988e2'], ['kp', 'N', '9.80665'], ['lbf', 'N', '4.448222'], ['ozf', 'N', '2.780139e-1'], ['gon', 'rad', '1.570796e-2'],
])('1 %s in %s nach NIST SP 811', (from, to, value) => {
  const digits = value.replace(/e.*/, '').replace('.', '').length;
  const r = convert(read('1'), unit(from)!, unit(to)!);
  expect(r.ok && Number(roundTo(r.value, digits))).toBe(Number(value));
});

/** Von Hand oder mit Python fractions gerechnet; hier darf keine Stelle abweichen. */
test.each<[string, string, string, string]>([
  ['1', 'in', 'cm', '2.54'], ['3/4', 'in', 'mm', '19.05'], ['1', 'nmi', 'km', '1.852'], ['26.21875', 'mi', 'km', '42.194988'], ['1', 'm', 'ft', '3.280839895013123359580052'],
  ['1', 'ly', 'km', '9460730472580.8'], ['1', 'au', 'km', '149597870.7'],
  ['1', 'ha', 'm2', '10000'], ['1', 'l', 'cm3', '1000'], ['1', 'galUS', 'l', '3.785411784'], ['1', 'ptUK', 'ml', '568.26125'],
  ['100', 'kg', 'lb', '220.4622621848775807229738'], ['10', 'st', 'kg', '63.5029318'], ['1', 'wk', 'h', '168'], ['90', 'min', 'h', '1.5'], ['100', 'kmh', 'mps', '27.77777777777777777777778'], ['36', 'kmh', 'mps', '10'],
  ['20', 'degC', 'degF', '68'], ['-40', 'degF', 'degC', '-40'], ['0', 'K', 'degC', '-273.15'], ['0', 'K', 'degF', '-459.67'], ['100', 'degC', 'degR', '671.67'], ['0.1', 'degC', 'K', '273.25'],
  ['1', 'atm', 'bar', '1.01325'], ['760', 'Torr', 'atm', '1'], ['1', 'kWh', 'MJ', '3.6'], ['1', 'kcal', 'kJ', '4.184'], ['100', 'kW', 'PS', '135.962161730390432342679'],
  ['180', 'deg', 'gon', '200'], ['180', 'deg', 'rad', '3.141592653589793238462643'], ['1', 'rad', 'deg', '57.29577951308232087679815'], ['1', 'rev', 'rad', '6.283185307179586476925287'], ['1', 'deg', 'arcsec', '3600'],
  ['1', 'KB', 'B', '1000'], ['1', 'KiB', 'B', '1024'], ['1', 'TB', 'GiB', '931.3225746154785156250000'.replace(/0+$/, '')], ['1', 'GiB', 'MiB', '1024'], ['100', 'Mbit', 'MB', '12.5'], ['1', 'B', 'bit', '8'],
  ['5', 'l100', 'mpgUS', '47.04291666666666666666667'], ['47.0429166666666666666666667', 'mpgUS', 'l100', '5'], ['30', 'mpgUK', 'l100', '9.416031211060738619793738'], ['5', 'l100', 'kml', '20'],
  ['3000', 'rpm', 'Hz', '50'], ['1', 'Hz', 'radps', '6.283185307179586476925287'], ['1', 'Ah', 'C', '3600'], ['1', 'C', 'e', '6241509074460762607.776241'], ['2000', 'mAh', 'Ah', '2'],
])('%s %s = … %s', (value, from, to, result) => expect(run(value, from, to)).toBe(result));

test('hin und zurück ergibt genau den Ausgangswert, in jeder Gruppe', () => {
  for (const g of GROUPS) for (const a of g.units) for (const b of g.units) {
    const start = read('12345.678');
    const there = convert(start, a, b);
    if (!there.ok) throw new Error(`${a.id} → ${b.id}: ${there.error}`);
    const back = convert(there.value, b, a);
    expect(back.ok && back.value, `${a.id} → ${b.id}`).toEqual(start);
  }
});

describe('Unmögliches', () => {
  const error = (text: string, from: string, to: string) => {
    const r = convert(read(text), unit(from)!, unit(to)!);
    return r.ok ? null : r.error;
  };
  test('kälter als der absolute Nullpunkt', () => {
    expect(error('-273.15', 'degC', 'K')).toBeNull();
    expect(error('-273.1500001', 'degC', 'K')).toBe('cold');
    expect(error('-459.68', 'degF', 'degC')).toBe('cold');
    expect(error('-1', 'K', 'degC')).toBe('cold');
  });
  test('Verbrauch 0 oder kleiner', () => {
    expect(error('0', 'l100', 'mpgUS')).toBe('consumption');
    expect(error('0', 'mpgUS', 'mpgUK')).toBe('consumption');
    expect(error('-5', 'l100', 'l100')).toBe('consumption');
  });
});

describe('Wert lesen', () => {
  test.each<[string, string]>([
    ['3/4', '0.75'], ['1,5', '1.5'], ['1.5', '1.5'], ['1.5e3', '1500'], ['2E-3', '0.002'], ['10^12', '1e12'], ['2^-2', '0.25'], ['1 000 000', '1000000'],
    ['0.1+0.2', '0.3'], ['2*3', '6'], ['-7', '-7'], ['(1+2)/4', '0.75'], ['5,', '5'], ['5.', '5'], ['.5', '0.5'], ['A', '5'], ['50%', '0.5'], ['1/3*3', '1'],
    ['1,5·10^−3', '0.0015'], ['6.02214076e23', '6.02214076e23'],
  ])('%s', (text, value) => expect(roundTo(read(text), 25)).toBe(String(value).replace('e12', 'e12').replace(/^1e12$/, '1000000000000').replace('6.02214076e23', '602214076000000000000000')));
  test('was nicht genau geht, kommt aus der Näherung', () => expect(Number(roundTo(read('\\sqrt{2}'), 16))).toBeCloseTo(Math.SQRT2, 14));
  test.each<[string, string]>([['', 'empty'], ['  ', 'empty'], ['-', 'empty'], ['3/', 'empty'], ['3/0', 'zero'], ['1/(2-2)', 'zero'], ['9^99999', 'big'], ['1e99999', 'big'], ['x', 'none'], ['\\sqrt{-1}', 'none'], ['1.2.3', 'syntax'], ['abc)', 'syntax']])(
    '„%s“ ergibt %s', (text, error) => {
      const r = readValue(text, env, 'rad');
      expect(r.ok ? null : r.error).toBe(error);
    });
  test('ein Bruch als letztes Ergebnis bleibt genau', () => {
    const r = readValue('\\mathrm{Ans}', env, 'rad');
    expect(r.ok && valueText(r.value)).toBe('1/3');
    expect(valueText(read('0.25'))).toBe('0.25');
    expect(valueText(read('-2'))).toBe('-2');
    expect(valueText(read('10^30'))).toBe('1e30');
  });
});

describe('Ausgabe', () => {
  test('lange Zahlen werden für format.ts gekürzt, nicht gerundet', () => {
    expect(decimal(read('2/3'))).toBe('6.6666666666666666666e-1');
    expect(approxText([decimal(read('2/3')), '0'])).toBe('0,6666666667');
    expect(decimal(read('0'))).toBe('0');
  });
  test('roundTo schreibt mittlere Zahlen aus', () => {
    expect(roundTo(read('2/3'), 5)).toBe('0.66667');
    expect(roundTo(read('99999.96'), 6)).toBe('100000');
    expect(roundTo(read('1/3000000'), 3)).toBe('3.33e-7');
  });
  test('= nur, wenn die gezeigte Zahl genau stimmt', () => {
    const mi = convert(read('1'), unit('mi')!, unit('km')!);
    const ft = convert(read('1'), unit('m')!, unit('ft')!);
    const rad = convert(read('180'), unit('deg')!, unit('rad')!);
    if (!mi.ok || !ft.ok || !rad.ok) throw new Error();
    expect([mi, ft, rad].map((r) => isShown(r.value, approxText([decimal(r.value), '0'])))).toEqual([true, false, false]);
    numberFormat.value = { ...NORMAL, decimal: '.', mode: 'fix', digits: 2, group: true };
    expect(isShown(mi.value, approxText([decimal(mi.value), '0']))).toBe(false);
    expect(isShown(read('12345.5'), approxText([decimal(read('12345.5')), '0']))).toBe(true);
  });
});

describe('Suche', () => {
  const first = (q: string) => searchUnits(q, en)[0]?.id;
  test.each<[string, string]>([
    ['Meilen', 'mi'], ['miles', 'mi'], ['mph', 'mph'], ['Celsius', 'degC'], ['km/h', 'kmh'], ['KB', 'KB'], ['kib', 'KiB'], ['Zoll', 'in'], ['inch', 'in'], ['inches', 'in'], ['Fuß', 'ft'], ['fuss', 'ft'],
    ['feet', 'ft'], ['Pfund', 'lb'], ['pound', 'lb'], ['PS', 'PS'], ['psi', 'psi'], ['m²', 'm2'], ['m2', 'm2'], ['Quadratmeter', 'm2'], ['square metre', 'm2'], ['Fahrenheit', 'degF'], ['°C', 'degC'],
    ['Gallone', 'galUS'], ['mpg', 'mpgUS'], ['Umdrehungen', 'rev'], ['Seemeile', 'nmi'], ['nautical mile', 'nmi'], ['Kilowattstunde', 'kWh'], ['µm', 'um'], ['Lichtjahre', 'ly'], ['m', 'm'], ['Stunden', 'h'], ['Unzen', 'oz'],
    ['Knoten', 'kn'], ['liter', 'l'], ['Tonnen', 't'], ['kalorien', 'kcal'], ['grad', 'deg'],
  ])('%s', (q, id) => expect(first(q)).toBe(id));
  test('Gruppennamen finden alle Einheiten der Gruppe', () => expect(searchUnits('Druck', en).map((u) => groupOf(u.id)!.id)).toContain('pressure'));
  test('Bit und Byte werden am Zeichen unterschieden', () => { expect(first('Mb')).toBe('Mbit'); expect(first('MB')).toBe('MB'); expect(first('Mbit')).toBe('Mbit'); });
  test('nichts gefunden', () => { expect(searchUnits('qwertz', en)).toEqual([]); expect(searchUnits(' ', en)).toEqual([]); });
  test('die offene Gruppe kommt bei gleichem Treffer zuerst', () => expect(searchUnits('kilo', en, 'mass')[0]?.id).toBe('kg'));
});
