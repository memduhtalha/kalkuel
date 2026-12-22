/** Wahrscheinlichkeitsverteilungen. Beide Ränder werden getrennt gerechnet, damit auch 1 − P genau bleibt. */
export type Dist = 'normal' | 'binomial' | 'poisson' | 't' | 'chi2';
export type Param = 'mu' | 'sigma' | 'n' | 'p' | 'lambda' | 'nu';
export const PARAMS: Record<Dist, Param[]> = { normal: ['mu', 'sigma'], binomial: ['n', 'p'], poisson: ['lambda'], t: ['nu'], chi2: ['nu'] };
export const isDiscrete = (d: Dist) => d === 'binomial' || d === 'poisson';
/** Darüber dauern die Kettenbrüche zu lange. */
export const LIMIT = 1e9;

type Tails = [lower: number, upper: number];
const TAU = 2 * Math.PI;
const LN_SQRT_TAU = Math.log(TAU) / 2;

const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
/** ln Γ(x) für x > 0. */
export function lgamma(x: number): number {
  if (x === 1 || x === 2) return 0;
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  if (x > 15) return (x - 0.5) * Math.log(x) - x + LN_SQRT_TAU + stirling(x);
  const y = x - 1;
  const t = y + 7.5;
  return LN_SQRT_TAU + (y + 0.5) * Math.log(t) - t + Math.log(LANCZOS.reduce((s, c, i) => (i ? s + c / (y + i) : c), 0));
}
/** Rest der Stirling-Formel: ln Γ(x+1) − (x+½)·ln x + x − ½·ln 2π. */
function stirling(x: number): number {
  if (x <= 15) return x === 0 ? 0 : lgamma(x + 1) - (x + 0.5) * Math.log(x) + x - LN_SQRT_TAU;
  const s = 1 / (x * x);
  return (1 / 12 - (1 / 360 - (1 / 1260 - (1 / 1680 - s / 1188) * s) * s) * s) / x;
}
/** x·ln(x/m) + m − x ohne Auslöschung, wenn x und m dicht beieinander liegen (Loader 2000). */
function deviance(x: number, m: number): number {
  if (Math.abs(x - m) >= 0.1 * (x + m)) return x * Math.log(x / m) + m - x;
  const v = (x - m) / (x + m);
  let s = (x - m) * v;
  let e = 2 * x * v;
  for (let j = 1; j < 1000; j++) {
    e *= v * v;
    const next = s + e / (2 * j + 1);
    if (next === s) break;
    s = next;
  }
  return s;
}
/** e^(−m)·m^x / Γ(x+1), auch für gebrochene x. */
function poisson(x: number, m: number): number {
  if (m === 0) return x === 0 ? 1 : 0;
  if (x === 0) return Math.exp(-m);
  return Math.exp(-stirling(x) - deviance(x, m)) / Math.sqrt(TAU * x);
}
/** (n über x)·p^x·q^(n−x), auch für gebrochene x und n. */
function binomial(x: number, n: number, p: number, q: number): number {
  if (p === 0) return x === 0 ? 1 : 0;
  if (q === 0) return x === n ? 1 : 0;
  if (x === 0) return Math.exp(p < 0.1 ? n * Math.log1p(-p) : n * Math.log(q));
  if (x === n) return Math.exp(n * Math.log(p));
  const c = stirling(n) - stirling(x) - stirling(n - x) - deviance(x, n * p) - deviance(n - x, n * q);
  return Math.exp(c) * Math.sqrt(n / (TAU * x * (n - x)));
}

/** Kettenbruch nach Lentz: b₀ + a₁/(b₁ + a₂/(b₂ + …)). */
function fraction(b0: number, step: (i: number) => [a: number, b: number]): number {
  const TINY = 1e-300;
  let f = b0 || TINY;
  let c = f;
  let d = 0;
  for (let i = 1; i < 400_000; i++) {
    const [a, b] = step(i);
    d = 1 / (b + a * d || TINY);
    c = b + a / c || TINY;
    f *= c * d;
    if (Math.abs(c * d - 1) < 2e-16) break;
  }
  return f;
}

