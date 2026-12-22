import type { Expr } from './ast';

export type Angle = 'rad' | 'deg' | 'gon';
/** Eine Einheit des Winkelmaßes in Radiant. */
export const TURN: Record<Angle, number> = { rad: 1, deg: Math.PI / 180, gon: Math.PI / 200 };
export interface Env { vars: Record<string, Expr>; ans: Expr | null }

/** Werte dicht an 0, ±½ und ±1 rasten ein, damit sin(π) genau 0 ergibt. */
function snap(v: number): number {
  const near = Math.round(v * 2) / 2;
  return Math.abs(v - near) < 1e-15 ? near : v;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const isInt = Number.isSafeInteger;
/** NaN heißt überall: hier nicht reell oder nicht definiert, der exakte Kern entscheidet. */
const whole = (f: (...n: number[]) => number) => (...n: number[]) => (n.every(isInt) ? f(...n) : NaN);

function factorial(n: number): number {
  if (!isInt(n) || n < 0 || n > 170) return NaN;
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
}

/** Ungerade Wurzeln negativer Zahlen sind reell: ∛(−8) = −2. */
function power(b: number, e: Expr, value: number): number {
  if (b >= 0 || Number.isInteger(value)) return b ** value;
  if (e.t === 'div' && e.n.t === 'num' && e.d.t === 'num' && Number(e.d.v) % 2 === 1 && isInt(Number(e.n.v))) {
    return (Number(e.n.v) % 2 ? -1 : 1) * (-b) ** value;
  }
  return NaN;
}

const permutations = whole((n, k) => (k < 0 || n < k ? 0 : factorial(n) / factorial(n - k)));

/** Ganze Zufallszahl, beide Grenzen eingeschlossen. */
const random = whole((a, b) => (a! <= b! ? a! + Math.floor(Math.random() * (b! - a! + 1)) : NaN));

const FN: Record<string, (...n: number[]) => number> = {
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, ln: (x) => (x > 0 ? Math.log(x) : NaN), abs: Math.abs,
  log: (x, b = 10) => (x > 0 && b > 0 ? (b === 10 ? Math.log10(x) : b === 2 ? Math.log2(x) : Math.log(x) / Math.log(b)) : NaN),
  ganz: Math.trunc, runden: (x, d = 0) => (Math.sign(x) * Math.round(Math.abs(x) * 10 ** d)) / 10 ** d,
  ggT: whole((...n) => n.reduce(gcd)), kgV: whole((...n) => n.reduce((a, b) => (a && b ? Math.abs(a * b) / gcd(a, b) : 0))),
  mod: whole((a, b) => (b ? ((a % b) + Math.abs(b)) % Math.abs(b) : NaN)),
  arsinh: Math.asinh, arcosh: Math.acosh, artanh: Math.atanh, abrunden: Math.floor, aufrunden: Math.ceil, sgn: Math.sign,
  min: Math.min, max: Math.max,
  zufall: (a, b) => (a === undefined ? Math.random() : random(b === undefined ? 1 : a, b ?? a)),
  nPr: permutations, nCr: (n, k) => permutations(n!, k!) / factorial(k!),
};

/**
 * Sofortiger Näherungswert. Liefert NaN, wenn etwas nicht reell, nicht definiert oder hier nicht vorgesehen ist.
 * `free` belegt Buchstaben, zum Beispiel x beim Zeichnen.
 */
export function evalFast(e: Expr, env: Env, angle: Angle, free: Record<string, number> = {}): number {
  const go = (x: Expr): number => evalFast(x, env, angle, free);
  const turn = TURN[angle];
  switch (e.t) {
    case 'num': return Number(e.v);
    case 'mixed': return Number(e.w) + Number(e.n) / Number(e.d);
    case 'sym': return free[e.n] ?? NaN;
    case 'var': return env.vars[e.n] ? evalFast(env.vars[e.n]!, { vars: {}, ans: null }, angle, free) : NaN;
    case 'ans': return env.ans ? evalFast(env.ans, { vars: {}, ans: null }, angle, free) : NaN;
    case 'const': return { e: Math.E, pi: Math.PI, i: NaN, inf: NaN }[e.n];
    case 'add': return e.a.reduce((s, x) => s + go(x), 0);
    case 'mul': return e.a.reduce((s, x) => s * go(x), 1);
    case 'neg': return -go(e.x);
    case 'pct': return go(e.x) / 100;
    case 'deg': return angle === 'deg' ? go(e.x) : (go(e.x) * TURN.deg) / turn;
    case 'fact': return factorial(go(e.x));
    case 'div': { const d = go(e.d); return d === 0 ? NaN : go(e.n) / d; }
    case 'pow': return power(go(e.b), e.e, go(e.e));
    case 'root': {
      const x = go(e.x);
      const n = go(e.n);
      if (x < 0) return n % 2 === 1 || n % 2 === -1 ? -((-x) ** (1 / n)) : NaN;
      return n === 2 ? Math.sqrt(x) : n === 3 ? Math.cbrt(x) : x ** (1 / n);
    }
    case 'fn': {
      const a = e.a.map(go);
      const x = a[0]!;
      switch (e.n) {
        case 'sin': return snap(Math.sin(x * turn));
        case 'cos': return snap(Math.cos(x * turn));
        case 'tan': return snap(Math.cos(x * turn)) === 0 ? NaN : snap(Math.tan(x * turn));
        case 'cot': { const s = snap(Math.sin(x * turn)); return s === 0 ? NaN : snap(Math.cos(x * turn)) / s; }
        case 'sec': { const c = snap(Math.cos(x * turn)); return c === 0 ? NaN : 1 / c; }
        case 'csc': { const s = snap(Math.sin(x * turn)); return s === 0 ? NaN : 1 / s; }
        case 'arcsin': return Math.asin(x) / turn;
        case 'arccos': return Math.acos(x) / turn;
        case 'arctan': return Math.atan(x) / turn;
        default: return FN[e.n]?.(...a) ?? NaN;
      }
    }
    case 'store': return go(e.x);
    // Einheiten rechnet nur der exakte Kern: unit und to ergeben NaN.
    default: return NaN;
  }
}
