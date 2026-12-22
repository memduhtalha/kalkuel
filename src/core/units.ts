import type { Expr } from './ast';
import { type Angle, type Env, evalFast } from './fast';
import { parse } from './parse';

/** Gekürzter Bruch, der Nenner ist immer positiv. */
export interface Ratio { n: bigint; d: bigint }
/** Genauer Wert r · π^pi. Nur Winkel, Kreisfrequenz und Parsec brauchen π. */
export interface Exact { r: Ratio; pi: number }
export interface Unit {
  id: string;
  symbol: string;
  name: string;
  /** Faktor zur Grundeinheit der Gruppe nach Definition, als Produkt und Quotient von Dezimalzahlen. */
  factor: string;
  /** Weitere Suchwörter, mit Komma getrennt. */
  words: string;
  /** Verschiebung des Nullpunkts vor dem Malnehmen (Temperatur). */
  offset?: string;
  /** Umgekehrt proportional: Grundeinheit = factor / Wert (Meilen je Gallone). */
  inverse?: true;
}
export interface Group { id: string; name: string; start: [from: string, to: string]; units: Unit[] }

type Row = [id: string, symbol: string, name: string, factor: string, words?: string, extra?: Pick<Unit, 'offset' | 'inverse'>];
const group = (id: string, name: string, start: Group['start'], rows: Row[]): Group => ({
  id, name, start, units: rows.map(([uid, symbol, label, factor, words = '', extra]) => ({ id: uid, symbol, name: label, factor, words, ...extra })),
});

const LB = '0.45359237';
const G = '9.80665';
const GAL_US = '3.785411784';
const GAL_UK = '4.54609';

