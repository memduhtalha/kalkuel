export interface Frame { x0: number; x1: number; y0: number; y1: number }
/** Ausschnitt, der alle Lösungen mit etwas Rand zeigt; die Höhe richtet sich nach den Kurven dazwischen. */
export function frameFor(at: number[], left: (x: number) => number, right: (x: number) => number): Frame {
  const [a, b] = [Math.min(...at), Math.max(...at)];
  const room = b > a ? (b - a) : Math.max(2, Math.abs(a) * 0.6);
  const [x0, x1] = [a - room, b + room];
  const ys = Array.from({ length: 61 }, (_, i) => x0 + (i / 60) * (x1 - x0)).flatMap((x) => [left(x), right(x)]).filter(Number.isFinite).sort((p, q) => p - q);
  // Pole sollen den Ausschnitt nicht aufreißen, die Schnittpunkte aber immer darin liegen.
  const hits = at.map(left).filter(Number.isFinite);
  const low = Math.min(ys[Math.floor(ys.length * 0.08)] ?? 0, ...hits);
  const high = Math.max(ys[Math.ceil(ys.length * 0.92) - 1] ?? 0, ...hits);
  const pad = (high - low) * 0.15 || 1;
  return { x0, x1, y0: low - pad, y1: high + pad };
}
