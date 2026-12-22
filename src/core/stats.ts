import { approxLatex, NORMAL } from './format';

/** Quartile: Median der beiden Hälften ohne den mittleren Wert (Taschenrechner) oder wie QUARTILE.INKL in Excel. */
export type QuartileMethod = 'halves' | 'excel';
export interface Summary {
  n: number; sum: number; mean: number; median: number;
  /** Leer, wenn alle verschiedenen Werte gleich oft vorkommen. */
  modes: number[];
  q1: number; q3: number; min: number; max: number; range: number;
  /** S: Stichprobe (n − 1), P: Grundgesamtheit (n) */
  varS: number; sdS: number; varP: number; sdP: number;
}

/** Verschiedene Werte aufsteigend mit ihrer Häufigkeit. */
function tally(values: number[], counts?: number[]): [value: number, count: number][] {
  const m = new Map<number, number>();
  values.forEach((v, i) => {
    const c = counts?.[i] ?? 1;
    if (c > 0) m.set(v, (m.get(v) ?? 0) + c);
  });
  return [...m].sort((a, b) => a[0] - b[0]);
}

/** Kennzahlen, auf Wunsch mit Häufigkeiten. null: es gibt keine Werte. */
export function summary(values: number[], counts?: number[], method: QuartileMethod = 'halves'): Summary | null {
  const sorted = tally(values, counts);
  if (!sorted.length) return null;
  let n = 0;
  let mean = 0;
  let squares = 0;
  // Mittelwert und Streuung nach Welford
  for (const [v, c] of sorted) {
    n += c;
    const d = v - mean;
    mean += d * (c / n);
    squares += c * d * (v - mean);
  }
  // Summe mit Ausgleich der Rundungsfehler (Neumaier)
  let sum = 0;
  let lost = 0;
  values.forEach((v, i) => {
    const x = v * (counts?.[i] ?? 1);
    const next = sum + x;
    lost += Math.abs(sum) >= Math.abs(x) ? sum - next + x : x - next + sum;
    sum = next;
  });

  const ends: number[] = [];
  let run = 0;
  for (const [, c] of sorted) ends.push((run += c));
  /** Der k-te Wert der sortierten Liste, ab 0. */
  const at = (k: number) => sorted[ends.findIndex((e) => k < e)]![0];
  const middle = (from: number, length: number) => (at(from + Math.floor((length - 1) / 2)) + at(from + Math.floor(length / 2))) / 2;
  const between = (p: number) => { const k = (n - 1) * p; const low = at(Math.floor(k)); return low + (at(Math.ceil(k)) - low) * (k % 1); };
  const half = Math.floor(n / 2);
  const [q1, q3] = method === 'excel' ? [between(0.25), between(0.75)] : half ? [middle(0, half), middle(n - half, half)] : [at(0), at(0)];

  const most = Math.max(...sorted.map(([, c]) => c));
  const top = sorted.filter(([, c]) => c === most);
  const min = sorted[0]![0];
  const max = sorted.at(-1)![0];
  const varS = n > 1 ? squares / (n - 1) : NaN;
  const varP = squares / n;
  return {
    n, sum: sum + lost, mean, median: middle(0, n), modes: most > 1 && (top.length < sorted.length || sorted.length === 1) ? top.map(([v]) => v) : [],
    q1, q3, min, max, range: max - min, varS, sdS: Math.sqrt(varS), varP, sdP: Math.sqrt(varP),
  };
}

/** Nächste runde Schrittweite: 1, 2 oder 5 mal Zehnerpotenz. */
export function niceStep(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5].find((m) => m * p >= v * (1 - 1e-9)) ?? 10) * p;
}