export const GROUPS: Group[] = [
  group('length', 'Länge', ['mi', 'km'], [
    ['km', 'km', 'Kilometer', '1000', 'kilometre'], ['m', 'm', 'Meter', '1', 'metre'], ['dm', 'dm', 'Dezimeter', '0.1', 'decimetre'], ['cm', 'cm', 'Zentimeter', '0.01', 'centimetre'],
    ['mm', 'mm', 'Millimeter', '0.001', 'millimetre'], ['um', 'µm', 'Mikrometer', '0.000001', 'micrometre, micron, Mikron'], ['nm', 'nm', 'Nanometer', '0.000000001', 'nanometre'],
    ['in', 'in', 'Zoll', '0.0254', 'Inch, "'], ['ft', 'ft', 'Fuß', '0.3048', 'Foot, feet'], ['yd', 'yd', 'Yard', '0.9144'], ['mi', 'mi', 'Meile', '1609.344', 'englische Meile, Landmeile'],
    ['nmi', 'sm', 'Seemeile', '1852', 'nmi, NM, nautische Meile'], ['mil', 'mil', 'Tausendstel Zoll', '0.0000254', 'thou, mil'],
    ['au', 'AE', 'Astronomische Einheit', '149597870700', 'au, AU'], ['ly', 'ly', 'Lichtjahr', '299792458*31557600', 'Lj, light year'], ['pc', 'pc', 'Parsec', '149597870700*648000/pi'],
  ]),
  group('area', 'Fläche', ['ha', 'm2'], [
    ['km2', 'km²', 'Quadratkilometer', '1000000', 'square kilometre'], ['ha', 'ha', 'Hektar', '10000'], ['are', 'a', 'Ar', '100', 'are'], ['m2', 'm²', 'Quadratmeter', '1', 'square metre, qm'],
    ['dm2', 'dm²', 'Quadratdezimeter', '0.01', 'square decimetre'], ['cm2', 'cm²', 'Quadratzentimeter', '0.0001', 'square centimetre, qcm'], ['mm2', 'mm²', 'Quadratmillimeter', '0.000001', 'square millimetre'],
    ['in2', 'in²', 'Quadratzoll', '0.0254*0.0254', 'sq in, square inches'], ['ft2', 'ft²', 'Quadratfuß', '0.3048*0.3048', 'sq ft, square feet'], ['yd2', 'yd²', 'Quadratyard', '0.9144*0.9144', 'sq yd'],
    ['ac', 'ac', 'Acre', '4046.8564224', 'Morgen'], ['mi2', 'mi²', 'Quadratmeile', '1609.344*1609.344', 'sq mi'],
  ]),
  group('volume', 'Volumen', ['l', 'galUS'], [
    ['m3', 'm³', 'Kubikmeter', '1000', 'cubic metre, cbm'], ['hl', 'hl', 'Hektoliter', '100', 'hectolitre'], ['l', 'l', 'Liter', '1', 'litre, L, dm³, Kubikdezimeter, cubic decimetre'], ['dl', 'dl', 'Deziliter', '0.1', 'decilitre'],
    ['cl', 'cl', 'Zentiliter', '0.01', 'centilitre'], ['ml', 'ml', 'Milliliter', '0.001', 'millilitre'], ['cm3', 'cm³', 'Kubikzentimeter', '0.001', 'cubic centimetre, ccm, cc'], ['mm3', 'mm³', 'Kubikmillimeter', '0.000001', 'cubic millimetre'],
    ['in3', 'in³', 'Kubikzoll', '0.254*0.254*0.254', 'cu in, cubic inches'], ['ft3', 'ft³', 'Kubikfuß', '3.048*3.048*3.048', 'cu ft, cubic feet'], ['yd3', 'yd³', 'Kubikyard', '9.144*9.144*9.144', 'cu yd'],
    ['galUS', 'gal (US)', 'US-Gallone', GAL_US, 'gal, Gallone, gallon'], ['qtUS', 'qt (US)', 'US-Quart', `${GAL_US}/4`, 'qt, Quart'], ['ptUS', 'pt (US)', 'US-Pint', `${GAL_US}/8`, 'pt, Pint'], ['cup', 'cup', 'US-Tasse', `${GAL_US}/16`, 'Tasse, Cup'],
    ['flozUS', 'fl oz (US)', 'US-Flüssigunze', `${GAL_US}/128`, 'fl oz, Flüssigunze, fluid ounce'], ['tbsp', 'tbsp', 'US-Esslöffel', `${GAL_US}/256`, 'Esslöffel, EL, tablespoon'], ['tsp', 'tsp', 'US-Teelöffel', `${GAL_US}/768`, 'Teelöffel, TL, teaspoon'],
    ['galUK', 'gal (UK)', 'Britische Gallone', GAL_UK, 'gal, imperial gallon'], ['ptUK', 'pt (UK)', 'Britisches Pint', `${GAL_UK}/8`, 'pt, imperial pint'], ['flozUK', 'fl oz (UK)', 'Britische Flüssigunze', `${GAL_UK}/160`, 'fl oz, imperial fluid ounce'],
    ['bbl', 'bbl', 'Ölfass (Barrel)', `${GAL_US}*42`, 'Barrel, Fass, Erdöl'],
  ]),
  group('mass', 'Masse', ['kg', 'lb'], [
    ['t', 't', 'Tonne', '1000', 'metric ton, Gewicht, weight'], ['dt', 'dt', 'Dezitonne', '100', 'Doppelzentner'], ['kg', 'kg', 'Kilogramm', '1', 'Kilo, Gewicht, weight'], ['g', 'g', 'Gramm', '0.001', 'gramme'], ['mg', 'mg', 'Milligramm', '0.000001'], ['ug', 'µg', 'Mikrogramm', '0.000000001', 'mcg'],
    ['ct', 'ct', 'Karat (metrisch)', '0.0002', 'Karat, carat'], ['oz', 'oz', 'Unze', `${LB}/16`, 'avoirdupois'], ['lb', 'lb', 'Pfund', LB, 'lbs, englisches Pfund'], ['st', 'st', 'Stone', `${LB}*14`],
    ['tonUS', 'ton (US)', 'US-Tonne (short ton)', `${LB}*2000`, 'ton, short ton, amerikanische Tonne'], ['tonUK', 'ton (UK)', 'Britische Tonne (long ton)', `${LB}*2240`, 'ton, long ton'],
    ['ozt', 'oz t', 'Feinunze', '0.0311034768', 'Gold, Silber, gold, silver'], ['gr', 'gr', 'Grain', '0.00006479891'], ['pfd', 'Pfd.', 'Metrisches Pfund', '0.5', '500 g'], ['ztr', 'Ztr.', 'Zentner', '50', '50 kg'],
  ]),
  group('time', 'Zeit', ['h', 'min'], [
    ['yr', 'a', 'Jahr (365¼ Tage)', '31557600', 'Jahr, Jahre, year, julianisches Jahr'], ['wk', 'Wo.', 'Woche', '604800'], ['d', 'd', 'Tag', '86400'], ['h', 'h', 'Stunde', '3600', 'Std'], ['min', 'min', 'Minute', '60'], ['s', 's', 'Sekunde', '1', 'sec'],
    ['ms', 'ms', 'Millisekunde', '0.001'], ['us', 'µs', 'Mikrosekunde', '0.000001'], ['ns', 'ns', 'Nanosekunde', '0.000000001'],
  ]),
  group('speed', 'Geschwindigkeit', ['kmh', 'mph'], [
    ['kmh', 'km/h', 'Kilometer pro Stunde', '1/3.6', 'kmh, km h, kph, Stundenkilometer, kilometre per hour'], ['mps', 'm/s', 'Meter pro Sekunde', '1', 'metre per second'], ['kmps', 'km/s', 'Kilometer pro Sekunde', '1000', 'kilometre per second'],
    ['mph', 'mph', 'Meilen pro Stunde', '0.44704', 'mi/h'], ['fps', 'ft/s', 'Fuß pro Sekunde', '0.3048', 'fps, foot per second'], ['kn', 'kn', 'Knoten', '1852/3600', 'kt, kts'], ['c', 'c', 'Lichtgeschwindigkeit', '299792458'],
  ]),
  group('temperature', 'Temperatur', ['degC', 'degF'], [
    ['degC', '°C', 'Grad Celsius', '1', 'Celsius', { offset: '273.15' }], ['degF', '°F', 'Grad Fahrenheit', '5/9', 'Fahrenheit', { offset: '459.67' }], ['K', 'K', 'Kelvin', '1'], ['degR', '°R', 'Grad Rankine', '5/9', 'Rankine'],
  ]),
  group('pressure', 'Druck', ['bar', 'psi'], [
    ['Pa', 'Pa', 'Pascal', '1', 'N/m²'], ['hPa', 'hPa', 'Hektopascal', '100'], ['kPa', 'kPa', 'Kilopascal', '1000'], ['MPa', 'MPa', 'Megapascal', '1000000', 'N/mm²'], ['bar', 'bar', 'Bar', '100000'], ['mbar', 'mbar', 'Millibar', '100'],
    ['atm', 'atm', 'Atmosphäre', '101325', 'Normatmosphäre, physikalische Atmosphäre'], ['at', 'at', 'Technische Atmosphäre', `${G}*10000`, 'kp/cm²'], ['Torr', 'Torr', 'Torr', '101325/760'],
    ['mmHg', 'mmHg', 'Millimeter Quecksilber', `13.5951*${G}`, 'millimetre of mercury, Quecksilbersäule, Blutdruck, blood pressure'], ['inHg', 'inHg', 'Zoll Quecksilber', `13.5951*${G}*25.4`, 'inches of mercury'],
    ['psi', 'psi', 'Pfund pro Quadratzoll', `${LB}*${G}/0.0254/0.0254`, 'lbf/in², Reifendruck, tyre pressure, tire pressure'],
  ]),
  group('energy', 'Energie', ['kcal', 'kJ'], [
    ['J', 'J', 'Joule', '1', 'Nm, Ws, Arbeit, work'], ['kJ', 'kJ', 'Kilojoule', '1000'], ['MJ', 'MJ', 'Megajoule', '1000000'], ['GJ', 'GJ', 'Gigajoule', '1000000000'], ['Wh', 'Wh', 'Wattstunde', '3600'], ['kWh', 'kWh', 'Kilowattstunde', '3600000', 'Strom, electricity'], ['MWh', 'MWh', 'Megawattstunde', '3600000000'],
    ['kcal', 'kcal', 'Kilokalorie', '4184', 'Kalorie, calorie, Cal, food'], ['cal', 'cal', 'Grammkalorie', '4.184', 'small calorie'], ['kcalIT', 'kcal (IT)', 'Kilokalorie (Dampftafel)', '4186.8', 'internationale Kalorie'],
    ['eV', 'eV', 'Elektronenvolt', '0.0000000000000000001602176634', 'electron volt'], ['BTU', 'BTU', 'Britische Wärmeeinheit', '1055.05585262', 'British thermal unit'], ['ftlbf', 'ft·lbf', 'Foot-pound', `0.3048*${LB}*${G}`, 'ft lb, foot pound'], ['erg', 'erg', 'Erg', '0.0000001'],
  ]),
  group('power', 'Leistung', ['kW', 'PS'], [
    ['mW', 'mW', 'Milliwatt', '0.001'], ['W', 'W', 'Watt', '1', 'J/s'], ['kW', 'kW', 'Kilowatt', '1000'], ['MW', 'MW', 'Megawatt', '1000000'], ['GW', 'GW', 'Gigawatt', '1000000000'],
    ['PS', 'PS', 'Pferdestärke', `75*${G}`, 'metrisches PS, hp metric'], ['hp', 'hp', 'Horsepower', `550*0.3048*${LB}*${G}`, 'bhp, britische Pferdestärke, mechanical horsepower'],
    ['BTUh', 'BTU/h', 'BTU pro Stunde', '1055.05585262/3600', 'British thermal unit per hour, Klimaanlage'], ['kcalh', 'kcal/h', 'Kilokalorie pro Stunde', '4184/3600'],
  ]),
  group('force', 'Kraft', ['N', 'lbf'], [
    ['mN', 'mN', 'Millinewton', '0.001'], ['N', 'N', 'Newton', '1'], ['kN', 'kN', 'Kilonewton', '1000'], ['MN', 'MN', 'Meganewton', '1000000'], ['kp', 'kp', 'Kilopond', G, 'kgf, Kilogramm-Kraft, kilogram-force'], ['dyn', 'dyn', 'Dyn', '0.00001'],
    ['lbf', 'lbf', 'Pound-force', `${LB}*${G}`, 'Pfund-Kraft, pound force'], ['ozf', 'ozf', 'Ounce-force', `${LB}*${G}/16`, 'Unzen-Kraft, ounce force'],
  ]),
  // Grundeinheit ist die volle Umdrehung, damit Grad, Gon und Bogensekunden ohne π auskommen.
  group('angle', 'Winkel', ['deg', 'rad'], [
    ['deg', '°', 'Winkelgrad', '1/360', 'Grad, Altgrad, deg, degrees'], ['rad', 'rad', 'Radiant', '1/2/pi', 'Bogenmaß'], ['mrad', 'mrad', 'Milliradiant', '1/2000/pi'], ['gon', 'gon', 'Gon', '1/400', 'Neugrad, gradians'],
    ['arcmin', '′', 'Bogenminute', '1/21600', 'minute of arc, Winkelminute'], ['arcsec', '″', 'Bogensekunde', '1/1296000', 'second of arc, Winkelsekunde'], ['rev', 'U', 'Umdrehung', '1', 'Vollwinkel, turn, full circle'], ['mil6400', 'mil', 'Artilleristischer Strich', '1/6400', 'Strich, angular mil'],
  ]),
  group('data', 'Datenmenge', ['GB', 'GiB'], [
    ['bit', 'bit', 'Bit', '1'], ['kbit', 'kbit', 'Kilobit (1000 bit)', '1000', 'Kilobit, Kb, kb'], ['Mbit', 'Mbit', 'Megabit (1000² bit)', '1000000', 'Megabit, Mb'], ['Gbit', 'Gbit', 'Gigabit (1000³ bit)', '1000000000', 'Gigabit, Gb'],
    ['B', 'B', 'Byte', '8', 'Oktett, octet'], ['KB', 'kB', 'Kilobyte (1000 B)', '8000', 'KB, Kilobyte'], ['MB', 'MB', 'Megabyte (1000² B)', '8000000', 'Megabyte'], ['GB', 'GB', 'Gigabyte (1000³ B)', '8000000000', 'Gigabyte'], ['TB', 'TB', 'Terabyte (1000⁴ B)', '8000000000000', 'Terabyte'], ['PB', 'PB', 'Petabyte (1000⁵ B)', '8000000000000000', 'Petabyte'],
    ['KiB', 'KiB', 'Kibibyte (1024 B)', '8*1024', 'Kibibyte'], ['MiB', 'MiB', 'Mebibyte (1024² B)', '8*1048576', 'Mebibyte'], ['GiB', 'GiB', 'Gibibyte (1024³ B)', '8*1073741824', 'Gibibyte'], ['TiB', 'TiB', 'Tebibyte (1024⁴ B)', '8*1099511627776', 'Tebibyte'], ['PiB', 'PiB', 'Pebibyte (1024⁵ B)', '8*1125899906842624', 'Pebibyte'],
  ]),
  group('consumption', 'Verbrauch', ['l100', 'mpgUS'], [
    ['l100', 'l/100 km', 'Liter auf 100 Kilometer', '1', 'l/100km, Spritverbrauch, Kraftstoff, litres per 100 kilometres, fuel'], ['kml', 'km/l', 'Kilometer pro Liter', '100', 'kilometre per litre', { inverse: true }],
    ['mpgUS', 'mpg (US)', 'Meilen pro US-Gallone', `100*${GAL_US}/1.609344`, 'mpg, miles per gallon', { inverse: true }], ['mpgUK', 'mpg (UK)', 'Meilen pro britische Gallone', `100*${GAL_UK}/1.609344`, 'mpg, miles per imperial gallon', { inverse: true }],
  ]),
  group('frequency', 'Frequenz', ['rpm', 'Hz'], [
    ['mHz', 'mHz', 'Millihertz', '0.001'], ['Hz', 'Hz', 'Hertz', '1', '1/s'], ['kHz', 'kHz', 'Kilohertz', '1000'], ['MHz', 'MHz', 'Megahertz', '1000000'], ['GHz', 'GHz', 'Gigahertz', '1000000000'], ['THz', 'THz', 'Terahertz', '1000000000000'],
    ['rpm', '1/min', 'Umdrehungen pro Minute', '1/60', 'rpm, U/min, Drehzahl, bpm'], ['radps', 'rad/s', 'Kreisfrequenz', '1/2/pi', 'Radiant pro Sekunde, radian per second, Winkelgeschwindigkeit, angular velocity'],
  ]),
  group('charge', 'Ladung', ['mAh', 'C'], [
    ['C', 'C', 'Coulomb', '1', 'As, Amperesekunde, ampere second, elektrische Ladung, electric charge'], ['mC', 'mC', 'Millicoulomb', '0.001'], ['uC', 'µC', 'Mikrocoulomb', '0.000001'], ['nC', 'nC', 'Nanocoulomb', '0.000000001'], ['pC', 'pC', 'Pikocoulomb', '0.000000000001'],
    ['Ah', 'Ah', 'Amperestunde', '3600', 'Akku, battery'], ['mAh', 'mAh', 'Milliamperestunde', '3.6', 'Akku, battery'], ['e', 'e', 'Elementarladung', '0.0000000000000000001602176634'],
  ]),
];

