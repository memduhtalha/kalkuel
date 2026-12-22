import type { Expr, FnName } from './ast';
import { type Angle, TURN } from './fast';

/** Untersucht Funktionen rein numerisch: besondere Punkte, Tangenten, Flächen und einen passenden Ausschnitt. */
export type F = (x: number) => number;
export type MarkKind = 'zero' | 'max' | 'min' | 'inflection' | 'cross' | 'intercept';
/** `curve` ist die Nummer der Kurve, bei Schnittpunkten steht die zweite in `other`. */
export interface Mark { kind: MarkKind; x: number; y: number; curve: number; other?: number }

const STEPS = 800;
/** Mehr Punkte einer Art helfen niemandem, sie verdecken nur die Kurve. */
const CROWD = 24;

/** Abtaststellen, leicht versetzt: Nullstellen bei glatten Zahlen liegen dann zwischen zwei Stellen. */
function sample(f: F, x0: number, x1: number): { xs: number[]; ys: number[]; dx: number } {
  const dx = (x1 - x0) / STEPS;
  const xs = Array.from({ length: STEPS + 2 }, (_, i) => x0 + (i - 0.6181) * dx);
  return { xs, ys: xs.map(f), dx };
}
const inside = (x: number, x0: number, x1: number, dx: number) => x >= x0 - dx * 1e-6 && x <= x1 + dx * 1e-6;