/** Regularisierte unvollständige Gammafunktion: [P(a, x), Q(a, x)]. */
export function gamma(a: number, x: number): Tails {
  if (x <= 0) return [0, 1];
  if (x === Infinity) return [1, 0];
  const front = poisson(a, x);
  if (x < a + 1) {
    let term = 1;
    let sum = 1;
    for (let k = 1; term > sum * 1e-17; k++) sum += term *= x / (a + k);
    const lower = Math.min(1, front * sum);
    return [lower, 1 - lower];
  }
  const upper = Math.min(1, (front * a) / fraction(x + 1 - a, (i) => [-i * (i - a), x + 2 * i + 1 - a]));
  return [1 - upper, upper];
}
/** Regularisierte unvollständige Betafunktion: [I, 1 − I]. y = 1 − x wird mitgegeben, damit es genau bleibt. */
export function beta(a: number, b: number, x: number, y = 1 - x): Tails {
  if (x <= 0) return [0, 1];
  if (y <= 0) return [1, 0];
  if (x > (a + 1) / (a + b + 2)) return beta(b, a, y, x).reverse() as Tails;
  const front = (b / (a + b)) * binomial(a, a + b, x, y);
  const f = fraction(1, (i) => {
    const m = i >> 1;
    return [i % 2 ? (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1)) : (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), 1];
  });
  const lower = Math.min(1, front / f);
  return [lower, 1 - lower];
}

/** Der erste ungültige Parameter oder null. */
export function problem(d: Dist, v: number[]): Param | null {
  const ok: Record<Param, (x: number) => boolean> = {
    mu: Number.isFinite, sigma: (x) => x > 0 && x < Infinity, n: (x) => Number.isInteger(x) && x >= 0 && x <= LIMIT, p: (x) => x >= 0 && x <= 1,
    lambda: (x) => x >= 0 && x <= LIMIT, nu: (x) => x > 0 && x <= LIMIT,
  };
  return PARAMS[d].find((name, i) => !ok[name](v[i]!)) ?? null;
}

/** Dichte, bei ganzzahligen Verteilungen P(X = x). */
export function density(d: Dist, v: number[], x: number): number {
  if (!Number.isFinite(x)) return Number.isNaN(x) ? NaN : 0;
  const [a, b] = v as [number, number];
  switch (d) {
    case 'normal': return Math.exp(-(((x - a) / b) ** 2) / 2) / (b * Math.sqrt(TAU));
    case 'binomial': return Number.isInteger(x) && x >= 0 && x <= a ? binomial(x, a, b, 1 - b) : 0;
    case 'poisson': return Number.isInteger(x) && x >= 0 ? poisson(x, a) : 0;
    case 't': {
      const s = (x * x) / a;
      return Math.exp(stirling((a + 1) / 2) - stirling(a / 2) - deviance(a / 2, (a + 1) / 2) - (a * Math.log1p(s)) / 2) / Math.sqrt(TAU * (1 + s));
    }
    case 'chi2':
      if (x < 0) return 0;
      if (x === 0) return a < 2 ? Infinity : a === 2 ? 0.5 : 0;
      return a < 2 ? (poisson(a / 2, x / 2) * a) / 2 / x : poisson(a / 2 - 1, x / 2) / 2;
  }
}

