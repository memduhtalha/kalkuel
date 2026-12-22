import type { Expr, Unit as UnitExpr } from './ast';
import type { Env } from './fast';
import { type Group, GROUPS, MORE_GROUPS, type Unit } from './units';

/** Größenart nach m, kg, s, A, K, mol, bit, rad und der Faktor von der Grundeinheit der Gruppe zu SI. */
const SI: Record<string, [dim: number[], scale: string]> = {
  length: [[1], '1'], area: [[2], '1'], volume: [[3], '0.001'], mass: [[0, 1], '1'], time: [[0, 0, 1], '1'], speed: [[1, 0, -1], '1'],
  temperature: [[0, 0, 0, 0, 1], '1'], pressure: [[-1, 1, -2], '1'], energy: [[2, 1, -2], '1'], power: [[2, 1, -3], '1'], force: [[1, 1, -2], '1'],
  angle: [[0, 0, 0, 0, 0, 0, 0, 1], '2*pi'], data: [[0, 0, 0, 0, 0, 0, 1], '1'], consumption: [[2], '0.00000001'], frequency: [[0, 0, -1], '1'], charge: [[0, 0, 1, 1], '1'],
  current: [[0, 0, 0, 1], '1'], voltage: [[2, 1, -3, -1], '1'], resistance: [[2, 1, -3, -2], '1'], capacitance: [[-2, -1, 4, 2], '1'], inductance: [[2, 1, -2, -2], '1'],
  flux: [[0, 1, -2, -1], '1'], amount: [[0, 0, 0, 0, 0, 1], '1'],
};
/** Name in der Rechnung, wo das Zeichen der Einheit doppelt vorkommt, Lücken hat oder schon etwas anderes heißt. */
const NAMES: Record<string, string> = {
  are: 'ar', wk: 'Wo', galUS: 'gal', qtUS: 'qt', ptUS: 'pt', flozUS: 'floz', galUK: 'UKgal', ptUK: 'UKpt', flozUK: 'UKfloz', tonUS: 'ton', tonUK: 'UKton', ozt: 'ozt',
  pfd: 'Pfd', ztr: 'Ztr', kcalIT: 'kcalIT', rpm: 'rpm', l100: 'l/100km', mpgUS: 'mpg', mpgUK: 'UKmpg', arcmin: 'arcmin', arcsec: 'arcsec', mil6400: 'Strich',
};
const ALIAS: Record<string, string> = { L: 'l', nmi: 'sm', au: 'AE', wk: 'Wo', kgf: 'kp', kt: 'kn', lbs: 'lb' };
/** e ist schon die Eulersche Zahl. */
const LEFT_OUT = new Set(['e']);
let groups: Group[] | undefined;
// units.ts lädt parse.ts und umgekehrt, deshalb entstehen die Tabellen erst beim ersten Zugriff.
export const unitGroups = (): Group[] => (groups ??= [...GROUPS, ...MORE_GROUPS].map((g) => ({ ...g, units: g.units.filter((u) => !LEFT_OUT.has(u.id)) })));

const pad = (d: number[]) => Array.from({ length: 8 }, (_, i) => d[i] ?? 0);
/** Kehrwert eines Faktors aus Zahlen mit * und /. */
const flip = (f: string) => `1/${f.replace(/[*/]/g, (c) => (c === '*' ? '/' : '*'))}`;
const COMPOUND = /[/·²³]/;

function facts(g: Group, u: Unit, n: string): UnitExpr {
  const [dim, scale] = SI[g.id]!;
  if (u.id === 'rpm') return { t: 'unit', n, f: '1/60*2*pi', d: pad([0, 0, -1, 0, 0, 0, 0, 1]) };
  // Meilen je Gallone ist der Kehrwert von Litern auf 100 km.
  if (u.inverse) return { t: 'unit', n, f: `${flip(u.factor)}*100000000`, d: pad([-2]) };
  return { t: 'unit', n, f: scale === '1' ? u.factor : `${u.factor}*${scale}`, d: pad(dim), ...(u.offset && { o: u.offset }) };
}

let table: Map<string, UnitExpr> | undefined;
function all(): Map<string, UnitExpr> {
  if (table) return table;
  table = new Map();
  for (const g of unitGroups()) for (const u of g.units) {
    const n = NAMES[u.id] ?? u.symbol;
    if (NAMES[u.id] || !COMPOUND.test(n)) table.set(n, facts(g, u, n));
  }
  const [energy, power] = [pad(SI.energy![0]), pad(SI.power![0])];
  for (const [n, f, d] of [['Nm', '1', energy], ['kNm', '1000', energy], ['Ws', '1', energy], ['VA', '1', power]] as const) table.set(n, { t: 'unit', n, f, d });
  return table;
}

