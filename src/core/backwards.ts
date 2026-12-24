/** Rückwärts: Welche Zahl braucht die Rechnung, damit `target` herauskommt? Die nächste Lösung zu `start`, sonst null. */
export function solveFor(f: (n: number) => number, start: number, target: number): number | null {
  const g = (n: number) => f(n) - target;
  const scale = Math.max(1, Math.abs(target));
  if (Math.abs(g(start)) <= 1e-12 * scale) return start;
  const root = (a: number, b: number): number | null => {
    let [lo, hi, low] = [a, b, g(a)];
    for (let i = 0; i < 200 && Math.abs(hi - lo) > 1e-15 * Math.max(1, Math.abs(hi)); i++) {
      const mid = (lo + hi) / 2;
      const m = g(mid);
      if (!Number.isFinite(m)) return null;
      if (m === 0) return mid;
      if (Math.sign(m) === Math.sign(low)) [lo, low] = [mid, m]; else hi = mid;
    }
    const n = (lo + hi) / 2;
    // An einer Polstelle wechselt auch das Vorzeichen, dort ist aber nichts zu holen.
    return Math.abs(g(n)) <= 1e-6 * scale ? n : null;
  };
  const sides = [{ at: start, dir: 1 }, { at: start, dir: -1 }];
  let step = Math.max(Math.abs(start), 1) * 1e-3;
  for (let i = 0; i < 90; i++, step *= 1.35) {
    for (const s of sides) {
      const next = Math.max(0, s.at + s.dir * step);
      if (next === s.at) continue;
      const [a, b] = [g(s.at), g(next)];
      if (b === 0) return next;
      if (Number.isFinite(a) && Number.isFinite(b) && Math.sign(a) !== Math.sign(b)) { const n = root(s.at, next); if (n !== null) return n; }
      s.at = next;
    }
  }
  return null;
}
/** Die kürzeste Zahl, mit der das Ziel auf `tolerance` genau getroffen wird. */
export function shortest(f: (n: number) => number, n: number, target: number, tolerance: number): number {
  for (let digits = 0; digits <= 10; digits++) {
    const short = Number(n.toFixed(digits));
    if (Math.abs(f(short) - target) <= tolerance) return short;
  }
  return Number(n.toPrecision(12));
}
/** Ziel eine Stelle weiter: rastet auf runde Werte ein, aus 57,12 wird 58. */
export function nudgeGoal(value: number, place: number, by: number): number {
  const unit = 10 ** place;
  const next = by > 0 ? Math.floor(value / unit + 1e-9) + by : Math.ceil(value / unit - 1e-9) + by;
  return Number((next * unit).toFixed(Math.max(0, -place)));
}