/** Halbiert, bis der Vorzeichenwechsel von g gefunden ist. NaN: dazwischen ist g nicht definiert. */
function bisect(g: F, a: number, b: number): number {
  let sign = Math.sign(g(a));
  for (let i = 0; i < 80; i++) {
    const m = (a + b) / 2;
    if (m === a || m === b) break;
    const v = Math.sign(g(m));
    if (Number.isNaN(v)) return NaN;
    if (v === 0) return m;
    if (v === sign) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

/** Glatte Zahl in unmittelbarer Nähe: aus 0,99999999998 wird 1. */
function neat(x: number, dx: number): number {
  const top = Math.floor(Math.log10(dx)) + 2;
  for (let e = top; e > top - 6; e--) {
    const near = Number((Math.round(x / 10 ** e) * 10 ** e).toPrecision(13));
    if (Math.abs(near - x) <= dx * 1e-6) return near || 0;
  }
  return x;
}

/** Rückt der Wert neben x beliebig nah heran? An Polen und Sprüngen nicht. */
function continuous(f: F, x: number, dx: number): boolean {
  const y = f(x);
  const spread = Math.max(Math.abs(f(x - dx) - y) || 0, Math.abs(f(x + dx) - y) || 0);
  const d = Math.max(dx * 1e-9, Math.abs(x) * 4e-16);
  return [x - d, x + d].every((p) => Math.abs(f(p) - y) <= spread * 1e-2 + Math.abs(y) * 1e-9);
}

/** Fünf Stützstellen, Fehler vierter Ordnung. */
const slope = (f: F, x: number, h: number) => (8 * (f(x + h) - f(x - h)) - f(x + 2 * h) + f(x - 2 * h)) / (12 * h);
const bend = (f: F, x: number, h: number) => (16 * (f(x + h) + f(x - h)) - f(x + 2 * h) - f(x - 2 * h) - 30 * f(x)) / (12 * h * h);

/** Hoch- und Tiefpunkte, auch an Knicken. */
export function extrema(f: F, x0: number, x1: number): { kind: 'max' | 'min'; x: number; y: number }[] {
  const { xs, ys, dx } = sample(f, x0, x1);
  const out: { kind: 'max' | 'min'; x: number; y: number }[] = [];
  for (let i = 1; i < xs.length - 1; i++) {
    const [a, b, c] = [ys[i - 1]!, ys[i]!, ys[i + 1]!];
    const s = b > a && b >= c ? 1 : b < a && b <= c ? -1 : 0;
    if (!s) continue;
    // Goldener Schnitt; g ist so gedreht, dass immer der größte Wert gesucht wird.
    const g = (x: number) => s * f(x);
    let [l, r] = [xs[i - 1]!, xs[i + 1]!];
    const K = (Math.sqrt(5) - 1) / 2;
    let [p, q] = [r - K * (r - l), l + K * (r - l)];
    let [gp, gq] = [g(p), g(q)];
    for (let n = 0; n < 90 && r - l > Math.abs(l) * 1e-16; n++) {
      if (gp > gq) { r = q; q = p; gq = gp; p = r - K * (r - l); gp = g(p); }
      else { l = p; p = q; gp = gq; q = l + K * (r - l); gq = g(q); }
    }
    let x = (l + r) / 2;
    // Um einen glatten Gipfel ist die Kurve so flach, dass nur die Steigung ihn genau verrät.
    const h = dx * 0.05;
    const wide = dx * 0.02;
    if (slope(f, x - wide, h) * slope(f, x + wide, h) < 0) {
      const better = bisect((v) => slope(f, v, h), x - wide, x + wide);
      if (g(better) >= g(x) - Math.abs(g(x)) * 4e-16) x = better;
    }
    const round = neat(x, dx);
    if (g(round) >= g(x) - Math.abs(g(x)) * 4e-16) x = round;
    const y = f(x);
    const rise = s * y - Math.max(s * a, s * c);
    if (rise > 1e-12 * Math.max(Math.abs(a), Math.abs(c)) && Number.isFinite(y) && continuous(f, x, dx) && inside(x, x0, x1, dx)) out.push({ kind: s > 0 ? 'max' : 'min', x, y: y || 0 });
  }
  return out;
}

/** Nullstellen, auch solche, die die Achse nur berühren. */
export function zeros(f: F, x0: number, x1: number, peaks = extrema(f, x0, x1)): number[] {
  const { xs, dx } = sample(f, x0, x1);
  const out: number[] = [];
  const add = (x: number) => { if (inside(x, x0, x1, dx) && !out.some((v) => Math.abs(v - x) < dx * 1e-5)) out.push(x); };
  for (const p of peaks) if (Math.abs(p.y) <= 1e-10 * Math.max(Math.abs(f(p.x - dx)), Math.abs(f(p.x + dx)))) add(p.x);
  const touching = [...out];
  // Zwischen zwei Abtaststellen können zwei Nullstellen liegen, dort steht dann aber ein Hoch- oder Tiefpunkt.
  const at = [...xs, ...peaks.map((p) => p.x)].sort((a, b) => a - b);
  const ys = at.map(f);
  for (let i = 1; i < at.length; i++) {
    const [a, b] = [ys[i - 1]!, ys[i]!];
    if (b === 0 && a !== 0 && ys[i + 1] !== 0 && Number.isFinite(a) && Number.isFinite(ys[i + 1]) && continuous(f, at[i]!, dx)) add(at[i]!);
    if (!(a * b < 0) || touching.some((v) => v >= at[i - 1]! && v <= at[i]!)) continue;
    const r = bisect(f, at[i - 1]!, at[i]!);
    // An Polen und Sprüngen wechselt das Vorzeichen auch, der Wert wird dort aber nicht klein.
    if (!(Math.abs(f(r)) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-6)) continue;
    const round = neat(r, dx);
    const x = Math.abs(f(round)) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-9 ? round : r;
    if (continuous(f, x, dx)) add(x);
  }
  return out.sort((a, b) => a - b);
}

/** Stellen, an denen die Krümmung das Vorzeichen wechselt. */
export function inflections(f: F, x0: number, x1: number): number[] {
  const { xs, dx } = sample(f, x0, x1);
  const h = dx * 0.5;
  const g = (x: number) => bend(f, x, h);
  const ys = xs.map(g);
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) {
    if (!(ys[i - 1]! * ys[i]! < 0)) continue;
    const r = bisect(g, xs[i - 1]!, xs[i]!);
    const x = neat(r, dx * 10);
    const [l, c] = [g(x - 3 * dx), g(x + 3 * dx)];
    const size = Math.min(Math.abs(l), Math.abs(c));
    const noise = (1e-13 * Math.max(Math.abs(f(x - 3 * dx)), Math.abs(f(x)), Math.abs(f(x + 3 * dx)))) / (h * h);
    if (!(l * c < 0) || size <= noise || !inside(x, x0, x1, dx) || !continuous(f, x, dx)) continue;
    // An einem Knick springt die Steigung, dort dreht die Kurve nicht weich.
    const turn = Math.abs(slope(f, x + 3 * h, h / 4) - slope(f, x - 3 * h, h / 4));
    if (turn <= 24 * h * Math.max(Math.abs(l), Math.abs(c)) + noise * h) out.push(x);
  }
  return out;
}

export const crossings = (f: F, g: F, x0: number, x1: number): number[] =>
  zeros((x) => f(x) - g(x), x0, x1).filter((x) => Number.isFinite(f(x)) && Number.isFinite(g(x)));

/** Alle besonderen Punkte im Ausschnitt, von links nach rechts. `null` hält den Platz einer leeren Funktion frei. */
export function marks(fs: (F | null)[], x0: number, x1: number): Mark[] {
  const out: Mark[] = [];
  const put = (found: Mark[]) => { if (found.length <= CROWD) out.push(...found); };
  fs.forEach((f, curve) => {
    if (!f) return;
    const peaks = extrema(f, x0, x1);
    put(zeros(f, x0, x1, peaks).map((x) => ({ kind: 'zero', x, y: 0, curve })));
    put(peaks.map((p) => ({ ...p, curve })));
    put(inflections(f, x0, x1).map((x) => ({ kind: 'inflection', x, y: f(x) || 0, curve })));
    if (x0 <= 0 && x1 >= 0 && Number.isFinite(f(0))) put([{ kind: 'intercept', x: 0, y: f(0) || 0, curve }]);
    fs.forEach((g, other) => { if (g && other > curve) put(crossings(f, g, x0, x1).map((x) => ({ kind: 'cross', x, y: f(x) || 0, curve, other }))); });
  });
  return out.sort((a, b) => a.x - b.x || a.curve - b.curve);
}

const scale = (x: number) => 1e-3 * Math.max(1, Math.abs(x) / 100);

/** Ableitung als Funktion. An Knicken, Sprüngen und Rändern ist sie nicht definiert. `h` darf mit dem Zoom kleiner werden. */
export const derivative = (f: F, h: (x: number) => number = scale): F => (x) => {
  const d = h(x);
  const [a, b, c, e, g] = [f(x - 2 * d), f(x - d), f(x), f(x + d), f(x + 2 * d)];
  const left = (3 * c - 4 * b + a) / (2 * d);
  const right = (4 * e - 3 * c - g) / (2 * d);
  if (!(Math.abs(left - right) <= 1e-2 * (Math.abs(left) + Math.abs(right)) + 2e-3 + (Math.abs(c) * 1e-14) / d)) return NaN;
  return (8 * (e - b) - g + a) / (12 * d) || 0;
};

export interface Tangent { m: number; b: number }
/** Tangente y = m·x + b, null wenn es dort keine eindeutige gibt. */
export function tangent(f: F, x: number): Tangent | null {
  const m = derivative(f)(x);
  // Wird die Steigung beim Heranzoomen immer größer, steht die Tangente senkrecht.
  const closer = derivative(f, (v) => scale(v) / 8)(x);
  if (!Number.isFinite(m) || !Number.isFinite(closer) || (Math.abs(closer) > 1 && Math.abs(closer) > Math.abs(m) * 1.5)) return null;
  return { m: neat(m, 1e-3), b: neat(f(x) - neat(m, 1e-3) * x, 1e-3) };
}

/** gap: die Funktion ist dort teilweise nicht definiert; infinite: ein Pol, die Fläche hat keinen endlichen Wert. */
export interface Integral { value: number; status: 'ok' | 'gap' | 'infinite' }

// Gauß-Kronrod mit 7 und 15 Stellen
const NODES = [0.991455371120813, 0.949107912342759, 0.864864423359769, 0.741531185599394, 0.586087235467691, 0.405845151377397, 0.207784955007898, 0];
const K15 = [0.022935322010529, 0.063092092629979, 0.104790010322250, 0.140653259715525, 0.169004726639267, 0.190350578064785, 0.204432940075298, 0.209482141084728];
const G7 = [0, 0.129484966168870, 0, 0.279705391489277, 0, 0.381830050505119, 0, 0.417959183673469];

/** Numerisches Integral mit Kontrolle des Fehlers. `cuts`: bekannte Nullstellen und Knicke. */
export function integrate(f: F, a: number, b: number, cuts: number[] = []): Integral {
  if (a === b) return { value: 0, status: 'ok' };
  let gap = false;
  const rule = (l: number, r: number) => {
    const m = (l + r) / 2;
    const half = (r - l) / 2;
    let [fine, coarse, bad] = [0, 0, false];
    const add = (x: number, i: number) => {
      let y = f(x);
      if (Math.abs(y) === Infinity) { bad = true; y = 0; }
      if (Number.isNaN(y)) {
        // Eine einzelne Lücke wie bei sin(x)/x schließen die Nachbarn; sonst ist hier wirklich nichts.
        const d = half * 1e-7;
        const [p, q] = [f(x - d), f(x + d)];
        y = (p + q) / 2;
        if (Math.abs(y) === Infinity) { bad = true; y = 0; } else if (Number.isNaN(y)) { gap = true; y = 0; } else if (Math.abs(p - q) > 1e-3 * (1 + Math.abs(y))) bad = true;
      }
      fine += K15[i]! * y;
      coarse += G7[i]! * y;
    };
    NODES.forEach((n, i) => { add(m + n * half, i); if (n) add(m - n * half, i); });
    return { l, r, value: fine * half, error: bad ? Infinity : Math.abs(fine - coarse) * half };
  };
  // Ungleiche Teile: symmetrisch um einen Pol höben sich links und rechts scheinbar auf.
  const between = cuts.filter((c) => c > Math.min(a, b) && c < Math.max(a, b)).sort((p, q) => (b > a ? p - q : q - p));
  const parts = [a, ...between, b].flatMap((l, i, all) => {
    const r = all[i + 1];
    if (r === undefined) return [];
    const at = [0, 0.0713, 0.1931, 0.3117, 0.4373, 0.5519, 0.6841, 0.8093, 0.9241, 1].map((p) => l + p * (r - l));
    at[9] = r;
    return at.slice(1).map((x, k) => rule(at[k]!, x));
  });
  const sum = (pick: (p: { value: number; error: number }) => number) => parts.reduce((s, p) => s + pick(p), 0);
  const size = () => sum((p) => Math.abs(p.value));
  let error = Infinity;
  for (let n = 0; n < 900 && !gap; n++) {
    error = sum((p) => p.error);
    if (error <= 1e-12 * size() || error < 1e-300) break;
    let worst = 0;
    parts.forEach((p, i) => { if (p.error > parts[worst]!.error) worst = i; });
    const { l, r } = parts[worst]!;
    const m = l + (r - l) * 0.4871;
    if (m === l || m === r) break;
    parts.splice(worst, 1, rule(l, m), rule(m, r));
  }
  if (gap) return { value: NaN, status: 'gap' };
  const value = sum((p) => p.value);
  // Trägt ein winziges Stück noch spürbar bei, wächst die Fläche dort ohne Ende.
  const pole = parts.some((p) => Math.abs(p.r - p.l) < Math.abs(b - a) * 1e-12 && Math.abs(p.value) > size() * 1e-3);
  if (pole || !Number.isFinite(value) || error > 1e-5 * Math.max(size(), 1e-300)) return { value: NaN, status: 'infinite' };
  return { value, status: 'ok' };
}

export interface Area {
  status: Integral['status'];
  /** Flächenteile über und unter der Achse (oder der zweiten Kurve), beide positiv. */
  above: number; below: number;
  total: number; integral: number;
  /** Nullstellen dazwischen */
  cuts: number[];
}
/** Fläche zwischen f und der Achse oder zwischen f und g, immer von links nach rechts. */
export function area(f: F, g: F | null, a: number, b: number): Area {
  const [l, r] = [Math.min(a, b), Math.max(a, b)];
  const d: F = g ? (x) => f(x) - g(x) : f;
  const cuts = l === r ? [] : zeros(d, l, r).filter((x) => x > l && x < r);
  const signed = integrate(d, l, r, cuts);
  if (signed.status !== 'ok') return { status: signed.status, above: NaN, below: NaN, total: NaN, integral: NaN, cuts };
  const all = integrate((x) => Math.abs(d(x)), l, r, cuts);
  const total = all.status === 'ok' ? all.value : NaN;
  const clean = (v: number) => (Math.abs(v) < total * 1e-9 ? 0 : v);
  return { status: all.status, above: clean((total + signed.value) / 2), below: clean((total - signed.value) / 2), total, integral: clean(signed.value), cuts };
}

export interface Window { x0: number; x1: number; y0: number; y1: number }
/** Ausschnitt mit allen wichtigen Punkten. `ratio` ist Breite durch Höhe der Zeichenfläche. */
export function fit(fs: F[], ratio: number): Window {
  // Weiter heraus, solange nur wenige Punkte dazukommen: Polynome sind irgendwann vollständig, Schwingungen nie.
  let points: { x: number; y: number }[] = [];
  let reach = 6;
  for (const R of [3, 5, 10, 25, 50, 100, 400, 1000, 1e4]) {
    const found = marks(fs, -R, R).filter((m) => m.kind !== 'inflection' && m.kind !== 'intercept');
    const same = new Set(found.map((m) => `${m.x.toPrecision(5)}`)).size;
    if (same > 10 && points.length) break;
    if (same > points.length) { points = found; reach = Math.min(reach, R); }
    if (same > 10) break;
  }
  const px = points.map((p) => p.x);
  let [l, r] = [Math.min(...px), Math.max(...px)];
  if (!px.length) [l, r] = [0, 0];
  // Der Ursprung gehört ins Bild, solange er die Punkte nicht zusammendrückt.
  const spread = r - l;
  if (!spread || Math.max(Math.abs(l), Math.abs(r)) < spread * 12) [l, r] = [Math.min(l, 0), Math.max(r, 0)];
  const pad = r - l ? (r - l) * 0.3 : reach;
  const [x0, x1] = [l - pad, r + pad];
  const values = fs.flatMap((f) => Array.from({ length: 121 }, (_, i) => f(x0 + ((i + 0.31) / 121) * (x1 - x0))).filter(Number.isFinite)).sort((a, b) => a - b);
  // Ohne die äußersten Werte, damit ein Pol oder steiler Rand nicht alles plattdrückt.
  const part = (q: number) => values[Math.round(q * (values.length - 1))] ?? 0;
  const wanted = [0, ...points.map((p) => p.y), ...fs.map((f) => f(0)).filter(Number.isFinite), part(0.12), part(0.88)];
  let [y0, y1] = [Math.min(...wanted), Math.max(...wanted)];
  const high = (y1 - y0 || 2) * 0.18;
  [y0, y1] = [y0 - high, y1 + high];
  // Sind beide Achsen ähnlich gestaucht, lieber gleich: Kreise bleiben rund, Winkel stimmen.
  const [sx, sy] = [(x1 - x0) / ratio, y1 - y0];
  if (sx < sy * 3 && sy < sx * 3) {
    const h = Math.max(sx, sy);
    const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return { x0: mx - (h * ratio) / 2, x1: mx + (h * ratio) / 2, y0: my - h / 2, y1: my + h / 2 };
  }
  return { x0, x1, y0, y1 };
}

const num = (v: number | string): Expr => ({ t: 'num', v: String(v) });
const is = (e: Expr, v: string) => e.t === 'num' && e.v === v;
const add = (...a: Expr[]): Expr => { const rest = a.filter((e) => !is(e, '0')); return rest.length > 1 ? { t: 'add', a: rest } : (rest[0] ?? num(0)); };
const mul = (...a: Expr[]): Expr => { if (a.some((e) => is(e, '0'))) return num(0); const rest = a.filter((e) => !is(e, '1')); return rest.length > 1 ? { t: 'mul', a: rest } : (rest[0] ?? num(1)); };
const neg = (x: Expr): Expr => (is(x, '0') ? x : { t: 'neg', x });
const div = (n: Expr, d: Expr): Expr => (is(n, '0') ? n : { t: 'div', n, d });
const fn = (n: FnName, ...a: Expr[]): Expr => ({ t: 'fn', n, a });
const square = (b: Expr): Expr => ({ t: 'pow', b, e: num(2) });
const sqrt = (x: Expr): Expr => ({ t: 'root', x, n: num(2) });

/** Ableitung nach x als Formelbaum für `evalFast`. null: dafür gibt es hier keine Regel. */
export function differentiate(e: Expr, angle: Angle): Expr | null {
  switch (e.t) {
    case 'num': case 'mixed': case 'var': case 'const': case 'ans': return num(0);
    case 'sym': return num(e.n === 'x' ? 1 : 0);
    case 'neg': case 'pct': case 'deg': { const d = differentiate(e.x, angle); return d && (is(d, '0') ? d : { t: e.t, x: d }); }
    case 'add': { const d = e.a.map((x) => differentiate(x, angle)); return d.every((x) => x !== null) ? add(...d) : null; }
    case 'mul': {
      const d = e.a.map((x) => differentiate(x, angle));
      return d.every((x) => x !== null) ? add(...d.map((x, i) => mul(x, ...e.a.filter((_, k) => k !== i)))) : null;
    }
    case 'div': {
      const [n, d] = [differentiate(e.n, angle), differentiate(e.d, angle)];
      if (!n || !d) return null;
      return is(d, '0') ? div(n, e.d) : div(add(mul(n, e.d), neg(mul(e.n, d))), square(e.d));
    }
    case 'pow': {
      const [b, x] = [differentiate(e.b, angle), differentiate(e.e, angle)];
      if (!b || !x) return null;
      if (is(x, '0')) {
        if (is(b, '0')) return b;
        // Als Bruch schreiben, sonst gilt x^(−1/3) für negative x nicht mehr als ungerade Wurzel.
        const less: Expr = e.e.t === 'div' && e.e.n.t === 'num' && e.e.d.t === 'num' ? { t: 'div', n: num(Number(e.e.n.v) - Number(e.e.d.v)), d: e.e.d }
          : e.e.t === 'num' ? num(Number(e.e.v) - 1) : add(e.e, num(-1));
        return is(e.e, '1') ? b : mul(e.e, is(less, '1') ? e.b : { t: 'pow', b: e.b, e: less }, b);
      }
      const ln = is(e.b, '0') ? num(0) : fn('ln', e.b);
      return mul(e, add(mul(x, ln), div(mul(e.e, b), e.b)));
    }
    case 'root': {
      const [x, n] = [differentiate(e.x, angle), differentiate(e.n, angle)];
      return x && n && is(n, '0') ? div(mul(x, e), mul(e.n, e.x)) : null;
    }
    case 'fn': {
      const u = e.a[0];
      const d = u && differentiate(u, angle);
      if (!d || (e.a[1] && !is(differentiate(e.a[1], angle) ?? u, '0'))) return null;
      if (is(d, '0')) return d;
      const one = num(1);
      const turn = num(TURN[angle]);
      const minus = neg(square(u));
      const outer: Partial<Record<FnName, () => Expr>> = {
        sin: () => mul(turn, fn('cos', u)), cos: () => neg(mul(turn, fn('sin', u))), tan: () => mul(turn, add(one, square(fn('tan', u)))),
        cot: () => neg(mul(turn, add(one, square(fn('cot', u))))), sec: () => mul(turn, fn('sec', u), fn('tan', u)), csc: () => neg(mul(turn, fn('csc', u), fn('cot', u))),
        arcsin: () => div(one, mul(turn, sqrt(add(one, minus)))), arccos: () => neg(div(one, mul(turn, sqrt(add(one, minus))))), arctan: () => div(one, mul(turn, add(one, square(u)))),
        sinh: () => fn('cosh', u), cosh: () => fn('sinh', u), tanh: () => add(one, neg(square(fn('tanh', u)))),
        arsinh: () => div(one, sqrt(add(square(u), one))), arcosh: () => div(one, sqrt(add(square(u), num(-1)))), artanh: () => div(one, add(one, minus)),
        ln: () => div(one, u), log: () => div(one, mul(u, fn('ln', e.a[1] ?? num(10)))), abs: () => div(u, fn('abs', u)),
      };
      const o = outer[e.n]?.();
      return o ? mul(o, d) : null;
    }
    default: return null;
  }
}

/** Bruch, Wurzel oder Vielfaches von π, das eine Dezimalzahl meint, als LaTeX. Nur ein Vorschlag, der Rechenkern prüft ihn. */
export function exactly(v: number): string | null {
  const a = Math.abs(v);
  if (!(a < 1e6)) return null;
  if (a < 1e-12) return '0';
  const ratio = (x: number, most: number): [number, number] | null => {
    for (let q = 1; q <= most; q++) { const p = Math.round(x * q); if (p && Math.abs(x * q - p) < 1e-9 * Math.max(1, x) * q) return [p, q]; }
    return null;
  };
  const write = ([p, q]: [number, number], unit = '') => { const top = unit && p === 1 ? unit : `${p}${unit}`; return q === 1 ? top : `\\frac{${top}}{${q}}`; };
  const sign = v < 0 ? '-' : '';
  const plain = ratio(a, 20);
  if (plain) return sign + write(plain);
  const turn = ratio(a / Math.PI, 12);
  if (turn) return sign + write(turn, '\\pi');
  const root = a < 1e3 ? ratio(a * a, 12) : null;
  return root ? `${sign}\\sqrt{${write(root)}}` : null;
}
