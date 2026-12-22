import type { Window } from '../core/analysis';

/** Bildausschnitt des Graphen: Mitte und Einheiten je Pixel, für jede Achse eigene. */
export interface Camera { x: number; y: number; sx: number; sy: number }
export interface Size { w: number; h: number }
export type Axis = 'both' | 'x' | 'y';
export const HOME = { x: 0, y: 0, width: 12 };

export const home = (s: Size): Camera => ({ x: HOME.x, y: HOME.y, sx: HOME.width / s.w, sy: HOME.width / s.w });
export const framed = (w: Window, s: Size): Camera => ({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2, sx: (w.x1 - w.x0) / s.w, sy: (w.y1 - w.y0) / s.h });
export const toWorld = (c: Camera, s: Size, px: number, py: number) => ({
  x: c.x + (px - s.w / 2) * c.sx,
  y: c.y - (py - s.h / 2) * c.sy,
});
export const toPixel = (c: Camera, s: Size, x: number, y: number) => ({
  px: s.w / 2 + (x - c.x) / c.sx,
  py: s.h / 2 - (y - c.y) / c.sy,
});
export const pan = (c: Camera, dx: number, dy: number): Camera => ({ ...c, x: c.x - dx * c.sx, y: c.y + dy * c.sy });

const limit = (v: number) => Math.min(1e6, Math.max(1e-8, v));
/** Zoomt so, dass die Stelle unter dem Zeiger stehen bleibt. factor < 1 vergrößert. */
export function zoomAt(c: Camera, s: Size, px: number, py: number, factor: number, axis: Axis = 'both'): Camera {
  const next = { ...c, sx: axis === 'y' ? c.sx : limit(c.sx * factor), sy: axis === 'x' ? c.sy : limit(c.sy * factor) };
  const before = toWorld(c, s, px, py);
  const after = toWorld(next, s, px, py);
  return { ...next, x: c.x + before.x - after.x, y: c.y + before.y - after.y };
}

/** Ein Stück k (0 bis 1) auf dem Weg zum Ziel. Die Mitte folgt dem Maßstab, so bleibt der Punkt unter dem Zeiger auch unterwegs stehen. */
export function glide(c: Camera, goal: Camera, k: number): Camera {
  const axis = (at: number, to: number, s: number, end: number): [number, number] => {
    const next = Math.abs(s / end - 1) < 1e-9 ? end : s * (end / s) ** k;
    const left = next === end || s === end ? 1 - k : (next - end) / (s - end);
    return [to + (at - to) * left, next];
  };
  const [x, sx] = axis(c.x, goal.x, c.sx, goal.sx);
  const [y, sy] = axis(c.y, goal.y, c.sy, goal.sy);
  return { x, y, sx, sy };
}
/** So nah am Ziel, dass kein Pixel mehr anders wäre. */
export const settledAt = (c: Camera, goal: Camera, s: Size): boolean =>
  Math.abs(c.x - goal.x) < goal.sx * 0.05 && Math.abs(c.y - goal.y) < goal.sy * 0.05 && Math.abs(c.sx / goal.sx - 1) * s.w < 0.1 && Math.abs(c.sy / goal.sy - 1) * s.h < 0.1;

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

/** In wie viele Teile kleine Teilstriche einen Gitterabstand teilen: 1 in Zehntel, 2 in Viertel, 5 in Fünftel. */
export const minorSteps = (step: number): number => ({ 1: 10, 2: 4, 5: 5 })[Math.round(step / 10 ** Math.floor(Math.log10(step) + 1e-9))] ?? 10;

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
