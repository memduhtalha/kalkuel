/** Schritt 1, 2 oder 5 mal Zehnerpotenz, mindestens `least` groß. */
export function niceStep(least: number): number {
  const p = 10 ** Math.floor(Math.log10(least));
  return [1, 2, 5, 10].find((m) => m * p >= least * (1 - 1e-9))! * p;
}
/** Nummern der Teilstriche zwischen x−r und x+r. Weit draußen kennt Number keine Einerschritte mehr, deshalb wird gezählt statt erhöht. */
export function ticks(x: number, r: number, minor: number): number[] {
  const first = Math.ceil((x - r) / minor);
  const count = Math.min(400, Math.floor((x + r) / minor) - first + 1);
  return Number.isFinite(first) && count > 0 ? [...new Set(Array.from({ length: count }, (_, i) => first + i))] : [];
}