/** Vereinheitlicht, was MathLive aus °, Ω und µ macht. */
export const unitName = (raw: string): string =>
  raw.replace(/\\degree\s*|\\circ\s*/g, '°').replace(/\\Omega\s*|\u2126/g, 'Ω').replace(/\\mu\s*|μ/g, 'µ').trim();
export function findUnit(name: string): UnitExpr | undefined {
  const n = unitName(name);
  return all().get(n) ?? all().get(ALIAS[n] ?? '');
}
export const unitNames = (): string[] => [...all().keys()];
export const DEGREE = (): UnitExpr => all().get('°')!;

const roman = (n: string) => (n === '°' ? '\\degree' : `\\mathrm{${n}}`);
/** LaTeX einer Einheit aus der Liste, auch zusammengesetzt wie km/h oder m². */
export function unitLatex(u: Unit): string {
  const own = NAMES[u.id];
  if (own) return roman(own);
  return u.symbol.replace(/[^/·²³]+/g, roman).replace('²', '^{2}').replace('³', '^{3}').replaceAll('·', '\\cdot');
}

/** Trennt „784{,}8\,\mathrm{N}“ in Zahl und Einheit. So schreibt der Kern jedes Ergebnis mit Einheit. */
export function splitUnit(latex: string): { number: string; unit: string } | null {
  const at = latex.lastIndexOf('\\,');
  const unit = latex.slice(at + 2);
  const name = /^\\mathrm\{([^{}]*)\}/.exec(unit)?.[1];
  return at > 0 && (unit === '\\degree' || (name !== undefined && (name === 'd' || findUnit(name)))) ? { number: latex.slice(0, at), unit } : null;
}

/** Kommt irgendwo eine Einheit vor, auch in einer Variablen oder in Ans? Graph und Tabelle können damit nicht rechnen. */
export function hasUnits(e: Expr, env?: Env): boolean {
  if (e.t === 'unit' || e.t === 'to') return true;
  if (e.t === 'var' && env?.vars[e.n]) return hasUnits(env.vars[e.n]!);
  if (e.t === 'ans' && env?.ans) return hasUnits(env.ans);
  return Object.values(e).flat().some((v) => typeof v === 'object' && v !== null && hasUnits(v as Expr, env));
}
/** Für Bereiche ohne Einheiten; derselbe Satz kommt auch aus dem Kern. */
export const NO_UNITS = 'Einheiten gehen hier nicht. Rechne mit ihnen im Bereich Rechnen.';

/* Tippen */

/**
 * Wo das getippte Wort steht. tight: direkt nach einer Zahl; space: Zahl und Leertaste;
 * unit: direkt nach „km/“ oder „kg·“; target: nach dem Pfeil.
 */
export type Place = 'tight' | 'space' | 'unit' | 'target';
/** Auch ohne Leertaste unverwechselbar. ms, ft, in, at oder st bleiben Produkte von Variablen. */
const TIGHT = new Set(('km cm mm dm µm kg mg µg min kWh Wh MWh kW MW GW kJ MJ GJ kcal ha ml cl hl mph bar mbar hPa kPa MPa psi kN Hz kHz MHz GHz THz kV mV mA mAh kΩ MΩ µF nF '
  + 'kB MB GB TB KiB MiB GiB TiB kbit Mbit Gbit bit mol mmol rpm PS °C °F').split(' '));
/** Einzelne Buchstaben, die nach der Leertaste eine Einheit sind. a, c und U bleiben Variablen. */
const SINGLE = new Set([...'msghlLtdAVWNJKBCFTHΩ']);

/** LaTeX der Einheit, die `word` an dieser Stelle meint, oder null. Im Zweifel gilt die Variable; `stored` sind die belegten Variablen. */
export function typedUnit(word: string, place: Place, stored: readonly string[] = []): string | null {
  const u = findUnit(word);
  if (!u) return null;
  const taken = [...word].some((c) => stored.includes(c));
  if ([...word].length === 1) {
    // „→ N“ speichert in N, „→ m“ kann nur Meter sein.
    if (!SINGLE.has(word) || taken || (place === 'target' && /[A-Z]/.test(word))) return null;
    if (place === 'tight') return word === 'Ω' ? roman(u.n) : null;
  } else if (place === 'tight' && (!TIGHT.has(u.n) || (word.length === 2 && taken))) return null;
  return roman(u.n);
}