/** Größen, die nur beim Rechnen mit Einheiten vorkommen. */
export const MORE_GROUPS: Group[] = [
  group('current', 'Stromstärke', ['A', 'mA'], [['A', 'A', 'Ampere', '1'], ['mA', 'mA', 'Milliampere', '0.001'], ['uA', 'µA', 'Mikroampere', '0.000001'], ['kA', 'kA', 'Kiloampere', '1000']]),
  group('voltage', 'Spannung', ['V', 'mV'], [['V', 'V', 'Volt', '1'], ['mV', 'mV', 'Millivolt', '0.001'], ['uV', 'µV', 'Mikrovolt', '0.000001'], ['kV', 'kV', 'Kilovolt', '1000']]),
  group('resistance', 'Widerstand', ['ohm', 'kohm'], [['ohm', 'Ω', 'Ohm', '1'], ['mohm', 'mΩ', 'Milliohm', '0.001'], ['kohm', 'kΩ', 'Kiloohm', '1000'], ['Mohm', 'MΩ', 'Megaohm', '1000000']]),
  group('capacitance', 'Kapazität', ['uF', 'nF'], [['F', 'F', 'Farad', '1'], ['mF', 'mF', 'Millifarad', '0.001'], ['uF', 'µF', 'Mikrofarad', '0.000001'], ['nF', 'nF', 'Nanofarad', '0.000000001'], ['pF', 'pF', 'Pikofarad', '0.000000000001']]),
  group('inductance', 'Induktivität', ['H', 'mH'], [['H', 'H', 'Henry', '1'], ['mH', 'mH', 'Millihenry', '0.001'], ['uH', 'µH', 'Mikrohenry', '0.000001']]),
  group('flux', 'Magnetische Flussdichte', ['T', 'mT'], [['T', 'T', 'Tesla', '1'], ['mT', 'mT', 'Millitesla', '0.001'], ['uT', 'µT', 'Mikrotesla', '0.000001']]),
  group('amount', 'Stoffmenge', ['mol', 'mmol'], [['mol', 'mol', 'Mol', '1'], ['mmol', 'mmol', 'Millimol', '0.001'], ['umol', 'µmol', 'Mikromol', '0.000001'], ['kmol', 'kmol', 'Kilomol', '1000']]),
];