export interface Histogram { from: number; step: number; counts: number[] }
/** Klassen [Grenze, nächste Grenze); Zahl der Klassen nach Sturges. */
export function histogram(values: number[], counts?: number[]): Histogram {
  const sorted = tally(values, counts);
  if (!sorted.length) return { from: 0, step: 1, counts: [] };
  const n = sorted.reduce((s, [, c]) => s + c, 0);
  const min = sorted[0]![0];
  const max = sorted.at(-1)![0];
  if (min === max) return { from: min - 0.5, step: 1, counts: [n] };
  let step = niceStep((max - min) / Math.min(20, Math.ceil(Math.log2(n)) + 1));
  if (sorted.every(([v]) => Number.isInteger(v))) step = Math.max(1, step);
  const index = (v: number) => Math.floor(v / step + 1e-9);
  const first = index(min);
  const bins = Array<number>(index(max) - first + 1).fill(0);
  for (const [v, c] of sorted) bins[index(v) - first]! += c;
  return { from: first * step, step, counts: bins };
}

export type Model = 'lin' | 'quad' | 'exp' | 'pow' | 'log';
/** few: zu wenige Punkte, sameX: zu wenige verschiedene x, range: Faktor passt in keine Zahl */
export type FitProblem = 'few' | 'sameX' | 'xPositive' | 'yPositive' | 'range';
export interface Fit {
  ok: true;
  /** lin: a·x+b, quad: a·x²+b·x+c, exp: a·e^(b·x), pow: a·x^b, log: a+b·ln x */
  params: number[];
  /** Mit Vorzeichen; bei exp, pow und log aus den logarithmierten Werten. null: gibt es für das Modell nicht. */
  r: number | null;
  /** NaN, wenn alle y gleich sind. */
  r2: number;
  at: (x: number) => number;
}

type Points = { x: number; y: number; w: number }[];

function line(ps: Points): { slope: number; mx: number; my: number; r: number } {
  let n = 0;
  let [mx, my, xx, yy, xy] = [0, 0, 0, 0, 0];
  for (const { x, y, w } of ps) {
    n += w;
    const dx = x - mx;
    const dy = y - my;
    mx += dx * (w / n);
    my += dy * (w / n);
    xx += w * dx * (x - mx);
    yy += w * dy * (y - my);
    xy += w * dx * (y - my);
  }
  const both = xx * yy;
  const r = xy / (both > 1e-290 && both < 1e290 ? Math.sqrt(both) : Math.sqrt(xx) * Math.sqrt(yy));
  return { slope: xy / xx, mx, my, r: Math.max(-1, Math.min(1, r)) };
}

/** Parabel über orthogonale Polynome, damit auch Jahreszahlen als x genau bleiben. */
function parabola(ps: Points): { params: number[]; r2: number; at: (x: number) => number } {
  const dot = (f: (p: Points[number]) => number) => ps.reduce((s, p) => s + p.w * f(p), 0);
  const { mx, my, slope } = line(ps);
  const xx = dot((p) => (p.x - mx) ** 2);
  const n = dot(() => 1);
  const skew = dot((p) => (p.x - mx) ** 3) / xx;
  const spread = xx / n;
  const q = (x: number) => (x - mx) ** 2 - skew * (x - mx) - spread;
  const a = dot((p) => q(p.x) * (p.y - my - slope * (p.x - mx))) / dot((p) => q(p.x) ** 2);
  const at = (x: number) => my + slope * (x - mx) + a * q(x);
  const b = slope - a * (2 * mx + skew);
  const c = my - slope * mx + a * (mx * mx + skew * mx - spread);
  return { params: [a, b, c], r2: 1 - dot((p) => (p.y - at(p.x)) ** 2) / dot((p) => (p.y - my) ** 2), at };
}

