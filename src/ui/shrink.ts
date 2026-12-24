/**
 * Lange Ergebnisse passen sich an: erst kleiner, und wenn das nicht reicht, läuft der Rand aus,
 * damit niemand eine abgeschnittene Zahl für die ganze hält. Verschieben kann man sie weiterhin.
 */
const SMALLEST = 0.55;
export function fit(root: Element | null, shrink: string, others: string): void {
  if (!root) return;
  const small = [...root.querySelectorAll<HTMLElement>(shrink)];
  const all = [...small, ...root.querySelectorAll<HTMLElement>(others)];
  // Erst alles zurücksetzen, dann alles messen, dann alles setzen: sonst rechnet der Browser für jede Zeile neu.
  for (const el of small) el.style.removeProperty('--fit');
  const ratio = small.map((el) => el.clientWidth / el.scrollWidth);
  small.forEach((el, i) => { if (ratio[i]! < 1) el.style.setProperty('--fit', String(Math.max(SMALLEST, ratio[i]! * 0.97))); });
  const wide = all.map((el) => el.scrollWidth > el.clientWidth + 2);
  all.forEach((el, i) => el.classList.toggle('cut', wide[i]));
}