/** [P(X ≤ x), P(X > x)] */
export function cdf(d: Dist, v: number[], x: number): Tails {
  if (Number.isNaN(x)) return [NaN, NaN];
  if (x === Infinity) return [1, 0];
  if (x === -Infinity) return [0, 1];
  const [a, b] = v as [number, number];
  const mirror = (z: number, upper: number): Tails => (z > 0 ? [1 - upper, upper] : [upper, 1 - upper]);
  switch (d) {
    case 'normal': { const z = (x - a) / b; return mirror(z, gamma(0.5, (z * z) / 2)[1] / 2); }
    case 't': { const s = x * x; return mirror(x, beta(a / 2, 0.5, a / (a + s), s / (a + s))[0] / 2); }
    case 'chi2': return gamma(a / 2, x / 2);
    case 'binomial': {
      const k = Math.floor(x);
      return k < 0 ? [0, 1] : k >= a ? [1, 0] : beta(a - k, k + 1, 1 - b, b);
    }
    case 'poisson': { const k = Math.floor(x); return k < 0 ? [0, 1] : a === 0 ? [1, 0] : (gamma(k + 1, a).reverse() as Tails); }
  }
}

/** P(a ≤ X ≤ b), beide Grenzen gehören dazu. */
export function interval(d: Dist, v: number[], a: number, b: number): number {
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  const discrete = isDiscrete(d);
  const from = discrete ? Math.ceil(a) : a;
  const to = discrete ? Math.floor(b) : b;
  if (from > to) return 0;
  if (discrete && to - from < 200) {
    let sum = 0;
    for (let k = from; k <= to; k++) sum += density(d, v, k);
    return Math.min(1, sum);
  }
  const lo = cdf(d, v, discrete ? from - 1 : from);
  const hi = cdf(d, v, to);
  return Math.max(0, lo[0] > 0.5 ? lo[1] - hi[1] : hi[0] - lo[0]);
}

/** Kleinstes x mit P(X ≤ x) ≥ p. */
export function quantile(d: Dist, v: number[], p: number): number {
  if (!(p >= 0 && p <= 1)) return NaN;
  const [a, b] = v as [number, number];
  if (isDiscrete(d)) {
    if (p === 0) return 0;
    if (p === 1) return d === 'binomial' ? a : a === 0 ? 0 : Infinity;
    // Kleiner Spielraum, damit P(X ≤ k) = p trotz Rundung noch zählt.
    const enough = (k: number) => cdf(d, v, k)[0] >= p * (1 - 1e-14);
    let lo = -1;
    let hi = d === 'binomial' ? a : 1;
    if (d === 'poisson') while (!enough(hi)) hi *= 2;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (enough(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  }
  if (p === 0) return d === 'chi2' ? 0 : -Infinity;
  if (p === 1) return Infinity;
  if (d === 'normal') return p === 0.5 ? a : a + b * solve('normal', [0, 1], p);
  return d === 't' && p === 0.5 ? 0 : solve(d, v, p);
}

/** Newton-Schritte, die nie aus der eingeschlossenen Stelle herausspringen. */
function solve(d: Dist, v: number[], p: number): number {
  // Symmetrische Verteilungen immer im kleinen Rand lösen.
  if (d !== 'chi2' && p > 0.5) return -solve(d, v, 1 - p);
  // Vorzeichen von F(x) − p, gerechnet im kleineren Rand.
  const error = (x: number) => { const [l, u] = cdf(d, v, x); return p <= 0.5 ? l - p : 1 - p - u; };
  let lo: number;
  let hi: number;
  if (d === 'chi2') {
    hi = v[0]!;
    while (error(hi) < 0) hi *= 2;
    lo = hi / 2;
    while (error(lo) > 0 && lo > 1e-300) lo /= 2;
  } else {
    lo = -1;
    while (error(lo) > 0 && lo > -1e300) lo *= 2;
    hi = lo === -1 ? 0 : lo / 2;
  }
  let x = (lo + hi) / 2;
  for (let i = 0; i < 200; i++) {
    const e = error(x);
    if (e === 0) return x;
    if (e < 0) lo = x;
    else hi = x;
    let next = x - e / density(d, v, x);
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    if (Math.abs(next - x) <= 1e-16 * Math.abs(x) || next === x) return next;
    x = next;
  }
  return x;
}
