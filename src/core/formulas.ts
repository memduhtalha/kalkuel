import type { Expr, FnName } from './ast';
import { CONSTANTS } from './constants';
import { type Angle, type Env, evalFast } from './fast';
import { groupOf, matchRank, type Unit, unit } from './units';

/* Kleine Schreibweise für Formeln und getippte Werte: a*b^2, sqrt(x), 3/4, 2pi */

const FUNCTIONS: Record<string, FnName> = {
  sin: 'sin', cos: 'cos', tan: 'tan', asin: 'arcsin', acos: 'arccos', atan: 'arctan', arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
  sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', ln: 'ln', log10: 'log', abs: 'abs',
};
const num = (v: string): Expr => ({ t: 'num', v });
type Names = (name: string) => Expr | null;

/** null: der Text ergibt keinen Term. Offene Klammern am Ende gelten als geschlossen, denn sqrt( kommt von einer einzigen Taste. */
export function read(text: string, names: Names): Expr | null {
  const s = text.replace(/\s/g, '').replaceAll('**', '^').replace(/[·×]/g, '*').replace(/[÷:]/g, '/').replaceAll('−', '-').replaceAll('√', 'sqrt ').replaceAll('π', 'pi ');
  const tokens = s.match(/(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?|_?[a-zA-Z]+\d*|[-+*/^()]|[^ ]/g) ?? [];
  let i = 0;
  const fail = (): never => { throw new SyntaxError(text); };
  const eat = (v: string) => tokens[i] === v && !!++i;
  const sum = (): Expr => {
    const a = [product()];
    while (tokens[i] === '+' || tokens[i] === '-') a.push(eat('-') ? { t: 'neg', x: product() } : (i++, product()));
    return a.length > 1 ? { t: 'add', a } : a[0]!;
  };
  const product = (): Expr => {
    let x = signed();
    for (;;) {
      if (eat('/')) x = { t: 'div', n: x, d: signed() };
      else if (eat('*') || /^[_a-zA-Z(]/.test(tokens[i] ?? '')) x = { t: 'mul', a: [x, signed()] };
      else return x;
    }
  };
  const signed = (): Expr => (eat('-') ? { t: 'neg', x: signed() } : eat('+') ? signed() : power());
  const power = (): Expr => { const b = atom(); return eat('^') ? { t: 'pow', b, e: signed() } : b; };
  const atom = (): Expr => {
    const k = tokens[i++] ?? fail();
    if (k === '(') { const x = sum(); if (i < tokens.length && !eat(')')) fail(); return x; }
    if (/^[\d.,]/.test(k)) return num(k.replace(',', '.').replace(/\.(?=e|$)/, ''));
    if (k === 'sqrt') return { t: 'root', x: atom(), n: num('2') };
    if (k === 'exp') return { t: 'pow', b: { t: 'const', n: 'e' }, e: atom() };
    if (FUNCTIONS[k]) return tokens[i] === '(' ? { t: 'fn', n: FUNCTIONS[k], a: [atom()] } : fail();
    return names(k) ?? (k === 'pi' ? { t: 'const', n: 'pi' } : fail());
  };
  try {
    const e = sum();
    return i === tokens.length ? e : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}
const NOTHING: Env = { vars: {}, ans: null };
const typedName: Names = (n) => (n === 'Ans' ? { t: 'ans' } : n === 'e' ? { t: 'const', n: 'e' } : /^[A-Z]$/.test(n) ? { t: 'var', n } : null);
export interface Value { expr: Expr; value: number }
/** Liest, was in einem Zahlenfeld steht. null: noch keine reelle Zahl. */
export function readNumber(text: string, env: Env, angle: Angle): Value | null {
  const expr = read(text, typedName);
  const value = expr ? evalFast(expr, env, angle) : NaN;
  return Number.isFinite(value) ? { expr: expr!, value } : null;
}
const term = (text: string): Expr => read(text, (n) => (n === 'pi' ? null : { t: 'sym', n })) ?? (() => { throw new Error(text); })();

/* Einheiten: gerechnet wird in SI-Grundeinheiten und Radiant */

/** Von der Grundeinheit in units.ts zu unserer. */
const SCALE: Record<string, string> = { volume: '1/1000', angle: '2*pi', consumption: '1/100000000' };
/** Was es unter „Einheiten“ nicht gibt. Jede Zeile gehört zusammen. */
const OWN: [id: string, symbol: string, factor: string][][] = [
  [['pct', '%', '1/100']], [['years', 'Jahre', '1'], ['months', 'Monate', '1/12']], [['minkm', 'min/km', '60/1000'], ['minmi', 'min/mi', '60/1609.344']],
  [['perL', 'pro l', '1000']], [['perKWh', 'pro kWh', '1/3600000']], [['kgm2', 'kg/m²', '1']], [['ppi', 'ppi', '1/0.0254']],
  [['mV', 'mV', '1/1000'], ['V', 'V', '1'], ['kV', 'kV', '1000']], [['uA', 'µA', '1/1000000'], ['mA', 'mA', '1/1000'], ['A', 'A', '1']],
  [['mOhm', 'mΩ', '1/1000'], ['Ohm', 'Ω', '1'], ['kOhm', 'kΩ', '1000'], ['MOhm', 'MΩ', '1000000']],
  [['pF', 'pF', '1/1000000000000'], ['nF', 'nF', '1/1000000000'], ['uF', 'µF', '1/1000000'], ['mF', 'mF', '1/1000'], ['Fd', 'F', '1']],
  [['ohmmm', 'Ω·mm²/m', '1/1000000'], ['ohmm', 'Ω·m', '1']],
  [['mps2', 'm/s²', '1'], ['ftps2', 'ft/s²', '0.3048']], [['gcm3', 'g/cm³', '1000'], ['kgm3', 'kg/m³', '1']],
  [['Npm', 'N/m', '1'], ['Npcm', 'N/cm', '100'], ['Npmm', 'N/mm', '1000']], [['Nm', 'N·m', '1'], ['kNm', 'kN·m', '1000'], ['ftlb', 'lbf·ft', '0.3048*0.45359237*9.80665']], [['kgmps', 'kg·m/s', '1']],
  [['kJkgK', 'kJ/(kg·K)', '1000'], ['JkgK', 'J/(kg·K)', '1']], [['kJkg', 'kJ/kg', '1000'], ['Jkg', 'J/kg', '1']], [['dK', 'K', '1'], ['dF', '°F', '5/9']],
  [['ppmK', '10⁻⁶/K', '1/1000000']], [['WmK', 'W/(m·K)', '1']], [['Wm2', 'W/m²', '1'], ['mWm2', 'mW/m²', '1/1000']], [['dB', 'dB', '1']],
  [['mmol', 'mmol', '1/1000'], ['mol', 'mol', '1']], [['gmol', 'g/mol', '1/1000']], [['mmolL', 'mmol/l', '1'], ['molL', 'mol/l', '1000']],
  [['kbits', 'kbit/s', '1000'], ['Mbits', 'Mbit/s', '1000000'], ['Gbits', 'Gbit/s', '1000000000'], ['MBs', 'MB/s', '8000000']],
];
/** Auswahl aus units.ts, damit man nicht durch alle zwanzig blättern muss. */
const USUAL = [
  'nm um mm cm dm m km in ft yd mi', 'mm2 cm2 dm2 m2 ha km2 in2 ft2 ac', 'mm3 cm3 ml l m3 in3 ft3 galUS', 'mg g kg t oz lb', 'ns us ms s min h d wk yr', 'mps kmh mph kn',
  'degC K degF', 'Pa hPa kPa MPa bar atm psi', 'J kJ MJ Wh kWh kcal eV', 'mW W kW MW PS', 'mN N kN MN lbf', 'deg rad gon', 'bit B KB MB GB TB KiB MiB GiB',
  'l100 kml mpgUS mpgUK', 'Hz kHz MHz GHz THz rpm', 'nC uC mC C mAh Ah',
].map((s) => s.split(' '));
type OwnUnit = Pick<Unit, 'id' | 'symbol' | 'factor' | 'offset' | 'inverse'>;
const OWN_UNITS = new Map<string, OwnUnit>(OWN.flat().map(([id, symbol, factor]) => [id, { id, symbol, factor }]));
export const unitOf = (id: string): OwnUnit | undefined => unit(id) ?? OWN_UNITS.get(id);
/** Womit sich eine Einheit tauschen lässt; leer bei reinen Zahlen. */
export const unitsFor = (id: string): string[] => USUAL.find((l) => l.includes(id)) ?? OWN.find((l) => l.some(([u]) => u === id))?.map(([u]) => u) ?? (id ? [id] : []);

const factors = new Map<string, Expr>();
function factorOf(u: OwnUnit): Expr {
  if (!factors.has(u.id)) factors.set(u.id, term(`${u.factor}*(${SCALE[groupOf(u.id)?.id ?? ''] ?? '1'})`));
  return factors.get(u.id)!;
}
/** Wert in der Einheit → Grundeinheit, als Term, damit der exakte Kern ihn genau nimmt. */
export function baseExpr(x: Expr, id: string): Expr {
  const u = unitOf(id);
  if (!u) return x;
  if (u.inverse) return { t: 'div', n: factorOf(u), d: x };
  return { t: 'mul', a: [u.offset ? { t: 'add', a: [x, num(u.offset)] } : x, factorOf(u)] };
}
export function shownExpr(x: Expr, id: string): Expr {
  const u = unitOf(id);
  if (!u) return x;
  const r: Expr = u.inverse ? { t: 'div', n: factorOf(u), d: x } : { t: 'div', n: x, d: factorOf(u) };
  return u.offset ? { t: 'add', a: [r, { t: 'neg', x: num(u.offset) }] } : r;
}
const X: Expr = { t: 'sym', n: 'x' };
export const toBase = (v: number, id: string): number => evalFast(baseExpr(X, id), NOTHING, 'rad', { x: v });
export const fromBase = (v: number, id: string): number => evalFast(shownExpr(X, id), NOTHING, 'rad', { x: v });

/* Formeln */

export interface Range { lo: number; hi: number; closed: boolean }
export interface Quantity {
  id: string;
  /** Formelzeichen als LaTeX. */
  symbol: string;
  name: string;
  /** Voreingestellte Einheit, '' bei reinen Zahlen. */
  unit: string;
  /** Beispielwert in dieser Einheit; die erste Größe hat keinen, sie wird im Beispiel gesucht. */
  example: string;
  /** In Grundeinheiten. Schließt aus, was rechnerisch geht und trotzdem Unsinn ist, zum Beispiel einen negativen Radius. */
  range: Range;
  whole?: true;
  /** Steht schon da und bleibt beim Leeren stehen: Kennung einer Konstante. */
  preset?: string;
}
export interface Formula {
  id: string;
  group: string;
  name: string;
  latex: string;
  words: string;
  sides: [Expr, Expr];
  quantities: Quantity[];
  /** Kennungen aus constants.ts, in `sides` mit _ davor. */
  constants: string[];
  /** Muss größer als 0 sein, sonst gilt der Satz dazu. */
  where: { expr: Expr; text: string }[];
  /** Warum es für eine Größe keine Lösung gibt. */
  none: Record<string, string>;
  note?: string;
  /** Nur zum Nachschlagen: weitere Zeilen statt Größen. */
  lines?: string[];
}
export const FORMULA_GROUPS = [
  { id: 'money', name: 'Alltag' }, { id: 'shapes', name: 'Formen' }, { id: 'triangle', name: 'Dreieck' }, { id: 'algebra', name: 'Algebra' }, { id: 'motion', name: 'Bewegung' }, { id: 'energy', name: 'Energie' },
  { id: 'electric', name: 'Strom' }, { id: 'heat', name: 'Wärme' }, { id: 'waves', name: 'Wellen' }, { id: 'chemistry', name: 'Chemie' }, { id: 'data', name: 'Digital' },
] as const;
type GroupId = (typeof FORMULA_GROUPS)[number]['id'];

const ranges = new Map<string, Range>();
/** „[0,inf)“: die eckige Klammer schließt die Grenze ein. */
function range(text: string): Range {
  let r = ranges.get(text);
  if (!r) {
    const [lo, hi] = text.slice(1, -1).split(',').map((s) => (s.endsWith('inf') ? (s[0] === '-' ? -Infinity : Infinity) : evalFast(term(s), NOTHING, 'rad'))) as [number, number];
    ranges.set(text, (r = { lo, hi, closed: text[0] === '[' }));
  }
  return r;
}
const ANY = '(-inf,inf)';
const ZERO = '[0,inf)';
const PART = '[0,1]';
const ANGLE = '(0,pi)';
const ACUTE = '(0,pi/2)';

type Q = [id: string, symbol: string, name: string, unit?: string, example?: string, range?: string, extra?: 'whole' | { preset: string }];
interface More { where?: [string, string][]; none?: Record<string, string>; note?: string }
const group = (id: GroupId, list: Omit<Formula, 'group'>[]): Formula[] => list.map((f) => ({ ...f, group: id }));
function f(id: string, name: string, latex: string, equation: string, words: string, quantities: Q[], more: More = {}): Omit<Formula, 'group'> {
  const [l, r] = equation.split('=');
  return {
    id, name, latex, words, sides: [term(l!), term(r!)], constants: [...new Set([...equation.matchAll(/_([a-zA-Z]+\d*)/g)].map((m) => m[1]!))],
    quantities: quantities.map(([qid, symbol, label, u = '', example = '', where = '(0,inf)', extra]) => ({
      id: qid, symbol, name: label, unit: u, example, range: range(where), ...(extra === 'whole' ? { whole: true as const } : extra),
    })),
    where: (more.where ?? []).map(([e, text]) => ({ expr: term(e), text })), none: more.none ?? {}, note: more.note,
  };
}
const rules = (id: string, name: string, words: string, lines: string[]): Omit<Formula, 'group'> =>
  ({ id, name, latex: lines[0]!, words, sides: [X, X], constants: [], quantities: [], where: [], none: {}, lines });

const LONGEST = 'Die Hypotenuse ist die längste Seite.';
const TRIANGLE: [string, string][] = ['a+b-c', 'a-b+c', '-a+b+c'].map((e) => [e, 'Zwei Seiten sind zusammen immer länger als die dritte.']);
const NO_TRIANGLE = 'Mit diesen Angaben gibt es kein Dreieck.';
const G: Q = ['g', 'g', 'Fallbeschleunigung', 'mps2', '9.80665', undefined, { preset: 'gn' }];

export const FORMULAS: Formula[] = [
  ...group('money', [
    f('percent', 'Prozentrechnung', 'W=G\\cdot p', 'W=G*p', 'Prozent, Prozentwert, Grundwert, percent, percentage', [['W', 'W', 'Prozentwert', '', '', ZERO], ['G', 'G', 'Ganzer Betrag', '', '250'], ['p', 'p', 'Prozentsatz', 'pct', '12', ZERO]], { note: 'Der ganze Betrag heißt in der Schule Grundwert.' }),
    f('change', 'Prozentuale Änderung', 'p=\\frac{N-A}{A}', 'A*(1+p)=N', 'Zunahme, Abnahme, Wachstum, Steigerung, change, increase, decrease', [['p', 'p', 'Änderung', 'pct', '', '[-1,inf)'], ['A', 'A', 'Alter Wert', '', '80'], ['N', 'N', 'Neuer Wert', '', '92', ZERO]]),
    f('discount', 'Rabatt', 'E=P\\,(1-r)', 'E=P*(1-r)', 'Nachlass, Angebot, Sale, Skonto, discount', [['E', 'E', 'Endpreis', '', '', ZERO], ['P', 'P', 'Preis', '', '79.9'], ['r', 'r', 'Rabatt', 'pct', '20', PART]]),
    f('vat', 'Mehrwertsteuer', 'B=N\\,(1+s)', 'B=N*(1+s)', 'MwSt, Umsatzsteuer, brutto, netto, VAT, sales tax, gross, net', [['B', 'B', 'Bruttopreis'], ['N', 'N', 'Nettopreis', '', '100'], ['s', 's', 'Steuersatz', 'pct', '19', ZERO]]),
    f('tip', 'Trinkgeld teilen', 'A=\\frac{R\\,(1+t)}{n}', 'A=R*(1+t)/n', 'Restaurant, Rechnung teilen, tip, split the bill', [['A', 'A', 'Anteil je Person'], ['R', 'R', 'Rechnungsbetrag', '', '84'], ['t', 't', 'Trinkgeld', 'pct', '10', ZERO], ['n', 'n', 'Personen', '', '4', undefined, 'whole']]),
    f('rule3', 'Dreisatz', 'a\\to b,\\;\\; c\\to d', 'y2/x2=y1/x1', 'Verhältnis, proportional, Stück, hochrechnen, rule of three, ratio', [['y2', 'd', 'Neuer Wert'], ['x1', 'a', 'Menge', '', '5'], ['y1', 'b', 'Wert dazu', '', '12'], ['x2', 'c', 'Neue Menge', '', '38']]),
    f('interest', 'Zinsen', 'Z=K\\cdot p\\cdot t', 'Z=K*p*t', 'Sparbuch, Tagesgeld, einfache Verzinsung, simple interest', [['Z', 'Z', 'Zinsen'], ['K', 'K', 'Kapital', '', '2000'], ['p', 'p', 'Zinssatz pro Jahr', 'pct', '3'], ['t', 't', 'Laufzeit', 'years', '0.5']]),
    f('compound', 'Zinseszins', 'E=K\\,(1+p)^n', 'E=K*(1+p)^n', 'Kapital, Anlage, Wachstum, compound interest, growth', [['E', 'E', 'Endkapital'], ['K', 'K', 'Startkapital', '', '1000'], ['p', 'p', 'Zinssatz pro Jahr', 'pct', '4', '(-1,inf)'], ['n', 'n', 'Laufzeit', 'years', '10']]),
    f('savings', 'Sparplan', 'E=R\\,\\frac{(1+\\frac{p}{12})^{12n}-1}{\\frac{p}{12}}', 'E=R*((1+p/12)^(12*n)-1)/(p/12)', 'ETF, monatlich sparen, Rate, savings plan, monthly', [['E', 'E', 'Endbetrag'], ['R', 'R', 'Monatliche Rate', '', '100'], ['p', 'p', 'Zinssatz pro Jahr', 'pct', '5', '(0,12)'], ['n', 'n', 'Laufzeit', 'years', '10']],
      { where: [['E-12*n*R', 'So viel kommt schon ohne Zinsen zusammen.']], note: 'Einzahlung am Ende jedes Monats, Zinsen monatlich.' }),
    f('loan', 'Kreditrate', 'R=\\frac{K\\cdot\\frac{p}{12}}{1-(1+\\frac{p}{12})^{-12n}}', 'R=K*(p/12)/(1-(1+p/12)^(-12*n))', 'Kredit, Darlehen, Annuität, Tilgung, Baufinanzierung, loan, mortgage, monthly payment', [['R', 'R', 'Monatliche Rate'], ['K', 'K', 'Kreditbetrag', '', '10000'], ['p', 'p', 'Zinssatz pro Jahr', 'pct', '5', '(0,12)'], ['n', 'n', 'Laufzeit', 'years', '5']],
      { where: [['12*n*R-K', 'Alle Raten zusammen ergeben nicht mehr als den Kredit.']], none: { n: 'Die Rate deckt nicht einmal die Zinsen, der Kredit wird nie abbezahlt.' }, note: 'Gleiche Rate jeden Monat, sie enthält Zinsen und Tilgung.' }),
    f('fuel', 'Spritverbrauch', 'V=c\\cdot s', 'V=c*s', 'Kraftstoff, Sprit, Benzin, Diesel, Auto, fuel, gas, petrol, mileage', [['V', 'V', 'Kraftstoff', 'l'], ['s', 's', 'Strecke', 'km', '420'], ['c', 'c', 'Verbrauch', 'l100', '6.5']]),
    f('fuelcost', 'Spritkosten', 'K=c\\cdot s\\cdot p', 'K=c*s*p', 'Kraftstoff, Fahrtkosten, Benzin, Tanken, Auto, fuel cost, trip', [['K', 'K', 'Kosten'], ['s', 's', 'Strecke', 'km', '420'], ['c', 'c', 'Verbrauch', 'l100', '6.5'], ['p', 'p', 'Preis', 'perL', '1.75']]),
    f('speed', 'Tempo und Zeit', 'v=\\frac{s}{t}', 'v=s/t', 'Geschwindigkeit, Fahrzeit, Weg, speed, distance, time, velocity', [['v', 'v', 'Geschwindigkeit', 'kmh'], ['s', 's', 'Strecke', 'km', '150'], ['t', 't', 'Zeit', 'h', '1.5']]),
    f('pace', 'Lauftempo', 't=T\\cdot s', 't=T*s', 'Joggen, Laufen, Marathon, Pace, running', [['t', 't', 'Zeit', 'min'], ['s', 's', 'Strecke', 'km', '10'], ['T', 'T', 'Tempo', 'minkm', '5.5']]),
    f('powercost', 'Stromkosten', 'K=P\\cdot t\\cdot p', 'K=P*t*p', 'Strompreis, Haushalt, Gerät, electricity cost, bill', [['K', 'K', 'Kosten'], ['P', 'P', 'Leistung', 'W', '60'], ['t', 't', 'Zeit', 'h', '100'], ['p', 'p', 'Preis', 'perKWh', '0.35']]),
    f('bmi', 'Body-Mass-Index', 'B=\\frac{m}{h^2}', 'B=m/h^2', 'BMI, Gewicht, Körpergewicht, weight', [['B', 'B', 'BMI', 'kgm2'], ['m', 'm', 'Gewicht', 'kg', '70'], ['h', 'h', 'Körpergröße', 'm', '1.75']]),
  ]),
  ...group('shapes', [
    f('circle', 'Kreisfläche', 'A=\\pi r^2', 'A=pi*r^2', 'Kreis, rund, circle, disc', [['A', 'A', 'Fläche', 'cm2'], ['r', 'r', 'Radius', 'cm', '3']]),
    f('circumference', 'Kreisumfang', 'U=2\\pi r', 'U=2*pi*r', 'Kreis, Umfang, circle, perimeter', [['U', 'U', 'Umfang', 'cm'], ['r', 'r', 'Radius', 'cm', '5']]),
    f('sector', 'Kreissektor', 'A=\\pi r^2\\cdot\\frac{\\alpha}{360\\degree}', 'A=r^2*alpha/2', 'Kreisausschnitt, Tortenstück, sector, pie', [['A', 'A', 'Fläche', 'cm2'], ['r', 'r', 'Radius', 'cm', '4'], ['alpha', '\\alpha', 'Winkel', 'deg', '90', '(0,2*pi]']]),
    f('arc', 'Kreisbogen', 'b=2\\pi r\\cdot\\frac{\\alpha}{360\\degree}', 'b=r*alpha', 'Bogenlänge, arc length', [['b', 'b', 'Bogenlänge', 'cm'], ['r', 'r', 'Radius', 'cm', '4'], ['alpha', '\\alpha', 'Winkel', 'deg', '60', '(0,2*pi]']]),
    f('ring', 'Kreisring', 'A=\\pi\\,(R^2-r^2)', 'A=pi*(R^2-r^2)', 'Ring, Scheibe, annulus, washer', [['A', 'A', 'Fläche', 'cm2'], ['R', 'R', 'Äußerer Radius', 'cm', '5'], ['r', 'r', 'Innerer Radius', 'cm', '3']],
      { where: [['R-r', 'Der innere Radius muss kleiner sein als der äußere.']], none: { r: 'Die Fläche ist größer als der ganze Kreis.' } }),
    f('ellipse', 'Ellipse', 'A=\\pi a b', 'A=pi*a*b', 'Oval, ellipse', [['A', 'A', 'Fläche', 'cm2'], ['a', 'a', 'Lange Halbachse', 'cm', '5'], ['b', 'b', 'Kurze Halbachse', 'cm', '3']]),
    f('rectangle', 'Rechteck', 'A=a\\cdot b', 'A=a*b', 'Fläche, Zimmer, Quadrat, rectangle, square, area', [['A', 'A', 'Fläche', 'cm2'], ['a', 'a', 'Länge', 'cm', '6'], ['b', 'b', 'Breite', 'cm', '4']]),
    f('perimeter', 'Umfang des Rechtecks', 'U=2\\,(a+b)', 'U=2*(a+b)', 'Zaun, Rechteck, perimeter, rectangle', [['U', 'U', 'Umfang', 'cm'], ['a', 'a', 'Länge', 'cm', '6'], ['b', 'b', 'Breite', 'cm', '4']]),
    f('trianglearea', 'Dreiecksfläche', 'A=\\frac{g\\cdot h}{2}', 'A=g*h/2', 'Dreieck, triangle, area', [['A', 'A', 'Fläche', 'cm2'], ['g', 'g', 'Grundseite', 'cm', '8'], ['h', 'h', 'Höhe', 'cm', '5']]),
    f('trapezoid', 'Trapez', 'A=\\frac{a+c}{2}\\cdot h', 'A=(a+c)/2*h', 'trapezoid, trapezium', [['A', 'A', 'Fläche', 'cm2'], ['a', 'a', 'Untere Seite', 'cm', '7'], ['c', 'c', 'Obere Seite', 'cm', '4'], ['h', 'h', 'Höhe', 'cm', '3']]),
    f('polygon', 'Regelmäßiges Vieleck', 'A=\\frac{n\\,s^2}{4\\tan(180\\degree/n)}', 'A=n*s^2/(4*tan(pi/n))', 'Sechseck, Fünfeck, Achteck, n-Eck, polygon, hexagon, pentagon', [['A', 'A', 'Fläche', 'cm2'], ['n', 'n', 'Ecken', '', '6', '[3,inf)', 'whole'], ['s', 's', 'Seitenlänge', 'cm', '2']]),
    f('cube', 'Würfel', 'V=a^3', 'V=a^3', 'Volumen, cube', [['V', 'V', 'Volumen', 'cm3'], ['a', 'a', 'Kante', 'cm', '3']]),
    f('cuboid', 'Quader', 'V=a\\,b\\,c', 'V=a*b*c', 'Kiste, Volumen, box, cuboid', [['V', 'V', 'Volumen', 'cm3'], ['a', 'a', 'Länge', 'cm', '5'], ['b', 'b', 'Breite', 'cm', '4'], ['c', 'c', 'Höhe', 'cm', '3']]),
    f('cuboidsurface', 'Oberfläche des Quaders', 'O=2\\,(ab+bc+ca)', 'O=2*(a*b+b*c+c*a)', 'Kiste, box, surface', [['O', 'O', 'Oberfläche', 'cm2'], ['a', 'a', 'Länge', 'cm', '5'], ['b', 'b', 'Breite', 'cm', '4'], ['c', 'c', 'Höhe', 'cm', '3']]),
    f('diagonal', 'Raumdiagonale', 'd=\\sqrt{a^2+b^2+c^2}', 'd^2=a^2+b^2+c^2', 'Quader, Diagonale, box, diagonal', [['d', 'd', 'Diagonale', 'cm'], ['a', 'a', 'Länge', 'cm', '12'], ['b', 'b', 'Breite', 'cm', '4'], ['c', 'c', 'Höhe', 'cm', '3']]),
    f('cylinder', 'Zylinder', 'V=\\pi r^2 h', 'V=pi*r^2*h', 'Dose, Rohr, Topf, Volumen, cylinder, can, tube', [['V', 'V', 'Volumen', 'cm3'], ['r', 'r', 'Radius', 'cm', '3'], ['h', 'h', 'Höhe', 'cm', '10']]),
    f('cylindersurface', 'Oberfläche des Zylinders', 'O=2\\pi r\\,(r+h)', 'O=2*pi*r*(r+h)', 'Dose, cylinder, surface', [['O', 'O', 'Oberfläche', 'cm2'], ['r', 'r', 'Radius', 'cm', '3'], ['h', 'h', 'Höhe', 'cm', '10']]),
    f('cone', 'Kegel', 'V=\\frac{1}{3}\\pi r^2 h', 'V=1/3*pi*r^2*h', 'Trichter, Volumen, cone', [['V', 'V', 'Volumen', 'cm3'], ['r', 'r', 'Radius', 'cm', '3'], ['h', 'h', 'Höhe', 'cm', '4']]),
    // Quadriert, damit sich jede Größe genau auflösen lässt.
    f('conesurface', 'Oberfläche des Kegels', 'O=\\pi r\\left(r+\\sqrt{r^2+h^2}\\right)', '(O-pi*r^2)^2=pi^2*r^2*(r^2+h^2)', 'Trichter, cone, surface', [['O', 'O', 'Oberfläche', 'cm2'], ['r', 'r', 'Radius', 'cm', '3'], ['h', 'h', 'Höhe', 'cm', '4']], { where: [['O-2*pi*r^2', 'Für diesen Radius ist die Oberfläche zu klein.']] }),
    f('sphere', 'Kugel', 'V=\\frac{4}{3}\\pi r^3', 'V=4/3*pi*r^3', 'Ball, Volumen, sphere', [['V', 'V', 'Volumen', 'cm3'], ['r', 'r', 'Radius', 'cm', '3']]),
    f('spheresurface', 'Oberfläche der Kugel', 'O=4\\pi r^2', 'O=4*pi*r^2', 'Ball, sphere, surface', [['O', 'O', 'Oberfläche', 'cm2'], ['r', 'r', 'Radius', 'cm', '5']]),
    f('pyramid', 'Pyramide', 'V=\\frac{1}{3}a^2 h', 'V=1/3*a^2*h', 'quadratische Pyramide, pyramid', [['V', 'V', 'Volumen', 'cm3'], ['a', 'a', 'Grundseite', 'cm', '6'], ['h', 'h', 'Höhe', 'cm', '4']]),
    f('torus', 'Torus', 'V=2\\pi^2 R\\,r^2', 'V=2*pi^2*R*r^2', 'Donut, Reifen, Schlauch, ring', [['V', 'V', 'Volumen', 'cm3'], ['R', 'R', 'Großer Radius', 'cm', '5'], ['r', 'r', 'Kleiner Radius', 'cm', '2']], { where: [['R-r', 'Der kleine Radius muss kleiner sein als der große.']] }),
  ]),
  ...group('triangle', [
    f('pythagoras', 'Satz des Pythagoras', 'c=\\sqrt{a^2+b^2}', 'c^2=a^2+b^2', 'Pythagoras, rechtwinklig, Hypotenuse, Kathete, Diagonale, right triangle', [['c', 'c', 'Hypotenuse', 'cm'], ['a', 'a', 'Kathete a', 'cm', '3'], ['b', 'b', 'Kathete b', 'cm', '4']], { where: [['c-a', LONGEST], ['c-b', LONGEST]] }),
    f('sine', 'Sinussatz', '\\frac{a}{\\sin\\alpha}=\\frac{b}{\\sin\\beta}', 'a/sin(alpha)=b/sin(beta)', 'Winkel, Seite, law of sines', [['a', 'a', 'Seite a', 'cm'], ['b', 'b', 'Seite b', 'cm', '5'], ['alpha', '\\alpha', 'Winkel gegenüber a', 'deg', '45', ANGLE], ['beta', '\\beta', 'Winkel gegenüber b', 'deg', '30', ANGLE]],
      { where: [['pi-alpha-beta', 'Zwei Winkel im Dreieck sind zusammen kleiner als 180°.']], none: { alpha: NO_TRIANGLE, beta: NO_TRIANGLE } }),
    f('cosine', 'Kosinussatz', 'c^2=a^2+b^2-2ab\\cos\\gamma', 'c^2=a^2+b^2-2*a*b*cos(gamma)', 'Winkel, Seite, law of cosines', [['c', 'c', 'Seite c', 'cm'], ['a', 'a', 'Seite a', 'cm', '5'], ['b', 'b', 'Seite b', 'cm', '8'], ['gamma', '\\gamma', 'Winkel zwischen a und b', 'deg', '60', ANGLE]], { where: TRIANGLE, none: { a: NO_TRIANGLE, b: NO_TRIANGLE } }),
    f('heron', 'Satz des Heron', '\\begin{aligned}A&=\\sqrt{s(s-a)(s-b)(s-c)}\\\\s&=\\tfrac{a+b+c}{2}\\end{aligned}', '16*A^2=4*a^2*b^2-(a^2+b^2-c^2)^2', 'Dreiecksfläche aus drei Seiten, area, three sides', [['A', 'A', 'Fläche', 'cm2'], ['a', 'a', 'Seite a', 'cm', '13'], ['b', 'b', 'Seite b', 'cm', '14'], ['c', 'c', 'Seite c', 'cm', '15']],
      { where: TRIANGLE, none: Object.fromEntries(['a', 'b', 'c'].map((s) => [s, 'So groß kann die Fläche mit diesen Seiten nicht werden.'])) }),
    f('sas', 'Fläche aus zwei Seiten und Winkel', 'A=\\frac{1}{2}ab\\sin\\gamma', 'A=1/2*a*b*sin(gamma)', 'Dreieck, triangle, area', [['A', 'A', 'Fläche', 'cm2'], ['a', 'a', 'Seite a', 'cm', '6'], ['b', 'b', 'Seite b', 'cm', '5'], ['gamma', '\\gamma', 'Winkel zwischen a und b', 'deg', '30', ANGLE]], { none: { gamma: 'So groß kann die Fläche mit diesen Seiten nicht werden.' } }),
    f('anglesum', 'Winkelsumme', '\\alpha+\\beta+\\gamma=180\\degree', 'gamma+alpha+beta=pi', 'Dreieck, Innenwinkel, angle sum', [['gamma', '\\gamma', 'Dritter Winkel', 'deg', '', ANGLE], ['alpha', '\\alpha', 'Erster Winkel', 'deg', '50', ANGLE], ['beta', '\\beta', 'Zweiter Winkel', 'deg', '60', ANGLE]]),
    f('rightsin', 'Sinus im Dreieck', '\\sin\\alpha=\\frac{G}{H}', 'sin(alpha)=G/H', 'rechtwinklig, Gegenkathete, SOHCAHTOA, sine, right triangle', [['alpha', '\\alpha', 'Winkel', 'deg', '', ACUTE], ['G', 'G', 'Gegenkathete', 'cm', '3'], ['H', 'H', 'Hypotenuse', 'cm', '6']], { where: [['H-G', LONGEST]] }),
    f('rightcos', 'Kosinus im Dreieck', '\\cos\\alpha=\\frac{A}{H}', 'cos(alpha)=A/H', 'rechtwinklig, Ankathete, SOHCAHTOA, cosine, right triangle', [['alpha', '\\alpha', 'Winkel', 'deg', '', ACUTE], ['A', 'A', 'Ankathete', 'cm', '4'], ['H', 'H', 'Hypotenuse', 'cm', '8']], { where: [['H-A', LONGEST]] }),
    f('righttan', 'Tangens im Dreieck', '\\tan\\alpha=\\frac{G}{A}', 'tan(alpha)=G/A', 'rechtwinklig, Steigung, Gefälle, SOHCAHTOA, tangent, right triangle', [['alpha', '\\alpha', 'Winkel', 'deg', '', ACUTE], ['G', 'G', 'Gegenkathete', 'cm', '2'], ['A', 'A', 'Ankathete', 'cm', '2']]),
  ]),
  ...group('algebra', [
    rules('binomial', 'Binomische Formeln', 'ausmultiplizieren, Klammer, binomial', ['(a+b)^2=a^2+2ab+b^2', '(a-b)^2=a^2-2ab+b^2', '(a+b)(a-b)=a^2-b^2', '(a+b)^3=a^3+3a^2b+3ab^2+b^3']),
    f('quadratic', 'Quadratische Gleichung', 'ax^2+bx+c=0', 'a*x^2+b*x+c=0', 'Mitternachtsformel, pq-Formel, abc-Formel, Nullstellen, quadratic, roots', [['x', 'x', 'Lösung', '', '', ANY], ['a', 'a', 'Zahl vor x²', '', '1', ANY], ['b', 'b', 'Zahl vor x', '', '-5', ANY], ['c', 'c', 'Zahl ohne x', '', '6', ANY]], { none: { x: 'Keine reelle Zahl löst diese Gleichung.' } }),
    f('slope', 'Steigung einer Geraden', 'm=\\frac{y_2-y_1}{x_2-x_1}', 'm*(x2-x1)=y2-y1', 'Gerade, lineare Funktion, Gefälle, slope, line', [['m', 'm', 'Steigung', '', '', ANY], ['x1', 'x_1', 'Erster Punkt, x', '', '1', ANY], ['y1', 'y_1', 'Erster Punkt, y', '', '2', ANY], ['x2', 'x_2', 'Zweiter Punkt, x', '', '3', ANY], ['y2', 'y_2', 'Zweiter Punkt, y', '', '8', ANY]], { none: { m: 'Die Gerade ist senkrecht, sie hat keine Steigung.' } }),
    f('distance', 'Abstand zweier Punkte', 'd=\\sqrt{(x_2-x_1)^2+(y_2-y_1)^2}', 'd^2=(x2-x1)^2+(y2-y1)^2', 'Koordinaten, Strecke, distance, points', [['d', 'd', 'Abstand', '', '', ZERO], ['x1', 'x_1', 'Erster Punkt, x', '', '1', ANY], ['y1', 'y_1', 'Erster Punkt, y', '', '2', ANY], ['x2', 'x_2', 'Zweiter Punkt, x', '', '4', ANY], ['y2', 'y_2', 'Zweiter Punkt, y', '', '6', ANY]]),
    f('logarithm', 'Logarithmus', 'y=\\log_b(x)', 'x=b^y', 'Hochzahl, Exponent, Basis, logarithm, exponent', [['y', 'y', 'Hochzahl', '', '', ANY], ['b', 'b', 'Basis', '', '2'], ['x', 'x', 'Zahl', '', '8']]),
    f('arithmetic', 'Arithmetische Folge', 'a_n=a_1+(n-1)\\,d', 'an=a+(n-1)*d', 'Folge, arithmetic sequence', [['an', 'a_n', 'Letztes Glied', '', '', ANY], ['a', 'a_1', 'Erstes Glied', '', '3', ANY], ['d', 'd', 'Abstand der Glieder', '', '4', ANY], ['n', 'n', 'Anzahl der Glieder', '', '10', undefined, 'whole']]),
    f('arithmeticsum', 'Arithmetische Reihe', 's=\\frac{n}{2}\\left(2a_1+(n-1)\\,d\\right)', 's=n/2*(2*a+(n-1)*d)', 'Summe, Gauß, 1 bis 100, arithmetic series, sum', [['s', 's', 'Summe der Glieder', '', '', ANY], ['a', 'a_1', 'Erstes Glied', '', '1', ANY], ['d', 'd', 'Abstand der Glieder', '', '1', ANY], ['n', 'n', 'Anzahl der Glieder', '', '100', undefined, 'whole']]),
    f('geometric', 'Geometrische Folge', 'a_n=a_1\\cdot q^{n-1}', 'an=a*q^(n-1)', 'Folge, geometric sequence', [['an', 'a_n', 'Letztes Glied', '', '', ANY], ['a', 'a_1', 'Erstes Glied', '', '2', ANY], ['q', 'q', 'Faktor', '', '3', ANY], ['n', 'n', 'Anzahl der Glieder', '', '5', undefined, 'whole']]),
    f('geometricsum', 'Geometrische Reihe', 's=a_1\\,\\frac{q^n-1}{q-1}', 's=a*(q^n-1)/(q-1)', 'Summe, Schachbrett, Reiskorn, geometric series, sum', [['s', 's', 'Summe der Glieder', '', '', ANY], ['a', 'a_1', 'Erstes Glied', '', '1', ANY], ['q', 'q', 'Faktor', '', '2', ANY], ['n', 'n', 'Anzahl der Glieder', '', '10', undefined, 'whole']]),
    f('halflife', 'Zerfall und Halbwertszeit', 'N=N_0\\cdot\\left(\\frac{1}{2}\\right)^{t/T}', 'N=N0*(1/2)^(t/T)', 'radioaktiv, Koffein, Medikament, half-life, decay', [['N', 'N', 'Rest'], ['N0', 'N_0', 'Startmenge', '', '100'], ['t', 't', 'Vergangene Zeit', 'h', '15', ZERO], ['T', 'T', 'Halbwertszeit', 'h', '5']]),
    rules('powers', 'Potenzgesetze', 'Hochzahl, Exponent, Wurzel, powers, exponents, roots', ['a^m\\cdot a^n=a^{m+n}', '\\frac{a^m}{a^n}=a^{m-n}', '(a^m)^n=a^{m\\cdot n}', 'a^n\\cdot b^n=(ab)^n', 'a^{-n}=\\frac{1}{a^n}', 'a^{\\frac{m}{n}}=\\sqrt[n]{a^m}']),
    rules('logs', 'Logarithmengesetze', 'log, ln, logarithm rules', ['\\log(x\\cdot y)=\\log x+\\log y', '\\log\\frac{x}{y}=\\log x-\\log y', '\\log x^n=n\\cdot\\log x', '\\log_b x=\\frac{\\ln x}{\\ln b}']),
    rules('trigonometry', 'Winkelfunktionen', 'Sinus, Kosinus, Additionstheoreme, trigonometry, identities', ['\\sin^2\\alpha+\\cos^2\\alpha=1', '\\tan\\alpha=\\frac{\\sin\\alpha}{\\cos\\alpha}', '\\sin2\\alpha=2\\sin\\alpha\\cos\\alpha', '\\cos2\\alpha=\\cos^2\\alpha-\\sin^2\\alpha', '\\sin(\\alpha+\\beta)=\\sin\\alpha\\cos\\beta+\\cos\\alpha\\sin\\beta']),
    rules('derivatives', 'Ableitungsregeln', 'Ableitung, Kettenregel, Produktregel, derivative, chain rule', ['(x^n)\'=n\\,x^{n-1}', '(u\\cdot v)\'=u\'v+uv\'', '\\left(\\frac{u}{v}\\right)\'=\\frac{u\'v-uv\'}{v^2}', '\\left(u(v(x))\\right)\'=u\'(v(x))\\cdot v\'(x)', '(e^x)\'=e^x\\quad(\\ln x)\'=\\frac{1}{x}', '(\\sin x)\'=\\cos x\\quad(\\cos x)\'=-\\sin x']),
  ]),
  ...group('motion', [
    f('accelerate', 'Beschleunigen', 'v=v_0+a\\,t', 'v=v0+a*t', 'Beschleunigung, acceleration, speed', [['v', 'v', 'Endgeschwindigkeit', 'mps', '', ANY], ['v0', 'v_0', 'Startgeschwindigkeit', 'mps', '2', ANY], ['a', 'a', 'Beschleunigung', 'mps2', '3', ANY], ['t', 't', 'Zeit', 's', '4']]),
    f('way', 'Weg beim Beschleunigen', 's=v_0t+\\frac{1}{2}a\\,t^2', 's=v0*t+1/2*a*t^2', 'Strecke, Beschleunigung, distance, acceleration', [['s', 's', 'Zurückgelegter Weg', 'm', '', ANY], ['v0', 'v_0', 'Startgeschwindigkeit', 'mps', '2', ANY], ['a', 'a', 'Beschleunigung', 'mps2', '3', ANY], ['t', 't', 'Zeit', 's', '4']], { none: { t: 'Dieser Weg wird nie erreicht.' } }),
    f('speedway', 'Tempo nach einer Strecke', 'v=\\sqrt{v_0^2+2a\\,s}', 'v^2=v0^2+2*a*s', 'Beschleunigung, Bremsweg, speed, distance', [['v', 'v', 'Endgeschwindigkeit', 'mps', '', ZERO], ['v0', 'v_0', 'Startgeschwindigkeit', 'mps', '10', ZERO], ['a', 'a', 'Beschleunigung', 'mps2', '3', ANY], ['s', 's', 'Zurückgelegter Weg', 'm', '50']], { none: { v: 'Vorher ist schon alles zum Stehen gekommen.' } }),
    f('fall', 'Freier Fall', 'h=\\frac{1}{2}g\\,t^2', 'h=1/2*g*t^2', 'Fallhöhe, Turm, Brunnen, free fall, height', [['h', 'h', 'Fallhöhe', 'm'], ['t', 't', 'Fallzeit', 's', '2'], G]),
    f('stopping', 'Anhalteweg', 's=v\\,t+\\frac{v^2}{2a}', 's=v*t+v^2/(2*a)', 'Bremsweg, Reaktionszeit, Auto, stopping distance, braking', [['s', 's', 'Anhalteweg', 'm'], ['v', 'v', 'Geschwindigkeit', 'kmh', '50'], ['t', 't', 'Reaktionszeit', 's', '1', ZERO], ['a', 'a', 'Bremsverzögerung', 'mps2', '8']]),
    f('throw', 'Wurfweite', 's=\\frac{v^2\\sin2\\alpha}{g}', 's=v^2*sin(2*alpha)/g', 'schiefer Wurf, Ball, projectile, range', [['s', 's', 'Wurfweite', 'm'], ['v', 'v', 'Abwurftempo', 'mps', '20'], ['alpha', '\\alpha', 'Abwurfwinkel', 'deg', '45', ACUTE], G], { none: { alpha: 'So weit kommt der Wurf mit diesem Tempo nicht.' }, note: 'Ohne Luftwiderstand, Abwurf und Landung auf gleicher Höhe.' }),
    f('newton', 'Kraft und Beschleunigung', 'F=m\\,a', 'F=m*a', 'Newton, zweites Gesetz, force, acceleration', [['F', 'F', 'Kraft', 'N'], ['m', 'm', 'Masse', 'kg', '2'], ['a', 'a', 'Beschleunigung', 'mps2', '3']]),
    f('weight', 'Gewichtskraft', 'F=m\\,g', 'F=m*g', 'Gewicht, Schwerkraft, weight, gravity', [['F', 'F', 'Gewichtskraft', 'N'], ['m', 'm', 'Masse', 'kg', '70'], G]),
    f('friction', 'Reibung', 'F=\\mu\\,N', 'F=mu*N', 'Reibungskraft, Haftreibung, friction', [['F', 'F', 'Reibungskraft', 'N'], ['mu', '\\mu', 'Reibungszahl', '', '0.3'], ['N', 'N', 'Normalkraft', 'N', '100']]),
    f('hooke', 'Federkraft', 'F=D\\,s', 'F=D*s', 'Hooke, Feder, spring', [['F', 'F', 'Kraft', 'N'], ['D', 'D', 'Federkonstante', 'Npm', '50'], ['s', 's', 'Auslenkung', 'cm', '10']]),
    f('torque', 'Drehmoment', 'M=F\\,r', 'M=F*r', 'Schraube, Hebel, torque, wrench', [['M', 'M', 'Drehmoment', 'Nm'], ['F', 'F', 'Kraft', 'N', '20'], ['r', 'r', 'Hebelarm', 'cm', '50']]),
    f('lever', 'Hebelgesetz', 'F_1\\,r_1=F_2\\,r_2', 'F1*r1=F2*r2', 'Wippe, Hebel, lever, seesaw', [['F1', 'F_1', 'Erste Kraft', 'N'], ['r1', 'r_1', 'Erster Hebelarm', 'm', '2'], ['F2', 'F_2', 'Zweite Kraft', 'N', '100'], ['r2', 'r_2', 'Zweiter Hebelarm', 'm', '0.5']]),
    f('centripetal', 'Zentripetalkraft', 'F=\\frac{m\\,v^2}{r}', 'F=m*v^2/r', 'Kurve, Fliehkraft, Zentrifuge, centripetal, centrifugal', [['F', 'F', 'Kraft', 'N'], ['m', 'm', 'Masse', 'kg', '1000'], ['v', 'v', 'Geschwindigkeit', 'mps', '20'], ['r', 'r', 'Radius', 'm', '50']]),
    f('circular', 'Kreisbewegung', 'v=2\\pi r\\,f', 'v=2*pi*r*f', 'Drehzahl, Rad, Umfangsgeschwindigkeit, wheel, rotation', [['v', 'v', 'Geschwindigkeit', 'mps'], ['r', 'r', 'Radius', 'm', '0.5'], ['f', 'f', 'Drehzahl', 'Hz', '2']]),
    f('gravitation', 'Gravitation', 'F=G\\,\\frac{m_1m_2}{r^2}', 'F=_G*m1*m2/r^2', 'Newton, Planet, Mond, Schwerkraft, gravity', [['F', 'F', 'Anziehungskraft', 'N'], ['m1', 'm_1', 'Erste Masse', 'kg', '5.972e24'], ['m2', 'm_2', 'Zweite Masse', 'kg', '70'], ['r', 'r', 'Abstand der Mittelpunkte', 'km', '6371']]),
    f('momentum', 'Impuls', 'p=m\\,v', 'p=m*v', 'Stoß, momentum', [['p', 'p', 'Impuls', 'kgmps'], ['m', 'm', 'Masse', 'kg', '2'], ['v', 'v', 'Geschwindigkeit', 'mps', '5']]),
    f('density', 'Dichte', '\\rho=\\frac{m}{V}', 'rho=m/V', 'Material, spezifisches Gewicht, density', [['rho', '\\rho', 'Dichte', 'gcm3'], ['m', 'm', 'Masse', 'kg', '2.7'], ['V', 'V', 'Volumen', 'l', '1']]),
    f('pressure', 'Druck', 'p=\\frac{F}{A}', 'p=F/A', 'Kraft, Fläche, pressure', [['p', 'p', 'Druck', 'kPa'], ['F', 'F', 'Kraft', 'N', '100'], ['A', 'A', 'Fläche', 'cm2', '100']]),
    f('depth', 'Wasserdruck', 'p=\\rho\\,g\\,h', 'p=rho*g*h', 'Schweredruck, Tauchen, hydrostatisch, water pressure, depth, diving', [['p', 'p', 'Druck', 'kPa'], ['rho', '\\rho', 'Dichte', 'gcm3', '1'], ['h', 'h', 'Tiefe', 'm', '10'], G], { note: 'Der Luftdruck an der Oberfläche kommt noch dazu.' }),
    f('buoyancy', 'Auftrieb', 'F=\\rho\\,V\\,g', 'F=rho*V*g', 'Archimedes, Schwimmen, Schiff, buoyancy', [['F', 'F', 'Auftriebskraft', 'N'], ['rho', '\\rho', 'Dichte der Flüssigkeit', 'gcm3', '1'], ['V', 'V', 'Verdrängtes Volumen', 'l', '2'], G]),
  ]),
  ...group('energy', [
    f('work', 'Arbeit', 'W=F\\,s', 'W=F*s', 'Kraft mal Weg, work', [['W', 'W', 'Arbeit', 'J'], ['F', 'F', 'Kraft', 'N', '10'], ['s', 's', 'Zurückgelegter Weg', 'm', '5']]),
    f('potential', 'Lageenergie', 'E=m\\,g\\,h', 'E=m*g*h', 'potentielle Energie, Höhenenergie, Hubarbeit, potential energy', [['E', 'E', 'Energie', 'J'], ['m', 'm', 'Masse', 'kg', '2'], ['h', 'h', 'Höhe', 'm', '10'], G]),
    f('kinetic', 'Bewegungsenergie', 'E=\\frac{1}{2}m\\,v^2', 'E=1/2*m*v^2', 'kinetische Energie, kinetic energy', [['E', 'E', 'Energie', 'kJ'], ['m', 'm', 'Masse', 'kg', '1000'], ['v', 'v', 'Geschwindigkeit', 'mps', '10']]),
    f('spring', 'Spannenergie', 'E=\\frac{1}{2}D\\,s^2', 'E=1/2*D*s^2', 'Feder, spring energy', [['E', 'E', 'Energie', 'J'], ['D', 'D', 'Federkonstante', 'Npm', '200'], ['s', 's', 'Auslenkung', 'cm', '10']]),
    f('power', 'Leistung', 'P=\\frac{W}{t}', 'P=W/t', 'Watt, Arbeit pro Zeit, power', [['P', 'P', 'Leistung', 'W'], ['W', 'W', 'Arbeit', 'J', '1000'], ['t', 't', 'Zeit', 's', '20']]),
    f('efficiency', 'Wirkungsgrad', '\\eta=\\frac{E_2}{E_1}', 'eta=E2/E1', 'Verlust, Nutzen, efficiency', [['eta', '\\eta', 'Wirkungsgrad', 'pct', '', '(0,1]'], ['E2', 'E_2', 'Genutzte Energie', 'J', '80'], ['E1', 'E_1', 'Aufgewendete Energie', 'J', '100']]),
    f('einstein', 'Masse und Energie', 'E=m\\,c^2', 'E=m*_c^2', 'Einstein, Relativitätstheorie, Kernenergie, relativity', [['E', 'E', 'Energie', 'J'], ['m', 'm', 'Masse', 'g', '1']]),
  ]),
  ...group('electric', [
    f('ohm', 'Ohmsches Gesetz', 'U=R\\,I', 'U=R*I', 'URI, Ohm, Widerstand, voltage, resistance, current', [['U', 'U', 'Spannung', 'V'], ['R', 'R', 'Widerstand', 'Ohm', '100'], ['I', 'I', 'Stromstärke', 'A', '0.05']]),
    f('electricpower', 'Elektrische Leistung', 'P=U\\,I', 'P=U*I', 'Watt, Steckdose, power, wattage', [['P', 'P', 'Leistung', 'W'], ['U', 'U', 'Spannung', 'V', '230'], ['I', 'I', 'Stromstärke', 'A', '2']]),
    f('heatpower', 'Leistung am Widerstand', 'P=I^2R', 'P=I^2*R', 'Verlustleistung, Joulesche Wärme, power loss', [['P', 'P', 'Leistung', 'W'], ['I', 'I', 'Stromstärke', 'A', '2'], ['R', 'R', 'Widerstand', 'Ohm', '10']]),
    f('voltagepower', 'Leistung aus der Spannung', 'P=\\frac{U^2}{R}', 'P=U^2/R', 'Heizung, power, voltage', [['P', 'P', 'Leistung', 'W'], ['U', 'U', 'Spannung', 'V', '12'], ['R', 'R', 'Widerstand', 'Ohm', '6']]),
    f('series', 'Reihenschaltung', 'R=R_1+R_2', 'R=R1+R2', 'Widerstand, hintereinander, series circuit, resistor', [['R', 'R', 'Gesamtwiderstand', 'Ohm'], ['R1', 'R_1', 'Erster Widerstand', 'Ohm', '100'], ['R2', 'R_2', 'Zweiter Widerstand', 'Ohm', '220']]),
    f('parallel', 'Parallelschaltung', '\\frac{1}{R}=\\frac{1}{R_1}+\\frac{1}{R_2}', '1/R=1/R1+1/R2', 'Widerstand, nebeneinander, parallel circuit, resistor', [['R', 'R', 'Gesamtwiderstand', 'Ohm'], ['R1', 'R_1', 'Erster Widerstand', 'Ohm', '60'], ['R2', 'R_2', 'Zweiter Widerstand', 'Ohm', '30']],
      { where: [['R1-R', 'Der Gesamtwiderstand ist immer kleiner als jeder einzelne.'], ['R2-R', 'Der Gesamtwiderstand ist immer kleiner als jeder einzelne.']] }),
    f('divider', 'Spannungsteiler', 'U_2=U\\,\\frac{R_2}{R_1+R_2}', 'U2*(R1+R2)=U*R2', 'Spannung teilen, voltage divider', [['U2', 'U_2', 'Spannung an R₂', 'V'], ['U', 'U', 'Gesamtspannung', 'V', '12'], ['R1', 'R_1', 'Erster Widerstand', 'Ohm', '100'], ['R2', 'R_2', 'Zweiter Widerstand', 'Ohm', '200']], { where: [['U-U2', 'Die Teilspannung ist kleiner als die Gesamtspannung.']] }),
    f('led', 'Vorwiderstand einer LED', 'R=\\frac{U-U_F}{I}', 'R*I=U-UF', 'Leuchtdiode, Arduino, LED resistor', [['R', 'R', 'Vorwiderstand', 'Ohm'], ['U', 'U', 'Spannung der Quelle', 'V', '5'], ['UF', 'U_F', 'Spannung der LED', 'V', '2'], ['I', 'I', 'Stromstärke', 'mA', '20']], { where: [['U-UF', 'Die Quelle muss mehr Spannung liefern, als die LED braucht.']] }),
    f('charge', 'Ladung', 'Q=I\\,t', 'Q=I*t', 'Akku, Batterie, Ladezeit, charge, battery', [['Q', 'Q', 'Ladung', 'Ah'], ['I', 'I', 'Stromstärke', 'A', '0.5'], ['t', 't', 'Zeit', 'h', '2']]),
    f('wire', 'Widerstand eines Drahts', 'R=\\rho\\,\\frac{l}{A}', 'R=rho*l/A', 'Kabel, Leitung, Querschnitt, Kupfer, wire, cable', [['R', 'R', 'Widerstand', 'Ohm'], ['rho', '\\rho', 'Spezifischer Widerstand', 'ohmmm', '0.0178'], ['l', 'l', 'Leiterlänge', 'm', '10'], ['A', 'A', 'Querschnitt', 'mm2', '1.5']], { note: 'Kupfer hat etwa 0,0178 Ω·mm²/m. Bei einem Kabel zählen Hin- und Rückleiter.' }),
    f('capacitor', 'Kondensator', 'Q=C\\,U', 'Q=C*U', 'Kapazität, Ladung, capacitor, capacitance', [['Q', 'Q', 'Ladung', 'mC'], ['C', 'C', 'Kapazität', 'uF', '100'], ['U', 'U', 'Spannung', 'V', '12']]),
    f('capacitorenergy', 'Energie im Kondensator', 'E=\\frac{1}{2}C\\,U^2', 'E=1/2*C*U^2', 'Kapazität, capacitor energy', [['E', 'E', 'Energie', 'J'], ['C', 'C', 'Kapazität', 'uF', '1000'], ['U', 'U', 'Spannung', 'V', '10']]),
    f('capacitorseries', 'Kondensatoren in Reihe', '\\frac{1}{C}=\\frac{1}{C_1}+\\frac{1}{C_2}', '1/C=1/C1+1/C2', 'Kapazität, Reihenschaltung, capacitors in series', [['C', 'C', 'Gesamtkapazität', 'uF'], ['C1', 'C_1', 'Erste Kapazität', 'uF', '3'], ['C2', 'C_2', 'Zweite Kapazität', 'uF', '6']],
      { where: [['C1-C', 'Die Gesamtkapazität ist hier kleiner als jede einzelne.'], ['C2-C', 'Die Gesamtkapazität ist hier kleiner als jede einzelne.']], note: 'Nebeneinander geschaltet zählt man die Kapazitäten einfach zusammen.' }),
    f('rc', 'Zeitkonstante', '\\tau=R\\,C', 'tau=R*C', 'RC-Glied, Kondensator laden, time constant', [['tau', '\\tau', 'Zeitkonstante', 's'], ['R', 'R', 'Widerstand', 'kOhm', '10'], ['C', 'C', 'Kapazität', 'uF', '100']], { note: 'Nach dieser Zeit ist der Kondensator zu 63 % geladen.' }),
    f('coulomb', 'Coulombsches Gesetz', 'F=\\frac{1}{4\\pi\\varepsilon_0}\\,\\frac{q_1q_2}{r^2}', 'F=q1*q2/(4*pi*_eps0*r^2)', 'elektrische Kraft, Ladung, Coulomb, electric force', [['F', 'F', 'Kraft', 'mN'], ['q1', 'q_1', 'Erste Ladung', 'uC', '1'], ['q2', 'q_2', 'Zweite Ladung', 'uC', '1'], ['r', 'r', 'Abstand', 'm', '1']]),
  ]),
  ...group('heat', [
    f('heat', 'Erwärmen', 'Q=m\\,c\\,\\Delta T', 'Q=m*c*dT', 'Wärmemenge, Wasser kochen, Wärmekapazität, heat, boil water', [['Q', 'Q', 'Wärme', 'kJ'], ['m', 'm', 'Masse', 'kg', '1'], ['c', 'c', 'Wärmekapazität', 'kJkgK', '4.19'], ['dT', '\\Delta T', 'Temperaturunterschied', 'dK', '80']], { note: 'Wasser hat etwa 4,19 kJ/(kg·K).' }),
    f('mixing', 'Mischtemperatur', 'T=\\frac{m_1T_1+m_2T_2}{m_1+m_2}', 'T*(m1+m2)=m1*T1+m2*T2', 'Wasser mischen, Badewanne, mixing temperature', [['T', 'T', 'Mischtemperatur', 'degC'], ['m1', 'm_1', 'Erste Masse', 'kg', '2'], ['T1', 'T_1', 'Erste Temperatur', 'degC', '80'], ['m2', 'm_2', 'Zweite Masse', 'kg', '1'], ['T2', 'T_2', 'Zweite Temperatur', 'degC', '20']], { note: 'Gilt, wenn man denselben Stoff mischt.' }),
    f('melting', 'Schmelzen und Verdampfen', 'Q=m\\,L', 'Q=m*L', 'Schmelzwärme, Eis, latent heat, ice', [['Q', 'Q', 'Wärme', 'kJ'], ['m', 'm', 'Masse', 'kg', '1'], ['L', 'L', 'Umwandlungswärme', 'kJkg', '334']], { note: 'Eis schmelzen: 334 kJ/kg, Wasser verdampfen: 2257 kJ/kg.' }),
    f('gas', 'Ideales Gas', 'p\\,V=n\\,R\\,T', 'p*V=n*_R*T', 'Gasgesetz, Zustandsgleichung, ideal gas', [['p', 'p', 'Druck', 'hPa'], ['V', 'V', 'Volumen', 'l', '22.414'], ['n', 'n', 'Stoffmenge', 'mol', '1'], ['T', 'T', 'Temperatur', 'degC', '0']]),
    f('gaschange', 'Zustandsänderung', '\\frac{p_1V_1}{T_1}=\\frac{p_2V_2}{T_2}', 'p2*V2/T2=p1*V1/T1', 'Gas, Boyle, Mariotte, Gay-Lussac, combined gas law', [['p2', 'p_2', 'Druck nachher', 'bar'], ['V2', 'V_2', 'Volumen nachher', 'l', '1'], ['T2', 'T_2', 'Temperatur nachher', 'degC', '80'], ['p1', 'p_1', 'Druck vorher', 'bar', '1'], ['V1', 'V_1', 'Volumen vorher', 'l', '2'], ['T1', 'T_1', 'Temperatur vorher', 'degC', '20']], { note: 'Druck gegenüber dem Vakuum, nicht der Überdruck am Manometer.' }),
    f('expansion', 'Wärmeausdehnung', '\\Delta l=\\alpha\\,l\\,\\Delta T', 'dl=alpha*l*dT', 'Brücke, Schiene, Stahl, thermal expansion', [['dl', '\\Delta l', 'Längenänderung', 'mm'], ['alpha', '\\alpha', 'Ausdehnungskoeffizient', 'ppmK', '12'], ['l', 'l', 'Länge', 'm', '10'], ['dT', '\\Delta T', 'Temperaturunterschied', 'dK', '30']], { note: 'Stahl und Beton: etwa 12, Aluminium: etwa 23.' }),
    f('conduction', 'Wärmeleitung', 'P=\\lambda\\,A\\,\\frac{\\Delta T}{d}', 'P=lam*A*dT/d', 'Dämmung, Wand, Isolierung, insulation, conduction', [['P', 'P', 'Wärmestrom', 'W'], ['lam', '\\lambda', 'Wärmeleitfähigkeit', 'WmK', '0.04'], ['A', 'A', 'Fläche', 'm2', '10'], ['dT', '\\Delta T', 'Temperaturunterschied', 'dK', '20'], ['d', 'd', 'Dicke', 'cm', '20']]),
    f('wien', 'Farbe eines glühenden Körpers', '\\lambda=\\frac{b}{T}', 'lam=_b/T', 'Wien, Verschiebungsgesetz, Sonne, Stern, black body, star', [['lam', '\\lambda', 'Stärkste Wellenlänge', 'nm'], ['T', 'T', 'Temperatur', 'K', '5778']]),
  ]),
  ...group('waves', [
    f('wave', 'Wellengeschwindigkeit', 'v=\\lambda\\,f', 'v=lam*f', 'Welle, Schall, Funk, wave speed, sound', [['v', 'v', 'Ausbreitungsgeschwindigkeit', 'mps'], ['lam', '\\lambda', 'Wellenlänge', 'm', '0.5'], ['f', 'f', 'Frequenz', 'Hz', '680']]),
    f('period', 'Schwingungsdauer', 'T=\\frac{1}{f}', 'T=1/f', 'Periode, Frequenz, period, frequency', [['T', 'T', 'Schwingungsdauer', 'ms'], ['f', 'f', 'Frequenz', 'Hz', '50']]),
    f('pendulum', 'Pendel', 'T=2\\pi\\sqrt{\\frac{l}{g}}', 'T=2*pi*sqrt(l/g)', 'Fadenpendel, Uhr, Schaukel, pendulum, swing', [['T', 'T', 'Schwingungsdauer', 's'], ['l', 'l', 'Pendellänge', 'm', '1'], G]),
    f('oscillator', 'Federpendel', 'T=2\\pi\\sqrt{\\frac{m}{D}}', 'T=2*pi*sqrt(m/D)', 'Feder, Schwingung, spring, oscillator', [['T', 'T', 'Schwingungsdauer', 's'], ['m', 'm', 'Masse', 'kg', '0.5'], ['D', 'D', 'Federkonstante', 'Npm', '50']]),
    f('lens', 'Linsengleichung', '\\frac{1}{f}=\\frac{1}{g}+\\frac{1}{b}', '1/f=1/g+1/b', 'Linse, Lupe, Kamera, Optik, lens, focal length, optics', [['f', 'f', 'Brennweite', 'cm'], ['g', 'g', 'Gegenstandsweite', 'cm', '30'], ['b', 'b', 'Bildweite', 'cm', '60', ANY]], { none: { b: 'Der Gegenstand steht genau im Brennpunkt, es entsteht kein Bild.' }, note: 'Eine negative Bildweite heißt: Das Bild ist nur scheinbar da, wie bei einer Lupe.' }),
    f('image', 'Abbildungsmaßstab', '\\frac{B}{G}=\\frac{b}{g}', 'B/G=b/g', 'Vergrößerung, Bildgröße, Optik, magnification', [['B', 'B', 'Bildgröße', 'cm'], ['G', 'G', 'Gegenstandsgröße', 'cm', '2'], ['b', 'b', 'Bildweite', 'cm', '60'], ['g', 'g', 'Gegenstandsweite', 'cm', '30']]),
    f('refraction', 'Brechungsgesetz', 'n_1\\sin\\alpha=n_2\\sin\\beta', 'n1*sin(alpha)=n2*sin(beta)', 'Snellius, Licht, Glas, Wasser, Totalreflexion, Snell, refraction', [['beta', '\\beta', 'Austrittswinkel', 'deg', '', ACUTE], ['n1', 'n_1', 'Erste Brechzahl', '', '1'], ['alpha', '\\alpha', 'Einfallswinkel', 'deg', '30', ACUTE], ['n2', 'n_2', 'Zweite Brechzahl', '', '1.5']],
      { none: { alpha: 'Diesen Austrittswinkel gibt es bei diesen Stoffen nicht.', beta: 'Das Licht tritt nicht aus, es wird ganz zurückgeworfen (Totalreflexion).' }, note: 'Brechzahlen: Luft 1, Wasser 1,33, Glas etwa 1,5.' }),
    f('photon', 'Energie eines Photons', 'E=\\frac{h\\,c}{\\lambda}', 'E=_h*_c/lam', 'Licht, Planck, Quant, photon energy, light', [['E', 'E', 'Energie', 'eV'], ['lam', '\\lambda', 'Wellenlänge', 'nm', '500']]),
    f('loudness', 'Schallpegel', 'L=10\\,\\log\\frac{I}{I_0}', 'I/10^(-12)=10^(L/10)', 'Lautstärke, Dezibel, Lärm, loudness, decibel, noise', [['L', 'L', 'Schallpegel', 'dB', '', ANY], ['I', 'I', 'Schallintensität', 'Wm2', '1e-6']], { note: 'I₀ ist die Hörschwelle, 10⁻¹² W/m².' }),
    f('doppler', 'Doppler-Effekt', 'f\'=f\\,\\frac{v}{v-u}', 'f2*(v-u)=f*v', 'Martinshorn, Krankenwagen, Schall, siren, ambulance', [['f2', 'f\'', 'Gehörte Frequenz', 'Hz'], ['f', 'f', 'Gesendete Frequenz', 'Hz', '440'], ['u', 'u', 'Tempo der Quelle', 'mps', '30', ANY], ['v', 'v', 'Schallgeschwindigkeit', 'mps', '343']], { where: [['v-u', 'Die Quelle muss langsamer sein als der Schall.']], note: 'Die Quelle kommt näher. Entfernt sie sich, ist ihr Tempo negativ.' }),
  ]),
  ...group('chemistry', [
    f('moles', 'Stoffmenge', 'n=\\frac{m}{M}', 'n=m/M', 'Mol, molare Masse, mole, molar mass', [['n', 'n', 'Stoffmenge', 'mol'], ['m', 'm', 'Masse', 'g', '36.03'], ['M', 'M', 'Molare Masse', 'gmol', '18.015']]),
    f('gasvolume', 'Volumen eines Gases', 'V=n\\,V_{\\mathrm{m}}', 'V=n*_Vm', 'Molvolumen, Mol, gas volume, molar volume', [['V', 'V', 'Volumen', 'l'], ['n', 'n', 'Stoffmenge', 'mol', '2']], { note: 'Bei 0 °C und 101325 Pa.' }),
    f('particles', 'Teilchenzahl', 'N=n\\,N_{\\mathrm{A}}', 'N=n*_NA', 'Avogadro, Moleküle, Atome, number of particles', [['N', 'N', 'Teilchenzahl'], ['n', 'n', 'Stoffmenge', 'mol', '1']]),
    f('concentration', 'Konzentration', 'c=\\frac{n}{V}', 'c=n/V', 'Molarität, Lösung, concentration, molarity', [['c', 'c', 'Konzentration', 'molL'], ['n', 'n', 'Stoffmenge', 'mol', '0.5'], ['V', 'V', 'Volumen', 'l', '2']]),
    f('solution', 'Lösung ansetzen', 'm=c\\,V\\,M', 'm=c*V*M', 'einwiegen, Labor, Salz, prepare solution, lab', [['m', 'm', 'Einwaage', 'g'], ['c', 'c', 'Konzentration', 'molL', '0.1'], ['V', 'V', 'Volumen', 'l', '0.5'], ['M', 'M', 'Molare Masse', 'gmol', '58.44']]),
    f('dilution', 'Verdünnung', 'c_1V_1=c_2V_2', 'c1*V1=c2*V2', 'verdünnen, Stammlösung, dilution, stock', [['V1', 'V_1', 'Volumen der Stammlösung', 'ml'], ['c1', 'c_1', 'Konzentration vorher', 'molL', '12'], ['c2', 'c_2', 'Konzentration nachher', 'molL', '1'], ['V2', 'V_2', 'Fertiges Volumen', 'ml', '600']], { where: [['c1-c2', 'Verdünnen macht die Lösung schwächer, nicht stärker.'], ['V2-V1', 'Verdünnen macht die Lösung schwächer, nicht stärker.']] }),
    f('ph', 'pH-Wert', '\\mathrm{pH}=-\\log c(\\mathrm{H^+})', 'c/1000=10^(-pH)', 'pH, Säure, Base, sauer, acid', [['pH', '\\mathrm{pH}', 'pH-Wert', '', '', ANY], ['c', 'c', 'Konzentration der H⁺-Ionen', 'molL', '0.001']]),
    f('massfraction', 'Massenanteil', 'w=\\frac{m_1}{m}', 'w=m1/m', 'Prozent, Salzlösung, mass fraction', [['w', 'w', 'Massenanteil', 'pct', '', PART], ['m1', 'm_1', 'Gelöster Stoff', 'g', '5'], ['m', 'm', 'Ganze Lösung', 'g', '100']], { where: [['m-m1', 'Der gelöste Stoff ist nur ein Teil der Lösung.']] }),
    f('blend', 'Lösungen mischen', 'w=\\frac{m_1w_1+m_2w_2}{m_1+m_2}', 'w*(m1+m2)=m1*w1+m2*w2', 'Mischungskreuz, Alkohol, mixture, blend', [['w', 'w', 'Anteil der Mischung', 'pct', '', PART], ['m1', 'm_1', 'Erste Masse', 'g', '100'], ['w1', 'w_1', 'Erster Anteil', 'pct', '10', PART], ['m2', 'm_2', 'Zweite Masse', 'g', '50'], ['w2', 'w_2', 'Zweiter Anteil', 'pct', '40', PART]]),
  ]),
  ...group('data', [
    f('download', 'Übertragungszeit', 't=\\frac{D}{r}', 't=D/r', 'Download, Upload, Internet, WLAN, Datenrate, bandwidth', [['t', 't', 'Zeit', 's'], ['D', 'D', 'Datenmenge', 'MB', '700'], ['r', 'r', 'Datenrate', 'Mbits', '50']], { note: '1 Byte sind 8 Bit: Mbit/s und MB/s sind nicht dasselbe.' }),
    f('picture', 'Bildgröße', 'D=w\\cdot h\\cdot b', 'D=w*h*b', 'Pixel, Foto, Speicher, Farbtiefe, Auflösung, image size, resolution', [['D', 'D', 'Datenmenge', 'MB'], ['w', 'w', 'Pixel in der Breite', '', '1920', undefined, 'whole'], ['h', 'h', 'Pixel in der Höhe', '', '1080', undefined, 'whole'], ['b', 'b', 'Farbtiefe pro Pixel', 'bit', '24']], { note: 'Ohne Komprimierung.' }),
    f('audio', 'Tonaufnahme', 'D=f\\cdot b\\cdot k\\cdot t', 'D=f*b*k*t', 'Audio, WAV, Musik, Abtastrate, audio size, sample rate', [['D', 'D', 'Datenmenge', 'MB'], ['f', 'f', 'Abtastrate', 'kHz', '44.1'], ['b', 'b', 'Bittiefe', 'bit', '16'], ['k', 'k', 'Kanäle', '', '2', undefined, 'whole'], ['t', 't', 'Zeit', 'min', '1']], { note: 'Ohne Komprimierung.' }),
    f('states', 'Bits für Zustände', 'N=2^b', 'N=2^b', 'Binär, Kombinationen, Farben, bits, states, binary', [['N', 'N', 'Zustände', '', '', '[1,inf)', 'whole'], ['b', 'b', 'Bits', '', '8', ZERO, 'whole']]),
    f('ppi', 'Pixeldichte', 'P=\\frac{\\sqrt{w^2+h^2}}{d}', '(P*d)^2=w^2+h^2', 'PPI, Bildschirm, Monitor, Handy, screen, display, resolution', [['P', 'P', 'Pixeldichte', 'ppi'], ['w', 'w', 'Pixel in der Breite', '', '1920', undefined, 'whole'], ['h', 'h', 'Pixel in der Höhe', '', '1080', undefined, 'whole'], ['d', 'd', 'Bildschirmdiagonale', 'in', '15.6']]),
  ]),
];
export const formula = (id: string | null): Formula | undefined => FORMULAS.find((x) => x.id === id);

/** Zu diesen gehört eine Skizze. */
export const SKETCHED = [
  'circle', 'circumference', 'sector', 'arc', 'ring', 'ellipse', 'rectangle', 'perimeter', 'trianglearea', 'trapezoid', 'polygon', 'cube', 'cuboid', 'cuboidsurface', 'diagonal', 'cylinder', 'cylindersurface',
  'cone', 'conesurface', 'sphere', 'spheresurface', 'pyramid', 'torus', 'pythagoras', 'sine', 'cosine', 'heron', 'sas', 'anglesum', 'rightsin', 'rightcos', 'righttan',
] as const;
export type Sketched = (typeof SKETCHED)[number];
export const GEOMETRY: ReadonlySet<string> = new Set(SKETCHED);

/* Rechnen */

/** Werte in Grundeinheiten. */
export type Known = Record<string, number>;
const CONSTANT_VALUES: Known = Object.fromEntries(CONSTANTS.map((c) => [`_${c.id}`, Number(c.value)]));
export const presetText = (q: Quantity): string => CONSTANTS.find((c) => c.id === q.preset)?.value ?? '';
export const example = (f: Formula): Known => Object.fromEntries(f.quantities.slice(1).map((q) => [q.id, toBase(Number(q.example), q.unit)]));

const children = (e: Expr): Expr[] => ('a' in e ? e.a : e.t === 'div' ? [e.n, e.d] : e.t === 'pow' ? [e.b, e.e] : e.t === 'root' ? [e.x, e.n] : 'x' in e ? [e.x] : []);
const count = (e: Expr, id: string): number => (e.t === 'sym' ? Number(e.n === id) : children(e).reduce((s, x) => s + count(x, id), 0));
const symbols = (e: Expr): string[] => (e.t === 'sym' ? [e.n] : children(e).flatMap(symbols));

/** NaN steht für: jede Zahl passt. */
const EVERY = [NaN];
const inside = (y: number) => (Math.abs(y) > 1 && Math.abs(y) < 1 + 1e-12 ? Math.sign(y) : y);
/** Kommt die Unbekannte nur einmal vor, lässt sich die Rechnung Schritt für Schritt umkehren: Für welche x ist e = y? */
function undo(e: Expr, y: number, id: string, at: Known): number[] {
  const has = (x: Expr) => count(x, id) > 0;
  const val = (x: Expr) => evalFast(x, NOTHING, 'rad', at);
  const rest = (list: Expr[], join: (a: number, b: number) => number, start: number) => list.filter((x) => !has(x)).map(val).reduce(join, start);
  switch (e.t) {
    case 'sym': return [y];
    case 'neg': return undo(e.x, -y, id, at);
    case 'add': return undo(e.a.find(has)!, y - rest(e.a, (a, b) => a + b, 0), id, at);
    case 'mul': {
      const r = rest(e.a, (a, b) => a * b, 1);
      return r ? undo(e.a.find(has)!, y / r, id, at) : y ? [] : EVERY;
    }
    case 'div': {
      if (has(e.n)) return undo(e.n, y * val(e.d), id, at);
      const n = val(e.n);
      return y && n ? undo(e.d, n / y, id, at) : y || n ? [] : EVERY;
    }
    case 'pow': {
      if (has(e.e)) { const b = val(e.b); return b > 0 && y > 0 && b !== 1 ? undo(e.e, Math.log(y) / Math.log(b), id, at) : []; }
      const n = val(e.e);
      if (n === 0) return y === 1 ? EVERY : [];
      if (y === 0 && n < 0) return [];
      if (Number.isInteger(n) && n % 2) return undo(e.b, Math.sign(y) * Math.abs(y) ** (1 / n), id, at);
      const r = y ** (1 / n);
      return y < 0 ? [] : (Number.isInteger(n) ? [r, -r] : [r]).flatMap((x) => undo(e.b, x, id, at));
    }
    case 'root': return y < 0 ? [] : undo(e.x, y ** val(e.n), id, at);
    case 'fn': {
      const s = inside(y);
      const x = { sin: [Math.asin(s), Math.PI - Math.asin(s)], cos: [Math.acos(s), -Math.acos(s)], tan: [Math.atan(y), Math.atan(y) + Math.PI] }[e.n as string];
      return x?.filter(Number.isFinite).flatMap((v) => undo(e.a[0]!, v, id, at)) ?? [];
    }
    default: return [];
  }
}

/** Vorfaktoren zu x⁰, x¹, … oder null, wenn der Term kein Polynom ist. */
function polynomial(e: Expr, id: string, at: Known): number[] | null {
  const go = (x: Expr) => polynomial(x, id, at);
  const times = (a: number[], b: number[]) => a.reduce<number[]>((s, x, i) => { b.forEach((y, k) => (s[i + k] = (s[i + k] ?? 0) + x * y)); return s; }, []);
  if (!count(e, id)) return [evalFast(e, NOTHING, 'rad', at)];
  switch (e.t) {
    case 'sym': return [0, 1];
    case 'neg': return go(e.x)?.map((c) => -c) ?? null;
    case 'add': case 'mul': {
      const all = e.a.map(go);
      if (all.some((p) => !p)) return null;
      return (all as number[][]).reduce(e.t === 'mul' ? times : (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0)));
    }
    case 'div': { const d = go(e.d); return d?.length === 1 ? go(e.n)?.map((c) => c / d[0]!) ?? null : null; }
    case 'pow': {
      const n = count(e.e, id) ? NaN : evalFast(e.e, NOTHING, 'rad', at);
      const b = go(e.b);
      return b && Number.isInteger(n) && n > 0 && n <= 4 ? Array.from({ length: n }, () => b).reduce(times) : null;
    }
    default: return null;
  }
}
/** Nullstellen bis Grad 2 und von ax⁴ + bx² + c; null bei allem anderen. */
function roots(p: number[]): number[] | null {
  const size = Math.max(...p.map(Math.abs));
  let n = p.length - 1;
  while (n >= 0 && Math.abs(p[n]!) <= size * 1e-15) n--;
  if (n < 0) return EVERY;
  if (n === 0) return [];
  const [c, b, a] = p as [number, number, number];
  if (n === 1) return [-c / b];
  if (n === 2) {
    const d = b * b - 4 * a * c;
    const near = Math.abs(d) <= 1e-14 * (b * b + Math.abs(4 * a * c));
    if (d < 0 && !near) return [];
    // Die Form ohne Auslöschung bei kleinen Lösungen.
    const q = -(b + (b < 0 ? -1 : 1) * Math.sqrt(near ? 0 : d)) / 2;
    return q ? [q / a, c / q] : [0];
  }
  if (n === 4 && !p[1] && !p[3]) return roots([c, a, p[4]!])!.filter((x) => x >= 0).flatMap((x) => [Math.sqrt(x), -Math.sqrt(x)]);
  return null;
}
/** Sucht Vorzeichenwechsel auf einem Raster aus Zehnerpotenzen und halbiert dann. */
function search(g: (x: number) => number, { lo, hi }: Range): number[] {
  const size = Array.from({ length: 24 * 16 + 1 }, (_, i) => 10 ** (i / 16 - 12));
  const grid = [...size.map((x) => -x).reverse(), ...size, lo, hi].filter((x) => Number.isFinite(x) && x >= lo && x <= hi).sort((a, b) => a - b).map((x) => [x, g(x)] as const).filter(([, y]) => Number.isFinite(y));
  return grid.flatMap(([x, y], i) => {
    if (y === 0) return [x];
    const next = grid[i + 1];
    if (!next || Math.sign(y) * Math.sign(next[1]) >= 0) return [];
    let [a, b] = [x, next[0]];
    for (let k = 0; k < 200 && a !== b; k++) {
      const m = (a + b) / 2;
      if (m === a || m === b) break;
      if (Math.sign(g(m)) === Math.sign(y)) a = m; else b = m;
    }
    // An einer Polstelle wechselt auch das Vorzeichen, dort wird der Term aber riesig.
    return Math.abs(g(a)) <= Math.max(Math.abs(y), Math.abs(next[1])) ? [a] : [];
  });
}

export type Outcome =
  | { kind: 'solved'; values: number[] }
  /** Eine Angabe liegt außerhalb ihres Bereichs. */
  | { kind: 'range'; id: string }
  | { kind: 'where'; text: string }
  /** Rechnerisch kommt das heraus, es ergibt hier aber keinen Sinn. */
  | { kind: 'outside'; value: number }
  | { kind: 'any' }
  | { kind: 'none'; text?: string };

export const allowed = ({ range: { lo, hi, closed } }: Quantity, v: number) => (closed ? v >= lo * (lo > 0 ? 1 - 1e-12 : 1 + 1e-12) : v > lo) && v <= hi * (1 + 1e-12);
export const isWhole = (v: number) => Math.abs(v - Math.round(v)) <= 1e-9 * Math.max(1, Math.abs(v));

/** Rechnet die Größe `id` aus allen übrigen aus; alle Werte in Grundeinheiten. */
export function solve(f: Formula, id: string, known: Known): Outcome {
  const wanted = f.quantities.find((q) => q.id === id)!;
  const at: Known = { ...CONSTANT_VALUES, ...known };
  delete at[id];
  const bad = f.quantities.find((q) => q !== wanted && !(allowed(q, at[q.id]!) && (!q.whole || isWhole(at[q.id]!))));
  if (bad) return { kind: 'range', id: bad.id };
  const broken = (all: Known) => f.where.find((w) => symbols(w.expr).every((s) => s in all) && !(evalFast(w.expr, NOTHING, 'rad', all) > 0));
  const early = broken(at);
  if (early) return { kind: 'where', text: early.text };

  const [l, r] = f.sides;
  const g = (x: number) => { const all = { ...at, [id]: x }; return evalFast(l, NOTHING, 'rad', all) - evalFast(r, NOTHING, 'rad', all); };
  const [inLeft, inRight] = [count(l, id), count(r, id)];
  let found: number[] | null;
  if (inLeft + inRight === 1) found = undo(inLeft ? l : r, evalFast(inLeft ? r : l, NOTHING, 'rad', at), id, at);
  else {
    const p = polynomial({ t: 'add', a: [l, { t: 'neg', x: r }] }, id, at);
    found = (p && roots(p)) ?? search(g, wanted.range);
  }
  if (found === EVERY) return { kind: 'any' };
  const none: Outcome = f.none[id] ? { kind: 'none', text: f.none[id] } : { kind: 'none' };
  const real = found.filter(Number.isFinite).map((x) => x || 0).sort((a, b) => a - b).filter((x, i, all) => i === 0 || Math.abs(x - all[i - 1]!) > 1e-9 * Math.abs(x));
  if (!real.length) return none;
  const fits = real.filter((x) => allowed(wanted, x));
  if (!fits.length) return f.none[id] ? none : { kind: 'outside', value: real.at(-1)! };
  const values = fits.filter((x) => !broken({ ...at, [id]: x }));
  return values.length ? { kind: 'solved', values } : { kind: 'where', text: broken({ ...at, [id]: fits[0]! })!.text };
}

export type Check = { kind: 'fits'; exact: boolean } | { kind: 'differs'; id: string; value: number } | Exclude<Outcome, { kind: 'solved' }>;
/** Passen alle Werte zusammen? Es zählt auch, wenn eine Größe nur so gerundet ist, wie sie dasteht. */
export function check(f: Formula, all: Record<string, { text: string; unit: string; base: number }>): Check {
  const known = Object.fromEntries(Object.entries(all).map(([id, v]) => [id, v.base]));
  const outcomes = f.quantities.map((q) => ({ q, r: solve(f, q.id, known) }));
  const wrong = outcomes.map((o) => o.r).find((r) => r.kind === 'range');
  if (wrong?.kind === 'range') return wrong;
  let rounded = false;
  for (const { q, r } of outcomes) {
    const { text, unit: u, base } = all[q.id]!;
    if (r.kind === 'any') return { kind: 'fits', exact: true };
    if (r.kind !== 'solved') continue;
    const places = /^[+\-−]?\d*[.,](\d+)$/.exec(text.trim())?.[1]!.length;
    for (const v of r.values) {
      if (Math.abs(v - base) <= 1e-9 * Math.max(Math.abs(base), Math.abs(v))) return { kind: 'fits', exact: true };
      if (places && Math.abs(fromBase(v, u) - fromBase(base, u)) <= 0.5000001 * 10 ** -places) rounded = true;
    }
  }
  if (rounded) return { kind: 'fits', exact: false };
  const { q, r } = outcomes[0]!;
  return r.kind === 'solved' ? { kind: 'differs', id: q.id, value: r.values.reduce((a, b) => (Math.abs(b - known[q.id]!) < Math.abs(a - known[q.id]!) ? b : a)) } : r;
}

/** Anfrage an formulas.py nach der exakten Form. Mit gemessenen Konstanten gibt es keine. */
export const exactRequest = (f: Formula, id: string, values: Record<string, { expr: Expr; unit: string }>, u: string, env: Env, angle: Angle) => ({
  kind: 'formulas', sides: f.sides, find: id, shown: shownExpr({ t: 'sym', n: id }, u), env, angle,
  values: Object.fromEntries(Object.entries(values).filter(([k]) => k !== id).map(([k, v]) => [k, baseExpr(v.expr, v.unit)])),
});

/** Findet Formeln in beiden Sprachen, beste Treffer zuerst; ohne Suchwort alle. */
export function searchFormulas(query: string, english: Record<string, string>): Formula[] {
  if (!query.trim()) return FORMULAS;
  return FORMULAS.map((x) => {
    const g = FORMULA_GROUPS.find((y) => y.id === x.group)!.name;
    const both = (list: string[]) => list.flatMap((w) => [w, english[w] ?? '']).filter(Boolean);
    const name = matchRank(query, [], both([x.name]), both([g, ...x.quantities.map((q) => q.name)]));
    const word = matchRank(query, [], x.words.split(', '), []);
    // Bei gleich gutem Treffer geht der Name vor den Suchwörtern.
    return { x, rank: name === null && word === null ? null : Math.min(name ?? Infinity, (word ?? Infinity) + 0.5) };
  }).filter((r) => r.rank !== null).sort((a, b) => a.rank! - b.rank!).map((r) => r.x);
}