/** Immer mit allen Stellen, egal welches Zahlenformat für die Anzeige eingestellt ist. */
const num = (v: number) => approxLatex([String(Math.abs(v)), '0'], NORMAL);
/** Summe aus Vorfaktoren und Resten, zum Beispiel [[2,'x'],[-1,'']] → 2x-1 */
function terms(list: [factor: number, rest: string][]): string {
  const used = list.filter(([f]) => f !== 0);
  if (!used.length) return '0';
  return used.map(([f, rest], i) => `${f < 0 ? '-' : i ? '+' : ''}${rest && num(f) === '1' ? '' : num(f)}${rest}`).join('');
}
/** Rechte Seite der Gleichung als LaTeX, auf Wunsch mit gerundeten Vorfaktoren. */
export function equation(model: Model, params: readonly number[], digits = 10): string {
  const [a, b, c] = params.map((p) => Number(p.toPrecision(digits))) as [number, number, number];
  switch (model) {
    case 'lin': return terms([[a, 'x'], [b, '']]);
    case 'quad': return terms([[a, 'x^2'], [b, 'x'], [c, '']]);
    case 'log': return terms([[a, ''], [b, '\\ln(x)']]);
    case 'exp': return `${num(a)}\\cdot \\exponentialE^{${terms([[b, 'x']])}}`;
    case 'pow': return `${num(a)}\\cdot x^{${terms([[b, '']])}}`;
  }
}
/** Reste aus Rundungsfehlern verschwinden, gemessen an der Größe der beteiligten Werte. */
const clean = (v: number, size: number) => (Math.abs(v) <= 1e-13 * size ? 0 : v);

export function fit(model: Model, xs: readonly number[], ys: readonly number[], counts?: readonly number[]): Fit | { ok: false; why: FitProblem } {
  const no = (why: FitProblem) => ({ ok: false as const, why });
  const ps = xs.map((x, i) => ({ x, y: ys[i]!, w: counts?.[i] ?? 1 })).filter((p) => p.w > 0);
  const need = model === 'quad' ? 3 : 2;
  if (ps.length < need) return no('few');
  if ((model === 'pow' || model === 'log') && ps.some((p) => p.x <= 0)) return no('xPositive');
  if ((model === 'pow' || model === 'exp') && ps.some((p) => p.y <= 0)) return no('yPositive');
  if (new Set(ps.map((p) => p.x)).size < need) return no('sameX');
  const flat = ps.every((p) => p.y === ps[0]!.y);
  const X = Math.max(...ps.map((p) => Math.abs(p.x)));
  const Y = Math.max(...ps.map((p) => Math.abs(p.y)));

  if (model === 'quad') {
    const f = parabola(ps);
    const a = clean(f.params[0]!, Y / (X * X));
    const b = clean(f.params[1]!, Y / X + Math.abs(a) * X);
    const c = clean(f.params[2]!, Y + Math.abs(b) * X);
    return { ok: true, params: [a, b, c], r: null, r2: flat ? NaN : f.r2, at: f.at };
  }
  const lx = model === 'pow' || model === 'log';
  const ly = model === 'pow' || model === 'exp';
  const l = line(ps.map((p) => ({ x: lx ? Math.log(p.x) : p.x, y: ly ? Math.log(p.y) : p.y, w: p.w })));
  const r = flat ? NaN : l.r;
  const quality = { r, r2: r * r };
  if (!ly) {
    const slope = clean(l.slope, Y / (lx ? Math.max(1, Math.abs(l.mx)) : X));
    const start = clean(l.my - l.slope * l.mx, Y + Math.abs(l.slope * l.mx));
    const at = (x: number) => l.my + l.slope * ((lx ? Math.log(x) : x) - l.mx);
    return lx
      ? { ok: true, params: [start, slope], ...quality, at }
      : { ok: true, params: [slope, start], ...quality, at };
  }
  const a = Math.exp(l.my - l.slope * l.mx);
  if (!(a > 1e-290 && a < 1e290)) return no('range');
  const b = clean(l.slope, 1 / Math.max(1, Math.abs(l.mx)));
  const at = (x: number) => Math.exp(l.my + l.slope * ((lx ? Math.log(x) : x) - l.mx));
  return { ok: true, params: [a, b], ...quality, at };
}
