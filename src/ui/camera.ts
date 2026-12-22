/** Bildausschnitt des Graphen: Mitte und Einheiten je Pixel. */
export interface Camera { x: number; y: number; scale: number }
export interface Size { w: number; h: number }
export const HOME = { x: 0, y: 0, width: 12 };

export const toWorld = (c: Camera, s: Size, px: number, py: number) => ({
  x: c.x + (px - s.w / 2) * c.scale,
  y: c.y - (py - s.h / 2) * c.scale,
});
export const toPixel = (c: Camera, s: Size, x: number, y: number) => ({
  px: s.w / 2 + (x - c.x) / c.scale,
  py: s.h / 2 - (y - c.y) / c.scale,
});
export const pan = (c: Camera, dx: number, dy: number): Camera => ({ ...c, x: c.x - dx * c.scale, y: c.y + dy * c.scale });

/** Zoomt so, dass die Stelle unter dem Zeiger stehen bleibt. factor < 1 vergrößert. */
export function zoomAt(c: Camera, s: Size, px: number, py: number, factor: number): Camera {
  const scale = Math.min(1e6, Math.max(1e-8, c.scale * factor));
  const before = toWorld(c, s, px, py);
  const after = toWorld({ ...c, scale }, s, px, py);
  return { x: c.x + before.x - after.x, y: c.y + before.y - after.y, scale };
}

export type WheelMove = { kind: 'zoom'; factor: number } | { kind: 'pan'; dx: number; dy: number };
export interface WheelLike { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; shiftKey: boolean; wheelDeltaY?: number }

/**
 * Mausrad zoomt. Auf dem Touchpad verschieben zwei Finger, Auf- und Zuziehen (kommt als Strg+Rad an) zoomt.
 * `lastPad`: das vorige Ereignis derselben Geste kam vom Touchpad.
 */
export function readWheel(e: WheelLike, lastPad: boolean): WheelMove {
  const notch = e.deltaX === 0 && Math.abs(e.wheelDeltaY ?? 0) >= 120 && Math.abs(e.wheelDeltaY ?? 0) % 120 === 0;
  const mouse = e.deltaMode !== 0 || (notch && !lastPad);
  if (e.ctrlKey && !mouse) return { kind: 'zoom', factor: Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.011) };
  if (mouse) return e.shiftKey ? { kind: 'pan', dx: -Math.sign(e.deltaY) * 60, dy: 0 } : { kind: 'zoom', factor: 1.2 ** Math.sign(e.deltaY) };
  return { kind: 'pan', dx: -e.deltaX, dy: -e.deltaY };
}

/** Schöner Abstand der Gitterlinien: 1, 2 oder 5 mal Zehnerpotenz. */
export function gridStep(scale: number, minPx: number): number {
  const raw = scale * minPx;
  const p = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5].find((k) => k * p >= raw) ?? 10) * p;
}

/** Hängen zwei Stellen zusammen? Schrumpft der Abstand beim Halbieren nicht, liegt dazwischen ein Sprung oder Pol. */
function connected(f: (x: number) => number, a: number, ya: number, b: number, yb: number): boolean {
  const start = Math.abs(yb - ya);
  for (let i = 0; i < 26; i++) {
    const m = (a + b) / 2;
    const y = f(m);
    if (!Number.isFinite(y) || Math.abs(y - ya) + Math.abs(yb - y) > start * 1e3) return false;
    if (Math.abs(y - ya) > Math.abs(yb - y)) [b, yb] = [m, y];
    else [a, ya] = [m, y];
    if (Math.abs(yb - ya) < start * 0.05) return true;
  }
  return false;
}

/** Kurve als zusammenhängende Stücke. `coarse`: ab diesem Höhenunterschied wird auf Sprünge geprüft. */
export function curve(f: (x: number) => number, x0: number, x1: number, steps: number, coarse: number): [number, number][][] {
  const out: [number, number][][] = [];
  let part: [number, number][] = [];
  const dx = (x1 - x0) / steps;
  /** Letzte berechenbare Stelle am Rand des Definitionsbereichs. */
  const edge = (good: number, bad: number): [number, number] => {
    for (let i = 0; i < 45; i++) {
      const m = (good + bad) / 2;
      if (Number.isFinite(f(m))) good = m;
      else bad = m;
    }
    return [good, f(good)];
  };
  let lx = x0;
  let ly = f(x0);
  if (Number.isFinite(ly)) part.push([lx, ly]);
  for (let i = 1; i <= steps; i++) {
    const x = x0 + i * dx;
    const y = f(x);
    const was = Number.isFinite(ly);
    if (Number.isFinite(y)) {
      if (!was) part.push(edge(x, lx));
      else if (Math.abs(y - ly) > coarse && !connected(f, lx, ly, x, y)) {
        out.push(part);
        part = [];
      }
      part.push([x, y]);
    } else if (was) {
      part.push(edge(lx, x));
      out.push(part);
      part = [];
    }
    [lx, ly] = [x, y];
  }
  if (part.length) out.push(part);
  return out;
}

export interface Point { x: number; y: number; kind: 'zero' | 'extremum' | 'cross' }

function bisect(f: (x: number) => number, a: number, b: number): number | null {
  let fa = f(a);
  for (let i = 0; i < 60; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (!Number.isFinite(fm)) return null;
    if (fm === 0) return m;
    if (Math.sign(fm) === Math.sign(fa)) [a, fa] = [m, fm];
    else b = m;
  }
  return (a + b) / 2;
}

/** Nullstellen, Hoch- und Tiefpunkte und Schnittpunkte im sichtbaren Bereich. */
export function specialPoints(fs: ((x: number) => number)[], x0: number, x1: number, steps = 400): Point[] {
  const out: Point[] = [];
  const dx = (x1 - x0) / steps;
  const tidy = (v: number) => (Math.abs(v) < dx * 1e-6 ? 0 : v);
  const scan = (g: (x: number) => number, height: (x: number) => number, kind: Point['kind']) => {
    // Leicht versetzt abtasten, damit Nullstellen bei glatten Zahlen zwischen zwei Stellen liegen.
    let x = x0 + dx * 0.3819;
    let a = g(x);
    let size = Math.abs(a);
    const found: Point[] = [];
    for (let i = 1; i < steps; i++, x += dx) {
      const b = g(x + dx);
      size = Math.max(Math.abs(a), Math.abs(b));
      if (a * b < 0) {
        const r = bisect(g, x, x + dx);
        // An Polstellen wechselt das Vorzeichen auch, der Wert wird dort aber nicht klein.
        if (r !== null && Math.abs(g(r)) <= size * 1e-3 && Number.isFinite(height(r))) found.push({ x: tidy(r), y: tidy(height(r)), kind });
      }
      a = b;
    }
    // Zu dicht gedrängte Punkte helfen niemandem; die der anderen Kurven bleiben.
    if (found.length <= 24) out.push(...found);
  };
  const h = dx * 0.01;
  fs.forEach((f, i) => {
    scan(f, () => 0, 'zero');
    scan((x) => (f(x + h) - f(x - h)) / (2 * h), f, 'extremum');
    fs.slice(i + 1).forEach((g) => scan((x) => f(x) - g(x), f, 'cross'));
  });
  return out;
}