const UNITS = new Map(GROUPS.flatMap((g) => g.units.map((u) => [u.id, { unit: u, group: g }] as const)));
export const unit = (id: string): Unit | undefined => UNITS.get(id)?.unit;
export const groupOf = (id: string): Group | undefined => UNITS.get(id)?.group;

/* Rechnen mit Brüchen */

const abs = (v: bigint) => (v < 0n ? -v : v);
function ratio(n: bigint, d: bigint): Ratio {
  let [a, b] = [abs(n), abs(d)];
  while (b) [a, b] = [b, a % b];
  const s = d < 0n ? -a : a;
  return s ? { n: n / s, d: d / s } : { n: 0n, d: 1n };
}
const add = (a: Ratio, b: Ratio) => ratio(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: Ratio, b: Ratio) => ratio(a.n * b.n, a.d * b.d);
const div = (a: Ratio, b: Ratio) => ratio(a.n * b.d, a.d * b.n);

/** Genauer Bruch zu einer Dezimalzahl wie "0.0254" oder "1.5e-7". */
function fromDecimal(text: string): Ratio {
  const [, sign, whole, rest = '', e = '0'] = /^(-?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(text)!;
  const n = BigInt(`${whole}${rest}` || '0') * (sign ? -1n : 1n);
  const exp = Number(e) - rest.length;
  return exp < 0 ? ratio(n, 10n ** BigInt(-exp)) : ratio(n * 10n ** BigInt(exp), 1n);
}

const ONE: Exact = { r: { n: 1n, d: 1n }, pi: 0 };
const times = (a: Exact, b: Exact): Exact => ({ r: mul(a.r, b.r), pi: a.r.n && b.r.n ? a.pi + b.pi : 0 });
const over = (a: Exact, b: Exact): Exact => ({ r: div(a.r, b.r), pi: a.r.n ? a.pi - b.pi : 0 });
const factors = new Map<string, Exact>();
function factorOf(text: string): Exact {
  let f = factors.get(text);
  if (!f) {
    f = ONE;
    for (const [, op, v] of text.matchAll(/([*/]?)([\d.]+|pi)/g)) {
      const x: Exact = v === 'pi' ? { ...ONE, pi: 1 } : { r: fromDecimal(v!), pi: 0 };
      f = op === '/' ? over(f, x) : times(f, x);
    }
    factors.set(text, f);
  }
  return f;
}

export type Converted = { ok: true; value: Exact } | { ok: false; error: 'cold' | 'consumption' };
/** Rechnet genau um. cold: unter dem absoluten Nullpunkt; consumption: ein Verbrauch muss größer als 0 sein. */
export function convert(v: Exact, from: Unit, to: Unit): Converted {
  const where = groupOf(from.id)!.id;
  if (where === 'consumption' && v.r.n <= 0n) return { ok: false, error: 'consumption' };
  const shifted = from.offset ? { r: add(v.r, fromDecimal(from.offset)), pi: v.pi } : v;
  if (where === 'temperature' && shifted.r.n < 0n) return { ok: false, error: 'cold' };
  const base = from.inverse ? over(factorOf(from.factor), shifted) : times(shifted, factorOf(from.factor));
  const out = to.inverse ? over(factorOf(to.factor), base) : over(base, factorOf(to.factor));
  return { ok: true, value: to.offset ? { r: add(out.r, fromDecimal(`-${to.offset}`)), pi: out.pi } : out };
}

/* Eingabe lesen */

export type ReadError = 'empty' | 'zero' | 'big' | 'none' | 'syntax';
export type Read = { ok: true; value: Exact } | { ok: false; error: ReadError };
class Stop extends Error { constructor(readonly why: ReadError) { super(why); } }

const fromFloat = (v: number): Ratio => {
  if (Number.isNaN(v)) throw new Stop('none');
  if (!Number.isFinite(v)) throw new Stop('big');
  return fromDecimal(String(v));
};
const NOTHING: Env = { vars: {}, ans: null };

/** Wertet einen Formelbaum als Bruch aus; was kein Bruch ist (Wurzeln, sin …), kommt aus der Näherung. */
function exactly(e: Expr, env: Env, angle: Angle): Ratio {
  const go = (x: Expr) => exactly(x, env, angle);
  const near = () => fromFloat(evalFast(e, env, angle));
  switch (e.t) {
    case 'num': return fromDecimal(e.v);
    case 'mixed': return e.d === '0' ? near() : add(fromDecimal(e.w), div(fromDecimal(e.n), fromDecimal(e.d)));
    case 'add': return e.a.map(go).reduce(add);
    case 'mul': return e.a.map(go).reduce(mul);
    case 'neg': return mul(go(e.x), { n: -1n, d: 1n });
    case 'pct': return mul(go(e.x), { n: 1n, d: 100n });
    case 'div': {
      const d = go(e.d);
      if (!d.n) throw new Stop('zero');
      return div(go(e.n), d);
    }
    case 'pow': {
      const [b, x] = [go(e.b), go(e.e)];
      if (x.d !== 1n) return near();
      if (!b.n && x.n < 0n) throw new Stop('zero');
      const size = Number(abs(x.n)) * (b.n.toString(2).length + b.d.toString(2).length);
      if (size > 20_000) {
        const v = evalFast(e, env, angle);
        if (v === 0) throw new Stop('big');
        return fromFloat(v);
      }
      const [n, d] = [b.n ** abs(x.n), b.d ** abs(x.n)];
      return x.n < 0n ? ratio(d, n) : ratio(n, d);
    }
    case 'var': return env.vars[e.n] ? exactly(env.vars[e.n]!, NOTHING, angle) : near();
    case 'ans': return env.ans ? exactly(env.ans, NOTHING, angle) : near();
    default: return near();
  }
}

/** Liest getippten Text wie 3/4, 2,5 oder 1.5e-3 als genauen Wert. */
export function readValue(text: string, env: Env, angle: Angle): Read {
  const typed = text.replace(/\s/g, '').replace(/[.,]$/, '');
  if (!typed || /[-+*/^(:·×÷−]$/.test(typed)) return { ok: false, error: 'empty' };
  const latex = typed
    .replace(/(\d+[.,]?\d*|[.,]\d+)e([+−-]?\d+)/gi, '($1\\cdot10^{$2})')
    .replace(/\^\(([^()]*)\)/g, '^{$1}').replace(/\^([+−-]?\d+(?:[.,]\d+)?)/g, '^{$1}')
    .replace(/(?<![\\a-z])sqrt\(([^()]*)\)/gi, '\\sqrt{$1}').replace(/(?<![\\a-z])pi(?![a-z])/gi, '\\pi ');
  const r = parse(latex);
  if (!r.ok) return { ok: false, error: r.error.kind === 'empty' ? 'empty' : 'syntax' };
  try {
    return { ok: true, value: { r: exactly(r.value, env, angle), pi: 0 } };
  } catch (error) {
    if (error instanceof Stop) return { ok: false, error: error.why };
    throw error;
  }
}

/* Ausgabe */

const PI = fromDecimal('3.14159265358979323846264338327950288419716939937510582097494459');
const plain = (x: Exact): Ratio => {
  let r = x.r;
  for (let k = x.pi; k > 0; k--) r = mul(r, PI);
  for (let k = x.pi; k < 0; k++) r = div(r, PI);
  return r;
};

/** Die ersten `count` Ziffern und die Zehnerpotenz der ersten; abgeschnitten oder gerundet. */
function digitsOf(r: Ratio, count: number, round: boolean): { digits: string; exp: number } {
  const n = abs(r.n);
  let exp = n.toString().length - r.d.toString().length;
  if (exp >= 0 ? n < r.d * 10n ** BigInt(exp) : n * 10n ** BigInt(-exp) < r.d) exp--;
  const shift = count - 1 - exp;
  const [a, b] = shift >= 0 ? [n * 10n ** BigInt(shift), r.d] : [n, r.d * 10n ** BigInt(-shift)];
  let digits = (round ? (2n * a + b) / (2n * b) : a / b).toString();
  if (digits.length > count) { digits = digits.slice(0, count); exp++; }
  return { digits: digits.replace(/0+$/, ''), exp };
}

/** Zwanzig abgeschnittene Ziffern als Text für format.ts, das selbst rundet. */
export function decimal(x: Exact): string {
  const r = plain(x);
  if (!r.n) return '0';
  const { digits, exp } = digitsOf(r, 20, false);
  return `${r.n < 0n ? '-' : ''}${digits[0]}${digits.length > 1 ? `.${digits.slice(1)}` : ''}${exp ? `e${exp}` : ''}`;
}

/** Auf `count` Ziffern gerundet, mit Punkt: "1609.344" oder "1.5e-7". */
export function roundTo(x: Exact, count: number): string {
  const r = plain(x);
  if (!r.n) return '0';
  const { digits, exp } = digitsOf(r, count, true);
  const sign = r.n < 0n ? '-' : '';
  const join = (a: string, b: string) => sign + (b ? `${a}.${b}` : a);
  if (exp < -5 || exp >= count) return `${join(digits[0]!, digits.slice(1))}e${exp}`;
  return exp < 0 ? join('0', '0'.repeat(-exp - 1) + digits) : join(digits.slice(0, exp + 1).padEnd(exp + 1, '0'), digits.slice(exp + 1));
}

/** Kurzer Text für das Wertfeld: Dezimalzahl, wenn sie aufgeht, sonst ein kleiner Bruch oder 15 Stellen. */
export function valueText(x: Exact): string {
  const text = roundTo(x, 15);
  const back = fromDecimal(text);
  const same = !x.pi && back.n === x.r.n && back.d === x.r.d;
  return same || x.pi || x.r.n.toString().length > 7 || x.r.d.toString().length > 6 ? text : `${x.r.n}/${x.r.d}`;
}

/** Ist die angezeigte Zahl genau der Wert und nicht nur gerundet? */
export function isShown(x: Exact, shown: string): boolean {
  const r = readValue(shown, NOTHING, 'rad');
  return !x.pi && r.ok && r.value.r.n === x.r.n && r.value.r.d === x.r.d;
}

/** "1.5e-7" als LaTeX mit Komma, wie es das Formelfeld speichert. */
export const toLatex = (v: string): string => v.replace('.', '{,}').replace(/e([+-]?\d+)$/, (_, e: string) => `\\cdot10^{${Number(e)}}`);

/* Suche */

export const plainWord = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replaceAll('ß', 'ss').replaceAll('μ', 'u').replace(/\s+/g, ' ').trim();
/** Das Wort selbst und ohne deutsche oder englische Mehrzahlendung. */
const stems = (q: string) => (q.length > 4 ? [q, ...['e', 'n', 'en', 's', 'es'].filter((end) => q.endsWith(end)).map((end) => q.slice(0, -end.length))] : [q]);

/** 0 ist der beste Treffer, null keiner. `exact` zählt mit Groß- und Kleinschreibung, damit Mb und MB verschieden sind. */
export function matchRank(query: string, exact: string[], names: string[], around: string[] = []): number | null {
  const raw = query.trim();
  const q = plainWord(raw);
  if (!q) return null;
  if (exact.includes(raw)) return 0;
  if (plainWord(exact[0] ?? '') === q) return 1;
  const forms = stems(q);
  const all = names.map(plainWord);
  if (all.some((n) => forms.includes(n))) return 2;
  if (all.some((n) => n.startsWith(forms.at(-1)!))) return 3;
  const words = q.split(' ').map(stems);
  const hay = [...all, ...exact.map(plainWord)].join(' ');
  if (words.every((w) => w.some((s) => ` ${hay}`.includes(` ${s}`)))) return 4;
  if (words.every((w) => w.some((s) => s.length > 1 && hay.includes(s)))) return 5;
  return around.map(plainWord).some((n) => q.length > 1 && n.startsWith(q)) ? 6 : null;
}

/** Findet Einheiten in beiden Sprachen, beste Treffer zuerst; bei Gleichstand gewinnt die Gruppe `prefer`. */
export function searchUnits(query: string, english: Record<string, string>, prefer = ''): Unit[] {
  return GROUPS.flatMap((g) => g.units.map((u) => {
    const words = u.words.split(', ').filter(Boolean);
    const rank = matchRank(query, [u.symbol, ...words], [u.name, english[u.name] ?? '', ...words].filter(Boolean), [g.name, english[g.name] ?? '']);
    return { u, rank, far: g.id === prefer ? 0 : 1 };
  })).filter((f) => f.rank !== null).sort((a, b) => a.rank! - b.rank! || a.far - b.far).map((f) => f.u);
}
