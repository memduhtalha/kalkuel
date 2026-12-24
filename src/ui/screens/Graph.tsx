import type { MathfieldElement } from 'mathlive';
import { computed, effect, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { area, derivative, differentiate, exactly, type F, fit, type Mark, type MarkKind, marks, tangent } from '../../core/analysis';
import type { Expr } from '../../core/ast';
import { evalFast } from '../../core/fast';
import { approxText, numberFormat } from '../../core/format';
import { parse } from '../../core/parse';
import { readValue } from '../../core/values';
import type { Answer, Solved } from '../../engine/client';
import { t } from '../../i18n';
import { openMode } from '../act';
import { type Axis, type Camera, curve as trail, framed, glide, gridStep, home, pan, readWheel, settledAt, type Size, toPixel, toWorld, zoomAt } from '../camera';
import { focusNow, resetTyping } from '../field';
import { focusStop } from '../nav';
import { Line } from '../kit';
import { MathInput, readLatex } from '../MathInput';
import { type Soft, type SoftKeys, useSoft } from '../soft';
import { angle, engine, engineState, env, functions, persisted, say, screenTheme, sheet, theme } from '../state';
import { subject } from '../subject';
import { getField, onCommand, setField, textField } from '../target';
import { Tex } from '../Tex';
import { Field } from './parts';
import './graph.css';

const NAMES = ['f', 'g', 'h', 'k'];
const MOST = 4;
type Relation = '' | '>' | '<';
type View = 'main' | 'input' | 'zoom' | 'points' | 'area' | 'sliders';
interface Knob { v: number; r: number }
interface Setup { derive: number[]; shade: Relation[]; tangent: boolean; knobs: Record<string, Knob> }
const setup = persisted<Setup>('graph', { derive: [], shade: [], tangent: false, knobs: {} });
const change = (part: Partial<Setup>) => { setup.value = { ...setup.peek(), ...part }; };

/** `base` ist die Nummer der Funktion, zu der die Kurve gehört; `rough`: Ableitung nur aus Differenzen. */
interface Curve { name: string; base: number; derived: boolean; rough: boolean; f: F; expr: Expr; latex: string }

const view = signal<View>('main');
const trace = signal<{ curve: number; x: number; at: Mark | null }>({ curve: 0, x: 1, at: null });
const bounds = signal<{ a: number; b: number; hand: 'a' | 'b'; pair: number } | null>(null);
const axis = signal<Axis>('both');
const filter = signal<'all' | 'zero' | 'peak' | 'inflection' | 'cross'>('all');
const points = signal<Mark[]>([]);

/** Die Regler. Was gerade läuft, wird erst nach einer Pause gespeichert. */
export const knobs = signal<Record<string, Knob>>(setup.peek().knobs);
export const knob = (n: string): Knob => knobs.value[n] ?? { v: 1, r: 5 };
const live: Record<string, number> = {};
let saving = 0;
effect(() => {
  const now = knobs.value;
  for (const [n, k] of Object.entries(now)) live[n] = k.v;
  clearTimeout(saving);
  saving = window.setTimeout(() => { if (setup.peek().knobs !== now) change({ knobs: now }); }, 400);
});

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const high = (e: string) => [...e].map((c) => (/\d/.test(c) ? SUP[Number(c)] : c === '-' || c === '−' ? '⁻' : '')).join('');
/** Zahl mit `digits` gültigen Ziffern, unabhängig von festen Nachkommastellen. */
const show = (v: number, digits = 6) => approxText([String(Number(v.toPrecision(digits))), '0'], { ...numberFormat.value, mode: 'norm' }).replace(/\^(.+)$/, (_, e: string) => high(e));
/** Achsenzahl; große und kleine früher als Zehnerpotenz, damit sie schmal bleiben. */
function tick(v: number): string {
  const a = Math.abs(v);
  if (a < 1e6 && a >= 1e-4) return show(v);
  const e = Math.floor(Math.log10(a) + 1e-9);
  return `${show(v / 10 ** e, 4)}·10${high(String(e))}`;
}

const SERIES = new Set(['int', 'diff', 'sum', 'prod', 'lim']);
/** Freie Buchstaben: kleine und noch nicht belegte große. Sie werden zu Reglern. */
export function letters(e: Expr, out = new Set<string>()): Set<string> {
  if (e.t === 'sym' && e.n !== 'x') out.add(e.n);
  else if (e.t === 'var' && !env.value.vars[e.n]) out.add(e.n);
  for (const v of Object.values(e)) for (const x of Array.isArray(v) ? v : [v]) if (x && typeof x === 'object') letters(x as Expr, out);
  return out;
}
const has = (e: unknown, test: (x: Expr) => boolean): boolean => !!e && typeof e === 'object' && (Array.isArray(e) ? e.some((x) => has(x, test)) : ('t' in e && test(e as Expr)) || Object.values(e).some((x) => has(x, test)));
/** Ersetzt Buchstaben durch Formelbäume, zum Beispiel x durch √3. */
function put(e: Expr, by: Record<string, Expr>): Expr {
  if ((e.t === 'sym' || e.t === 'var') && by[e.n]) return by[e.n]!;
  const go = (v: unknown): unknown => (Array.isArray(v) ? v.map(go) : v && typeof v === 'object' ? put(v as Expr, by) : v);
  return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, go(v)])) as unknown as Expr;
}
const number = (v: number): Expr => ({ t: 'num', v: String(Number(v.toPrecision(12))) });

const model = computed(() => {
  const curves: Curve[] = [];
  const free = new Set<string>();
  const errors = functions.value.slice(0, MOST).map((raw, base): string | null => {
    if (!raw.trim()) return null;
    // „y = …“, „f(x) = …“ und „y > …“ sind auch erlaubt.
    const term = raw.replace(/^.*(=|\\(?:lt|gt|leq?|geq?)(?![a-z])|[<>≤≥])/s, '');
    const r = parse(readLatex(term));
    if (!r.ok) return t(r.error.message, r.error.args);
    if (has(r.value, (x) => SERIES.has(x.t))) return t('Integrale, Ableitungen, Summen und Grenzwerte kann der Graph nicht zeichnen.');
    if (has(r.value, (x) => x.t === 'sym' && x.n === 'y')) return t('Nutze x als Variable.');
    const own = [...letters(r.value)];
    own.forEach((n) => { free.add(n); live[n] ??= 1; });
    const e = { ...env.value, vars: { ...env.value.vars, ...Object.fromEntries(own.map((n) => [n, { t: 'sym', n } as Expr])) } };
    const a = angle.value;
    const of = (tree: Expr): F => (x) => { live.x = x; return evalFast(tree, e, a, live); };
    const f = of(r.value);
    if (!own.length && ![...Array(41).keys()].some((i) => Number.isFinite(f(-10.013 + i * 0.5))) && ![0.001, 25.3, 1000.7].some((x) => Number.isFinite(f(x)))) return t('Das lässt sich hier nicht zeichnen. Nutze x als Variable.');
    curves.push({ name: NAMES[base]!, base, derived: false, rough: false, f, expr: r.value, latex: term });
    if (setup.value.derive.includes(base)) {
      const d = differentiate(r.value, a);
      const g = d ? of(d) : derivative(f);
      curves.push({ name: `${NAMES[base]}′`, base, derived: true, rough: !d, f: (x) => (Number.isFinite(f(x)) ? g(x) : NaN), expr: r.value, latex: term });
    }
    return null;
  });
  return { curves, errors, letters: [...free].sort() };
});
const current = (): Curve | undefined => model.value.curves[Math.min(trace.value.curve, model.value.curves.length - 1)];
const index = () => Math.max(0, Math.min(trace.peek().curve, model.peek().curves.length - 1));

/** Besondere Punkte; Ableitungen einzeln, ihre Schnittpunkte mit anderen Kurven interessieren niemanden. */
function search(x0: number, x1: number): Mark[] {
  const { curves } = model.peek();
  const found = marks(curves.map((c) => (c.derived ? null : c.f)), x0, x1);
  curves.forEach((c, i) => { if (c.derived) found.push(...marks(curves.map((o, k) => (k === i ? o.f : null)), x0, x1).filter((m) => !c.rough || m.kind === 'zero' || m.kind === 'intercept')); });
  return found.sort((a, b) => a.x - b.x);
}
const on = (m: Mark, i: number) => m.curve === i || m.other === i;
/** Der besondere Punkt einer Kurve genau an der Stelle x. */
const markAt = (i: number, x: number) => points.peek().find((m) => on(m, i) && Math.abs(m.x - x) <= 1e-9 * Math.max(1, Math.abs(x))) ?? null;
const KIND: Record<MarkKind, () => string> = {
  zero: () => t('Nullstelle'), max: () => t('Hochpunkt'), min: () => t('Tiefpunkt'), inflection: () => t('Wendepunkt'), cross: () => t('Schnittpunkt'), intercept: () => t('y-Achse'),
};

/** Alle Paare für die Fläche: jede Kurve mit der Achse, dann je zwei Kurven. */
const pairs = computed<[number, number | null][]>(() => {
  const all = model.value.curves;
  return [...all.map((_, i) => [i, null] as [number, null]), ...all.flatMap((c, i) => all.flatMap((d, k) => (k > i && !c.derived && !d.derived ? [[i, k] as [number, number]] : [])))];
});
const region = computed(() => {
  void knobs.value;
  const b = bounds.value;
  const pair = b && pairs.value[b.pair % Math.max(1, pairs.value.length)];
  if (!b || !pair) return null;
  const [f, g] = [model.value.curves[pair[0]]!, pair[1] === null ? null : model.value.curves[pair[1]]!];
  const [lo, hi] = [Math.min(b.a, b.b), Math.max(b.a, b.b)];
  return { pair, f, g, lo, hi, ...area(f.f, g?.f ?? null, lo, hi) };
});

const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
let now: Camera | null = null;
let goal: Camera | null = null;
interface Stage { size: Size; top: number; go: (to: Camera, smooth?: boolean) => void; draw: (bases: number[]) => void; picture: () => Promise<Blob> }
let stage: Stage | null = null;

const bake = (e: Expr) => put(e, Object.fromEntries([...letters(e)].map((n) => [n, number(live[n] ?? 1)])));

/** Schraffiert eine Fläche; `dir` −1 neigt die Striche andersherum. */
function hatch(ctx: CanvasRenderingContext2D, shape: Path2D, size: Size, color: string, gap: number, dir = 1): void {
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.globalAlpha = 0.1;
  ctx.fillRect(0, 0, size.w, size.h);
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -size.h; x < size.w + size.h; x += gap) { ctx.moveTo(x, dir > 0 ? size.h : 0); ctx.lineTo(x + size.h, dir > 0 ? 0 : size.h); }
  ctx.stroke();
  ctx.restore();
}

/** Die Terme, wie sie zuletzt fertig gezeichnet waren. */
let drawn: string[] = functions.peek();
const incoming = new Set<string>();
/** Aus Rechnen oder Lösen: Dieser Term soll gleich gewählt und ganz im Bild sein, auch wenn er schon da war. */
export const arrive = (term: string): void => { incoming.add(term); };
/** Nummern der Funktionen, die von außen neu dazukamen. */
export function arrivals(all: string[], before: string[], sent: ReadonlySet<string>): number[] {
  const pick = (test: (f: string) => boolean) => all.flatMap((f, i) => (f.trim() && test(f) ? [i] : []));
  const asked = pick((f) => sent.has(f));
  return asked.length ? asked : pick((f) => !before.includes(f));
}

/** Beide Seiten einer Gleichung: Es geht um die Schnittpunkte, nicht um die Nullstellen der einzelnen Seiten. null: es gibt keine. */
export function around(f: F, g: F): { x0: number; x1: number; y0: number; y1: number } | null {
  const wide = fit([(x) => f(x) - g(x)], 1);
  const at = marks([f, g], wide.x0, wide.x1).filter((m) => m.kind === 'cross');
  if (!at.length) return null;
  const [l, r] = [Math.min(...at.map((m) => m.x)), Math.max(...at.map((m) => m.x))];
  const pad = r > l ? (r - l) * 0.35 : Math.max(3, Math.abs(l) * 0.6);
  // Zwischen den Schnittpunkten soll alles zu sehen sein, außer es läuft dort ins Unendliche.
  const inner = [f, g].flatMap((k) => Array.from({ length: 81 }, (_, i) => k(l + ((r - l) * i) / 80))).filter(Number.isFinite).sort((a, b) => a - b);
  const ys = [0, ...at.map((m) => m.y), ...inner.slice(Math.ceil(inner.length * 0.02), Math.floor(inner.length * 0.98) || 1)];
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  const high = (hi - lo || 4) * 0.25;
  return { x0: l - pad, x1: r + pad, y0: lo - high, y1: hi + high };
}

const fitted = (curves: Curve[], size: Size, top: number) => framed(fit(curves.filter((k) => !k.derived).map((k) => k.f), size.w / (size.h - top)), size, top);

function mount(c: HTMLCanvasElement): () => void {
  const ctx = c.getContext('2d')!;
  let size: Size = { w: 1, h: 1 };
  let frame = 0;
  let idle = 0;
  let last = 0;
  let version = 0;
  let paths: { stamp: string; parts: [number, number][][][] } = { stamp: '', parts: [] };
  /** Welche Kurven sich gerade von links nach rechts zeichnen (null: alle) und seit wann. */
  let drawing: { bases: number[] | null; since: number } | null = { bases: null, since: 0 };
  const guests = arrivals(functions.peek(), drawn, incoming);
  incoming.clear();
  /** Der Neuzugang, solange die Haarlinie noch nicht auf ihm steht. */
  let guest = model.peek().curves.findIndex((k) => k.base === guests[0] && !k.derived);
  if (guest >= 0) { goal = now = null; trace.value = { curve: guest, x: 0, at: null }; }

  const paint = (to: CanvasRenderingContext2D, reveal: number, bases: number[] | null) => {
    const g = to;
    const cam = now!;
    const css = getComputedStyle(c);
    const color = (n: string) => css.getPropertyValue(`--${n}`).trim();
    const [paper, ink, soft, line, hot] = ['paper', 'ink', 'soft', 'line', 'hot'].map(color) as [string, string, string, string, string];
    const dpr = c.width / size.w;
    const hair = Math.max(1, Math.round(dpr)) / dpr;
    /** Linien auf ganzen Gerätepixeln, sonst verschwimmen sie. */
    const crisp = (v: number) => (Math.round(v * dpr) + (Math.round(hair * dpr) % 2) / 2) / dpr;
    const at = (x: number, y: number) => toPixel(cam, size, x, y);
    const clamp = (v: number) => Math.max(-1e4, Math.min(1e4, v));
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const font = Math.min(14, Math.max(10.5, parseFloat(css.fontSize) * 0.78));
    g.font = `${font}px ${css.fontFamily}`;
    const from = toWorld(cam, size, 0, size.h);
    const end = toWorld(cam, size, size.w, 0);
    let stepX = gridStep(cam.sx, 48);
    // Lange Zahlen brauchen einen weiteren Abstand.
    for (let i = 0; i < 6; i++) {
      const widest = Math.max(...[from.x, end.x].map((v) => g.measureText(tick((Math.round(v / stepX) || 1) * stepX)).width));
      if (widest + 14 <= stepX / cam.sx) break;
      stepX = gridStep(stepX * 1.01, 1);
    }
    const stepY = gridStep(cam.sy, 38);
    const all = (lo: number, hi: number, step: number) => Array.from({ length: Math.max(0, Math.floor(hi / step) - Math.ceil(lo / step) + 1) }, (_, i) => Math.ceil(lo / step) + i);
    const xs = all(from.x, end.x, stepX);
    const ys = all(from.y, end.y, stepY);
    g.lineWidth = hair;
    g.strokeStyle = line;
    g.globalAlpha = 0.6;
    g.beginPath();
    for (const k of xs) { const x = crisp(at(k * stepX, 0).px); g.moveTo(x, 0); g.lineTo(x, size.h); }
    for (const k of ys) { const y = crisp(at(0, k * stepY).py); g.moveTo(0, y); g.lineTo(size.w, y); }
    g.stroke();
    g.globalAlpha = 1;

    const { curves } = model.peek();
    const stamp = `${version}|${size.w}|${size.h}|${dpr}|${cam.x}|${cam.y}|${cam.sx}|${cam.sy}`;
    if (paths.stamp !== stamp) paths = { stamp, parts: curves.map((k) => trail(k.f, from.x, end.x, Math.round(size.w * Math.min(2, dpr)), cam.sy * 3).map((p) => p.map(([x, y]): [number, number] => { const q = at(x, y); return [q.px, clamp(q.py)]; }))) };

    curves.forEach((k, i) => {
      const side = setup.peek().shade[k.base];
      if (!side || k.derived) return;
      const shape = new Path2D();
      for (const p of paths.parts[i]!) {
        if (p.length < 2) continue;
        const edge = side === '>' ? -1e4 : 1e4;
        shape.moveTo(p[0]![0], edge);
        p.forEach(([x, y]) => shape.lineTo(x, y));
        shape.lineTo(p.at(-1)![0], edge);
        shape.closePath();
      }
      hatch(g, shape, size, color(`plot${k.base + 1}`), 9 + k.base * 2, k.base % 2 ? -1 : 1);
    });

    const r = view.peek() === 'area' ? region.peek() : null;
    if (r && r.status === 'ok' && r.lo < r.hi) {
      const stops = [r.lo, ...r.cuts, r.hi];
      stops.slice(1).forEach((b, i) => {
        const a = stops[i]!;
        const shape = new Path2D();
        const n = Math.max(2, Math.min(600, Math.ceil((b - a) / cam.sx)));
        const xsHere = Array.from({ length: n + 1 }, (_, j) => a + ((b - a) * j) / n);
        const y = (f: F, x: number) => { const v = f(x); return clamp(at(0, Number.isFinite(v) ? v : 0).py); };
        xsHere.forEach((x, j) => (j ? shape.lineTo(clamp(at(x, 0).px), y(r.f.f, x)) : shape.moveTo(clamp(at(x, 0).px), y(r.f.f, x))));
        xsHere.reverse().forEach((x) => shape.lineTo(clamp(at(x, 0).px), r.g ? y(r.g.f, x) : at(0, 0).py));
        shape.closePath();
        const m = (a + b) / 2;
        hatch(g, shape, size, color(`plot${r.f.base + 1}`), 7, r.f.f(m) >= (r.g ? r.g.f(m) : 0) ? 1 : -1);
      });
    }

    // Wandert eine Achse aus dem Bild, bleiben ihre Zahlen am Rand stehen.
    const zero = at(0, 0);
    const ax = crisp(Math.max(0, Math.min(size.w - hair, zero.px)));
    const ay = crisp(Math.max(0, Math.min(size.h - hair, zero.py)));
    const up = ay > size.h - font * 2 ? -1 : 1;
    const out = ax > size.w - 40 ? -1 : 1;
    g.strokeStyle = soft;
    g.beginPath();
    g.moveTo(0, ay); g.lineTo(size.w, ay);
    g.moveTo(ax, 0); g.lineTo(ax, size.h);
    g.stroke();
    g.lineJoin = 'round';
    const write = (s: string, x: number, y: number, fill = soft) => { g.lineWidth = 3.5; g.strokeStyle = paper; g.strokeText(s, x, y); g.fillStyle = fill; g.fillText(s, x, y); };
    g.textAlign = 'center';
    for (const k of xs) {
      const s = tick(k * stepX);
      const { px } = at(k * stepX, 0);
      const half = g.measureText(s).width / 2 + 3;
      if (k && px > half && px < size.w - half) write(s, px, up > 0 ? ay + font + 4 : ay - 7);
    }
    g.textAlign = out > 0 ? 'left' : 'right';
    for (const k of ys) { const { py } = at(0, k * stepY); if (k && py > font && py < size.h - 4) write(tick(k * stepY), ax + out * 6, py + font * 0.35); }

    const mine = index();
    const bold = Math.min(3, Math.max(1.8, size.w / 190));
    curves.forEach((k, i) => {
      g.save();
      if (reveal < 1 && (!bases || bases.includes(k.base))) { g.beginPath(); g.rect(0, 0, size.w * reveal, size.h); g.clip(); }
      g.strokeStyle = color(`plot${k.base + 1}`);
      g.lineWidth = i === mine ? bold + 0.5 : bold - 0.3;
      g.setLineDash(k.derived ? [7, 4] : []);
      g.beginPath();
      for (const p of paths.parts[i]!) p.forEach(([x, y], n) => (n ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
      g.restore();
    });

    const ring = (x: number, y: number, radius: number, edge: string, width: number) => { g.beginPath(); g.arc(x, y, radius, 0, 7); g.fillStyle = paper; g.fill(); g.strokeStyle = edge; g.lineWidth = width; g.stroke(); };
    if (reveal >= 1) for (const m of points.peek()) if (m.kind !== 'intercept') { const p = at(m.x, m.y); if (p.py > -9 && p.py < size.h + 9) ring(p.px, p.py, 3, on(m, mine) ? ink : soft, 1.4); }

    const rod = (x: number, fill: string, name?: string) => {
      const px = Math.round(at(x, 0).px * dpr) / dpr;
      const w = Math.max(1, Math.round(1.4 * dpr)) / dpr;
      g.fillStyle = fill;
      g.fillRect(px - w / 2, 0, w, size.h);
      if (name) { g.textAlign = 'left'; write(name, px + 5, font + 2, fill); }
    };
    if (view.peek() === 'area') {
      const b = bounds.peek();
      if (b) for (const n of ['a', 'b'] as const) if (n !== b.hand) rod(b[n], ink, n);
      if (b) rod(b[b.hand], hot, b.hand);
      return;
    }
    const { x, at: held } = trace.peek();
    const k = curves[mine];
    if (!k) return;
    const y = held?.y ?? k.f(x);
    if (setup.peek().tangent && Number.isFinite(y)) {
      const line2 = tangent(k.f, x);
      if (line2) {
        const [p, q] = [at(from.x, line2.m * from.x + line2.b), at(end.x, line2.m * end.x + line2.b)];
        g.strokeStyle = ink; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(p.px, Math.max(-1e6, Math.min(1e6, p.py))); g.lineTo(q.px, Math.max(-1e6, Math.min(1e6, q.py))); g.stroke();
      }
    }
    rod(reveal < 1 ? toWorld(cam, size, size.w * reveal, 0).x : x, hot);
    if (reveal < 1 || !Number.isFinite(y)) return;
    const p = at(x, y);
    if (p.py > -9 && p.py < size.h + 9) ring(p.px, p.py, 5.2, held ? hot : color(`plot${k.base + 1}`), 2.4);
  };

  const find = () => {
    if (!goal) return;
    points.value = search(toWorld(goal, size, 0, 0).x, toWorld(goal, size, size.w, 0).x);
    if (guest >= 0) {
      const mine = points.peek().filter((m) => on(m, guest));
      const first = (guests.length > 1 && mine.find((m) => m.kind === 'cross')) || (mine.find((m) => m.kind === 'zero') ?? mine.find((m) => m.kind === 'max' || m.kind === 'min'));
      if (first) trace.value = { curve: guest, x: first.x, at: first };
      guest = -1;
      return;
    }
    const { x, at } = trace.peek();
    const same = at ?? markAt(index(), x);
    if (same !== at) trace.value = { ...trace.peek(), at: same };
  };
  const loop = (time: number) => {
    frame = 0;
    if (size.w < 2 || !now || !goal) return;
    const dt = Math.min(50, last ? time - last : 16);
    if (now !== goal) now = settledAt(now, goal, size) ? goal : glide(now, goal, 1 - Math.exp(-dt / 65));
    if (drawing && !drawing.since) drawing.since = performance.now();
    const p = !drawing || calm() ? 1 : Math.min(1, (performance.now() - drawing.since) / 340);
    paint(ctx, 1 - (1 - p) ** 2, drawing?.bases ?? null);
    if (p === 1) drawing = null;
    last = now !== goal || p < 1 ? time : 0;
    if (last) schedule();
  };
  const schedule = () => { frame ||= requestAnimationFrame(loop); };
  /** So hoch liegt der Funktionsterm über der Zeichenfläche. */
  const top = () => parseFloat(getComputedStyle(c).fontSize) * 2.4;
  const later = () => { clearTimeout(idle); idle = window.setTimeout(find, 110); };
  const go = (to: Camera, smooth = true) => {
    goal = to;
    drawing = null;
    if (!smooth || calm()) now = to;
    schedule();
    later();
  };
  stage = {
    get size() { return size; },
    get top() { return top(); },
    go,
    draw: (bases) => { drawing = { bases, since: 0 }; schedule(); },
    // Mit Hintergrund, sonst ist das Bild in anderen Programmen durchsichtig.
    picture: () => {
      const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
      const g = copy.getContext('2d')!;
      g.fillStyle = getComputedStyle(c).getPropertyValue('--paper');
      g.fillRect(0, 0, copy.width, copy.height);
      g.drawImage(c, 0, 0);
      return new Promise((done, no) => copy.toBlob((b) => (b ? done(b) : no(new Error('leer'))), 'image/png'));
    },
  };

  const observer = new ResizeObserver(([e]) => {
    const box = e!.devicePixelContentBoxSize?.[0];
    size = { w: c.clientWidth, h: c.clientHeight };
    if (!size.w || !size.h) return;
    const css = c.getBoundingClientRect();
    // Genau ein Bildpunkt je Gerätepixel, sonst wird der Graph unscharf.
    const exact = (measured: number | undefined, want: number) => (measured && Math.abs(measured - want) <= 1 ? measured : Math.round(want));
    c.width = exact(box?.inlineSize, css.width * devicePixelRatio);
    c.height = exact(box?.blockSize, css.height * devicePixelRatio);
    if (!goal) {
      const { curves: all } = model.peek();
      const curves = guest >= 0 ? all.filter((k) => guests.includes(k.base)) : all;
      const pair = guest >= 0 && guests.length === 2 ? curves.filter((k) => !k.derived) : [];
      const crossing = pair.length === 2 ? around(pair[0]!.f, pair[1]!.f) : null;
      goal = crossing ? framed(crossing, size, top()) : curves.length ? fitted(curves, size, top()) : home(size);
    }
    now ??= goal;
    cancelAnimationFrame(frame);
    loop(performance.now());
    later();
  });
  try { observer.observe(c, { box: 'device-pixel-content-box' }); } catch { observer.observe(c); }

  const stopCurves = effect(() => {
    void model.value; void knobs.value; void setup.value.shade;
    // Die gemerkte Höhe des Punkts gilt nur für die alte Kurve.
    if (trace.peek().at) trace.value = { ...trace.peek(), at: null };
    if (points.peek().length) points.value = [];
    version++; schedule(); later();
  });
  const stopCursor = effect(() => { void trace.value; void bounds.value; void points.value; void view.value; void setup.value; void screenTheme.value; void theme.value; void numberFormat.value; schedule(); });

  const local = (e: MouseEvent) => {
    const r = c.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };
  /** Haarlinie zur Kurve, die dem Zeiger am nächsten ist; dicht an einem besonderen Punkt rastet sie ein. */
  const follow = (px: number, py: number) => {
    if (view.peek() === 'area') return;
    const { curves } = model.peek();
    const near = points.peek().map((m) => { const p = toPixel(now!, size, m.x, m.y); return { m, d: Math.hypot(p.px - px, p.py - py) }; }).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < 14) { trace.value = { curve: on(near.m, index()) ? index() : near.m.curve, x: near.m.x, at: near.m }; return; }
    const x = Number(toWorld(now!, size, px, 0).x.toPrecision(5));
    const best = curves.map((k, i) => ({ i, d: Math.abs(toPixel(now!, size, 0, k.f(x)).py - py) })).filter((k) => Number.isFinite(k.d)).sort((a, b) => a.d - b.d)[0];
    trace.value = { curve: best?.i ?? index(), x, at: null };
  };
  // Zwei Finger auf dem Touchscreen: alle aktiven Zeiger merken.
  const fingers = new Map<number, { x: number; y: number }>();
  let grip: 'a' | 'b' | null = null;
  const down = (e: PointerEvent) => {
    c.setPointerCapture(e.pointerId);
    const { px, py } = local(e);
    const b = bounds.peek();
    if (view.peek() === 'area' && b) {
      const d = (n: 'a' | 'b') => Math.abs(toPixel(now!, size, b[n], 0).px - px);
      const n = d('a') < d('b') || (d('a') === d('b') && b.hand === 'a') ? 'a' : 'b';
      if (d(n) < 14) { grip = n; bounds.value = { ...b, hand: n }; }
    }
    fingers.set(e.pointerId, { x: px, y: py });
    c.classList.add('drag');
    if (e.pointerType === 'touch') follow(px, py);
  };
  const move = (e: PointerEvent) => {
    const { px, py } = local(e);
    const old = fingers.get(e.pointerId);
    if (!old) return follow(px, py);
    if (grip) {
      const x = toWorld(now!, size, px, 0).x;
      const snap = points.peek().find((m) => Math.abs(toPixel(now!, size, m.x, 0).px - px) < 7);
      const u = gridStep(now!.sx, 1);
      bounds.value = { ...bounds.peek()!, [grip]: snap?.x ?? Number((Math.round(x / u) * u).toPrecision(12)) };
      return;
    }
    const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const before = Math.hypot(old.x - other.x, old.y - other.y);
      const after = Math.hypot(px - other.x, py - other.y);
      go(zoomAt(pan(now!, (px - old.x) / 2, (py - old.y) / 2), size, (px + other.x) / 2, (py + other.y) / 2, before / Math.max(1, after)), false);
    } else go(pan(now!, px - old.x, py - old.y), false);
    fingers.set(e.pointerId, { x: px, y: py });
  };
  const up = (e: PointerEvent) => { fingers.delete(e.pointerId); grip = null; if (!fingers.size) c.classList.remove('drag'); };
  let padUntil = 0;
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const m = readWheel(e as WheelEvent & { wheelDeltaY: number }, e.timeStamp < padUntil);
    if (m.kind === 'pan' || e.ctrlKey) padUntil = e.timeStamp + 350;
    const { px, py } = local(e);
    if (m.kind === 'pan') go(pan(goal!, m.dx, m.dy), false);
    else go(zoomAt(goal!, size, px, py, m.factor), !e.ctrlKey);
  };
  const dbl = (e: MouseEvent) => { const { px, py } = local(e); go(zoomAt(goal!, size, px, py, 0.5)); };
  const gone = new AbortController();
  const o = { signal: gone.signal };
  c.addEventListener('pointerdown', down, o); c.addEventListener('pointermove', move, o); c.addEventListener('pointerup', up, o);
  c.addEventListener('pointercancel', up, o); c.addEventListener('dblclick', dbl, o); c.addEventListener('wheel', wheel, { ...o, passive: false });
  return () => { gone.abort(); stopCurves(); stopCursor(); observer.disconnect(); cancelAnimationFrame(frame); clearTimeout(idle); stage = null; now = goal; };
}

/** Holt eine Stelle ins Bild, wenn sie zu nah am Rand oder draußen liegt. */
function reveal(x: number, y?: number, margin = 0.12): void {
  if (!stage || !goal) return;
  const { size, go } = stage;
  const p = toPixel(goal, size, x, y ?? goal.y);
  const off = (v: number, most: number) => { const edge = most * margin; return v < edge ? edge - v : v > most - edge ? most - edge - v : 0; };
  const [dx, dy] = [off(p.px, size.w), y === undefined ? 0 : off(p.py, size.h)];
  if (dx || dy) go(pan(goal, dx, dy));
}
const jump = (m: Mark, curve = m.curve) => { trace.value = { curve, x: m.x, at: m }; reveal(m.x, m.y, view.peek() === 'points' ? 0 : 0.12); };

let run = { dir: 0, time: 0, count: 0, rest: 0 };
/** Nächste Stelle in einer Richtung. Gehalten wird es schneller; an besonderen Punkten rastet es kurz ein. null: noch in der Raste. */
function stride(x: number, dir: number, here: Mark[]): { x: number; at: Mark | null } | null {
  const time = performance.now();
  const held = run.dir === dir && time - run.time < 160;
  if (held && time < run.rest) { run.time = time; return null; }
  run = { dir, time, count: held ? run.count + 1 : 0, rest: 0 };
  const u = gridStep(goal!.sx, run.count < 4 ? 1 : run.count < 14 ? 3 : run.count < 34 ? 6 : 12);
  const next = Number(((dir > 0 ? Math.floor(x / u + 1e-6) + 1 : Math.ceil(x / u - 1e-6) - 1) * u).toPrecision(12));
  const near = goal!.sx * 1e-3;
  const at = here.filter((m) => (m.x - x) * dir > near && (next - m.x) * dir >= -near).sort((a, b) => (a.x - b.x) * dir)[0] ?? null;
  if (at) run.rest = time + 420;
  return { x: at ? at.x : next, at };
}
function step(dir: number): void {
  const { x } = trace.peek();
  const curve = index();
  const to = stride(x, dir, points.peek().filter((m) => on(m, curve)));
  if (!to) return;
  trace.value = { curve, ...to };
  reveal(to.x);
}
/** Zum nächsten besonderen Punkt der Kurve, nach dem letzten wieder von vorn. */
function nextPoint(): void {
  const curve = index();
  const mine = points.peek().filter((m) => on(m, curve));
  const { x } = trace.peek();
  const to = mine.find((m) => m.x > x + goal!.sx * 1e-3) ?? mine[0];
  if (to) jump(to, curve);
  else say(t('Hier gibt es keine besonderen Punkte'));
}
const center = () => { const { size } = stage!; return [size.w / 2, size.h / 2] as const; };
/** Zoomt auf die Haarlinie, wenn sie zu sehen ist, sonst auf die Mitte. */
function zoom(factor: number): void {
  const { size, go } = stage!;
  const { x, at } = trace.peek();
  const y = at?.y ?? model.peek().curves[index()]?.f(x) ?? NaN;
  const p = toPixel(goal!, size, x, y);
  const [px, py] = p.px > 0 && p.px < size.w && p.py > 0 && p.py < size.h ? [p.px, p.py] : center();
  go(zoomAt(goal!, size, px, py, factor, axis.peek()));
}
function fitAll(smooth = true): void {
  const { curves } = model.peek();
  stage?.go(curves.length ? fitted(curves, stage.size, stage.top) : home(stage.size), smooth);
}
/** Nach der Eingabe: Liegt die Kurve ganz außerhalb, kommt sie von selbst ins Bild. */
function showTerm(base: number): void {
  const { curves } = model.peek();
  const i = curves.findIndex((c) => c.base === base && !c.derived);
  if (i < 0 || !stage || !goal) return;
  if (index() !== i) trace.value = { curve: i, x: trace.peek().x, at: null };
  const { size } = stage;
  const seen = Array.from({ length: 60 }, (_, k) => toWorld(goal!, size, ((k + 0.5) / 60) * size.w, 0).x).filter((x) => { const { py } = toPixel(goal!, size, x, curves[i]!.f(x)); return py > 0 && py < size.h; });
  if (seen.length < 3) fitAll(false);
}
let finishedAt = 0;
/** Eingabe beenden: Was neu ist, kommt ins Bild und zeichnet sich einmal. */
function finish(): void {
  const all = functions.peek();
  const fresh = all.flatMap((f, i) => (f.trim() && f !== drawn[i] ? [i] : []));
  const first = drawn.every((f) => !f.trim());
  drawn = all;
  finishedAt = performance.now();
  view.value = 'main';
  if (!fresh.length) return;
  if (first) fitAll(false);
  showTerm(fresh.at(-1)!);
  stage?.draw(fresh);
}
function square(): void {
  const { sx, sy } = goal!;
  if (Math.abs(sx / sy - 1) < 1e-9) stage!.go(home(stage!.size));
  else stage!.go({ ...goal!, sx: Math.sqrt(sx * sy), sy: Math.sqrt(sx * sy) });
}

/** Grenzen beim Öffnen: die nächsten zwei Nullstellen oder Schnittpunkte, sonst ein Stück um die Haarlinie. */
function startArea(): void {
  const curve = index();
  const { x } = trace.peek();
  const old = bounds.peek();
  if (!old) {
    const cut = [...new Set(points.peek().filter((m) => m.kind === 'zero' && m.curve === curve).map((m) => m.x))];
    const i = Math.max(0, Math.min(cut.length - 2, cut.findLastIndex((v) => v <= x)));
    const u = gridStep(goal!.sx, 48);
    const from = Math.round(x / u) * u;
    bounds.value = cut.length > 1 ? { a: cut[i]!, b: cut[i + 1]!, hand: 'b', pair: curve } : { a: from, b: from + 2 * u, hand: 'b', pair: curve };
  } else bounds.value = { ...old, pair: old.pair < model.peek().curves.length ? curve : old.pair };
  view.value = 'area';
}
const inPair = (m: Mark) => { const p = pairs.peek()[bounds.peek()!.pair % pairs.peek().length]; return !!p && (p[1] === null ? on(m, p[0]) : (m.kind === 'cross' && on(m, p[0]) && on(m, p[1]))); };
const setBound = (x: number) => { const b = bounds.peek()!; bounds.value = { ...b, [b.hand]: x }; reveal(x); };
function moveBound(dir: number): void {
  const b = bounds.peek();
  const to = b && stride(b[b.hand], dir, points.peek().filter(inPair));
  if (to) setBound(to.x);
}

type Exact = { x?: string; y?: string };
const proofs = signal<Record<string, Exact>>({});
const id = (m: Mark) => `${m.kind}${m.curve}${m.other ?? ''}:${m.x.toPrecision(9)}`;
const calculate = (expr: Expr, kind = 'graph') => engine.run<Answer>({ kind: 'calculate', expr, env: env.value, angle: angle.value }, 3000, kind);
const tree = (latex: string) => { const r = parse(latex); return r.ok ? r.value : null; };
/** Sucht zu den Punkten exakte Werte. Vorschläge zählen erst, wenn der Rechenkern sie bestätigt. */
async function prove(list: Mark[], alive: () => boolean): Promise<void> {
  const { curves } = model.peek();
  const zero: Expr = { t: 'num', v: '0' };
  const formula = (i: number, order: number, at?: Expr): Expr => {
    const c = curves[i]!;
    const base = bake(c.expr);
    const k = order + (c.derived ? 1 : 0);
    return k ? { t: 'diff', x: base, v: 'x', k, ...(at && { at }) } : at ? put(base, { x: at }) : base;
  };
  const order = (m: Mark) => (m.kind === 'max' || m.kind === 'min' ? 1 : m.kind === 'inflection' ? 2 : 0);
  const solved = new Map<string, Promise<{ v: number; latex: string }[]>>();
  const solve = (m: Mark) => {
    const key = `${order(m)}|${m.curve}|${m.other ?? ''}`;
    if (!solved.has(key)) solved.set(key, engine.run<Solved>({ kind: 'solve', sides: [formula(m.curve, order(m)), m.other === undefined ? zero : formula(m.other, 0)], env: env.value, angle: angle.value }, 4000, 'graph')
      .then((r) => (r.ok && r.variable === 'x' ? r.solutions.flatMap((s) => (s.latex && s.approx ? [{ v: Number(s.approx[0]), latex: s.latex }] : [])) : [])));
    return solved.get(key)!;
  };
  for (const m of list) {
    if (!alive()) return;
    if (proofs.peek()[id(m)]) continue;
    const guess = m.kind === 'intercept' ? '0' : exactly(m.x);
    let x: string | undefined;
    const at = guess && tree(guess);
    if (at) {
      const r = m.kind === 'intercept' ? null : await calculate(m.other === undefined ? formula(m.curve, order(m), at) : { t: 'add', a: [formula(m.curve, 0, at), { t: 'neg', x: formula(m.other, 0, at) }] });
      if (!alive()) return;
      if (!r || (r.ok && r.latex === '0')) x = guess;
    }
    if (!x) x = (await solve(m)).find((s) => Math.abs(s.v - m.x) < 1e-6 * Math.max(1, Math.abs(m.x)))?.latex;
    if (!alive()) return;
    let y: string | undefined;
    const where = x && x.length < 40 ? tree(x) : null;
    if (m.kind === 'zero') y = '0';
    else if (where) {
      const r = await calculate(formula(m.curve, 0, where));
      if (!alive()) return;
      if (r.ok && r.latex && r.latex.length < 40) y = r.latex;
    }
    proofs.value = { ...proofs.peek(), [id(m)]: { x: where ? x : undefined, y } };
  }
}
/** Formel einer Ableitungskurve und exakter Wert der Fläche, sobald der Rechenkern sie hat. */
const formulas = signal<Record<string, string>>({});
const wholeArea = signal<{ key: string; latex: string } | null>(null);

/** y = m·x + b so, wie man es hinschreibt: y = x − 2, y = 3. */
function straight(m: number, b: number): string {
  const [slope, high_] = [show(m, 5), show(Math.abs(b), 5)];
  if (slope === '0') return `y = ${b < 0 && high_ !== '0' ? '−' : ''}${high_}`;
  const factor = slope === '1' ? '' : slope === '−1' ? '−' : slope.includes('·') ? `${slope}·` : slope;
  return `y = ${factor}x${high_ === '0' ? '' : ` ${b < 0 ? '−' : '+'} ${high_}`}`;
}

function Reading() {
  const c = current();
  void knobs.value;
  const { x, at } = trace.value;
  const i = index();
  const key = c?.derived ? `${c.latex}|${JSON.stringify(bake(c.expr))}|${angle.value}` : '';
  useEffect(() => {
    if (!key || formulas.peek()[key] !== undefined || engineState.value !== 'ready') return;
    const wait = setTimeout(() => void calculate({ t: 'diff', x: bake(current()!.expr), v: 'x', k: 1 }, 'graph-formula').then((r) => { if (r.ok && r.latex) formulas.value = { ...formulas.peek(), [key]: r.latex }; }), 150);
    return () => clearTimeout(wait);
  }, [key, engineState.value]);
  if (!c) return <div class="reading" />;
  const raw = at?.y ?? c.f(x);
  const y = Math.abs(raw) < (goal?.sy ?? 0) * 1e-7 ? 0 : raw;
  // An einer Stelle kann mehreres zusammenkommen, zum Beispiel Nullstelle und Wendepunkt.
  const names = at ? [...new Set(points.value.filter((m) => on(m, i) && Math.abs(m.x - at.x) < 1e-9 * Math.max(1, Math.abs(at.x))).concat(at).map((m) => KIND[m.kind]()))] : [];
  const line = setup.value.tangent && Number.isFinite(y) ? tangent(c.f, x) : null;
  const formula = formulas.value[key];
  return (
    <div class="reading" role="status" style={{ '--plot': `var(--plot${c.base + 1})` }}>
      <span><i>x</i>{show(x)}</span>
      <span class="y"><i>{c.name}(x)</i>{Number.isFinite(y) ? show(y) : t('nicht definiert')}</span>
      <em>{names.join(', ')}</em>
      {setup.value.tangent && <p>{line ? <>{t('Steigung')} <b>{show(line.m, 5)}</b><b class="end">{straight(line.m, line.b)}</b></> : t('Hier gibt es keine eindeutige Tangente.')}</p>}
      {formula && <p><Tex>{`${NAMES[c.base]}'(x)=${formula}`}</Tex></p>}
    </div>
  );
}

const GROUP: Record<MarkKind, typeof filter.value> = { zero: 'zero', max: 'peak', min: 'peak', inflection: 'inflection', cross: 'cross', intercept: 'all' };
const listed = computed(() => {
  const { curves } = model.value;
  return points.value.filter((m) => curves[m.curve] && (m.other === undefined || curves[m.other]) && (filter.value === 'all' || GROUP[m.kind] === filter.value));
});
/** Die Liste beginnt dort, wo die Haarlinie gerade steht. */
const nearestPoint = () => { const d = listed.peek().map((m) => Math.abs(m.x - trace.peek().x)); return d.indexOf(Math.min(...d)); };
function Points() {
  const box = useRef<HTMLDivElement>(null);
  const { curves } = model.value;
  const all = listed.value;
  useEffect(() => { proofs.value = {}; }, [model.value, knobs.value]);
  useEffect(() => {
    if (engineState.value !== 'ready') return;
    let alive = true;
    const wait = setTimeout(() => void prove(all, () => alive), 200);
    return () => { alive = false; clearTimeout(wait); engine.cancel('graph'); };
  }, [points.value, filter.value, engineState.value]);
  // Exakte Werte machen Zeilen höher; die gewählte bleibt trotzdem im Bild.
  useEffect(() => { box.current?.querySelector('.line[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [proofs.value]);
  // Beim Durchgehen zeigt die Haarlinie schon, welcher Punkt gemeint ist.
  const look = (e: FocusEvent) => { const m = all[[...box.current!.querySelectorAll('.line')].indexOf(e.target as Element)]; if (m) jump(m); };
  const value = (v: number, latex?: string) => (latex ? <Tex>{latex}</Tex> : <>{show(v)}</>);
  return (
    <div class="rows spots" ref={box} onFocusIn={look}>
      {all.map((m) => {
        const p = proofs.value[id(m)];
        return (
          <Line key={id(m)} current={!!trace.value.at && id(trace.value.at) === id(m)} onClick={() => { jump(m); view.value = 'main'; }} end={<span class="spot">{value(m.x, p?.x)}<i>|</i>{value(m.y, p?.y)}</span>}>
            {curves.length > 1 && <b style={{ color: `var(--plot${curves[m.curve]!.base + 1})` }}>{curves[m.curve]!.name}{m.other !== undefined && `, ${curves[m.other]!.name}`}</b>}<span>{KIND[m.kind]()}</span>
          </Line>
        );
      })}
      {!all.length && <p class="empty">{t('Hier gibt es keine besonderen Punkte')}</p>}
    </div>
  );
}

function Measure() {
  const r = region.value;
  const b = bounds.value;
  const key = r && r.status === 'ok' && r.lo < r.hi ? [r.f.latex, r.g?.latex, r.f.derived, JSON.stringify(knobs.value), r.lo, r.hi, angle.value].join('|') : '';
  useEffect(() => {
    if (!key || !r || engineState.value !== 'ready') return;
    let alive = true;
    const wait = setTimeout(async () => {
      const ends = [r.lo, ...r.cuts, r.hi].map(exactly).map((s) => (s ? tree(s) : null));
      if (ends.some((e) => !e) || ends.length > 9) return;
      const f: Expr = r.f.derived ? { t: 'diff', x: bake(r.f.expr), v: 'x', k: 1 } : bake(r.f.expr);
      const d: Expr = r.g ? { t: 'add', a: [f, { t: 'neg', x: bake(r.g.expr) }] } : f;
      const parts = ends.slice(1).map((hi, i): Expr => ({ t: 'fn', n: 'abs', a: [{ t: 'int', x: d, v: 'x', lo: ends[i]!, hi: hi! }] }));
      const a = await calculate({ t: 'add', a: parts });
      // Passt der exakte Wert nicht zum gemessenen, war eine Grenze nur geraten.
      if (alive && a.ok && a.latex && a.latex.length < 60 && a.approx && Math.abs(Number(a.approx[0]) - r.total) < 1e-6 * Math.max(1, r.total)) wholeArea.value = { key, latex: a.latex };
    }, 250);
    return () => { alive = false; clearTimeout(wait); engine.cancel('graph'); };
  }, [key, engineState.value]);
  if (!r || !b) return null;
  const exact = wholeArea.value?.key === key && !/^\d*$/.test(wholeArea.value.latex) ? wholeArea.value.latex : null;
  const why = r.status === 'gap' ? t('Die Kurve ist zwischen den Grenzen nicht überall definiert.') : r.status === 'infinite' ? t('Zwischen den Grenzen liegt ein Pol, die Fläche ist nicht endlich.') : null;
  return (
    <div class="measure" role="status">
      <div class="ends">
        {(['a', 'b'] as const).map((n) => <span key={n} class={b.hand === n ? 'hand' : ''} onClick={() => (bounds.value = { ...b, hand: n })}><i>{n}</i>{show(b[n])}</span>)}
        {pairs.value.length > 1 && <em style={{ color: `var(--plot${r.f.base + 1})` }}>{r.g ? t('{f} und {g}', { f: r.f.name, g: r.g.name }) : t('{f} und x-Achse', { f: r.f.name })}</em>}
      </div>
      <div class="total"><small>{t('Fläche')}</small><b>{r.status === 'ok' ? show(r.total, 8) : '–'}</b>{exact && <Tex>{`=${exact}`}</Tex>}</div>
      {why ? <p>{why}</p> : !r.g && show(r.integral) !== show(r.total) && <p>{t('Integral')} {show(r.integral)}</p>}
    </div>
  );
}

const running = signal<string | null>(null);
const picked = signal('');
/** Die Zeile, in der zuletzt der Cursor stand. Nach ihr richten sich die F-Tasten der Eingabe. */
const row = signal(0);
const typing = signal<{ n: string; text: string } | null>(null);
const RANGES = [1, 5, 10, 100];
const turnTo = (n: string, v: number, r = knob(n).r) => { knobs.value = { ...knobs.peek(), [n]: { v: Math.max(-r, Math.min(r, v)), r } }; };
function finishTyping(): boolean {
  const now_ = typing.peek();
  if (!now_) return false;
  typing.value = null;
  const r = readValue(now_.text, env.value, angle.value);
  if (r.ok) turnTo(now_.n, r.value, Math.max(knob(now_.n).r, RANGES.find((x) => x >= Math.abs(r.value)) ?? Math.abs(r.value)));
  else if (now_.text.trim()) say(t('Das ergibt keine Zahl.'));
  return true;
}
const chosen = () => { const all = model.value.letters; return all.includes(picked.value) ? picked.value : all[0]; };

function KnobRow({ n }: { n: string }) {
  const { v, r } = knob(n);
  const edit = typing.value?.n === n ? typing.value : null;
  const turn = (e: Event) => {
    const dir = { left: -1, right: 1 }[(e as CustomEvent<string>).detail];
    if (!dir) return;
    e.preventDefault();
    running.value = null;
    const time = performance.now();
    run = { dir, time, count: run.dir === dir && time - run.time < 160 ? run.count + 1 : 0, rest: 0 };
    const u = (r / 50) * (run.count > 10 ? 5 : 1);
    turnTo(n, Number((Math.round((v + dir * u) / u) * u).toPrecision(10)));
  };
  const drag = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    if (e.type === 'pointerdown') { el.setPointerCapture(e.pointerId); running.value = null; } else if (!el.hasPointerCapture(e.pointerId)) return;
    const box = el.getBoundingClientRect();
    turnTo(n, Number((Math.round(((((e.clientX - box.left) / box.width) * 2 - 1) * r) / (r / 50)) * (r / 50)).toPrecision(10)));
  };
  return (
    <div class="knob" data-stop tabIndex={0} role="slider" aria-label={t('Regler {n}', { n })} aria-valuemin={-r} aria-valuemax={r} aria-valuenow={v} {...{ onnav: turn }}
      onFocusIn={() => { picked.value = n; }} onClick={(e) => { if (e.detail === 0) running.value = running.value === n ? null : n; }}>
      <b>{n}</b>
      <span class="amount">{edit ? <Field value={edit.text} number={false} label={t('Wert für {n}', { n })} onInput={(text) => (typing.value = { n, text })} /> : show(v, running.value === n ? 3 : 6)}</span>
      <span class="track" onPointerDown={drag} onPointerMove={drag}><i style={{ left: `${((v / r + 1) / 2) * 100}%` }} /></span>
      <small><span>−{show(r)}</span><span>{show(r)}</span></small>
    </div>
  );
}
function Knobs() {
  const all = model.value.letters;
  return (
    <div class="rows knobs">
      {all.map((n) => <KnobRow n={n} key={n} />)}
    </div>
  );
}

const setTerm = (i: number, v: string) => { functions.value = functions.peek().map((f, k) => (k === i ? v : f)); };
function addTerm(): void {
  const empty = functions.peek().findIndex((f) => !f.trim());
  if (empty < 0) functions.value = [...functions.peek(), ''];
  requestAnimationFrame(() => focusTerm(empty < 0 ? functions.peek().length - 1 : empty));
}
function removeTerm(i: number): void {
  const rest = functions.peek().filter((_, k) => k !== i);
  functions.value = rest.length ? rest : [''];
  const { derive, shade } = setup.peek();
  change({ derive: derive.filter((k) => k !== i).map((k) => (k > i ? k - 1 : k)), shade: shade.filter((_, k) => k !== i) });
  requestAnimationFrame(() => focusTerm(Math.min(i, functions.peek().length - 1)));
}
const toggleDerived = (i: number) => {
  const { derive } = setup.peek();
  const next = derive.includes(i) ? derive.filter((k) => k !== i) : [...derive, i];
  change({ derive: next });
  const at = model.peek().curves.findIndex((c) => c.base === i && c.derived === next.includes(i));
  if (at >= 0) trace.value = { ...trace.peek(), curve: at, at: null };
};
/** Ein neues Feld nimmt den Fokus erst an, wenn es fertig aufgebaut ist; bis dahin noch einmal versuchen. */
function focusTerm(i: number, left = 30): void {
  const f = document.querySelectorAll<MathfieldElement>('.graph .term math-field')[i];
  if (f) focusNow(f);
  if (editing() !== i && left > 0 && view.peek() === 'input') requestAnimationFrame(() => focusTerm(i, left - 1));
}
/** Der Term, den Lostippen gerade ersetzt hat. */
let replaced: { i: number; term: string } | null = null;
let disarm = () => {};
/** Außerhalb der Eingabe beginnt Lostippen eine neue Funktion an Stelle der gewählten; ↶ holt die alte zurück. */
function aim(i: number): void {
  disarm();
  const f = document.querySelectorAll<MathfieldElement>('.graph .term math-field')[i];
  setField(f ?? null);
  if (!f) return;
  // Alle Tasten holen sich vor dem Schreiben mit focus() das Feld. Nur dort ist sicher, dass wirklich getippt wird.
  f.focus = () => {
    disarm();
    replaced = { i, term: functions.peek()[i] ?? '' };
    row.value = i;
    view.value = 'input';
    resetTyping();
    f.executeCommand('selectAll');
    f.executeCommand('deleteBackward');
    f.focus();
  };
  disarm = () => { delete (f as Partial<MathfieldElement>).focus; disarm = () => {}; };
}
/** Mit der Taste in die Eingabe: Der Cursor steht am Ende, damit man den Term ändern kann. */
function edit(): void {
  disarm();
  row.value = current()?.base ?? 0;
  getField()?.executeCommand('moveToMathfieldEnd');
  view.value = 'input';
}
/** Ein Rechenzeichen oder eine Hochzahl setzt wie nach einem Ergebnis den alten Term fort. */
function typed(i: number, v: string): void {
  const old = replaced?.i === i ? replaced.term : '';
  if (v) replaced = null;
  const power = /^\\placeholder\{\}(\^(?:\d|\{-?\d+\}))$/.exec(v)?.[1];
  setTerm(i, !old || !v ? v : /^(\+|\\cdot|\\div)\s*$/.test(v) ? old + v : power ? `\\left(${old}\\right)${power}` : v);
}

/** Nummer des Eingabefelds, in dem der Cursor steht. */
const editing = () => [...document.querySelectorAll('.graph .term')].findIndex((e) => e.contains(document.activeElement));

async function copyPicture(): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': stage!.picture() })]);
    say(t('Bild kopiert'));
  } catch { say(t('Kopieren ging nicht')); }
}
function openSteps(c: Curve): void {
  const x = bake(c.expr);
  subject.value = { latex: `\\frac{\\mathrm{d}}{\\mathrm{d}x}(${c.latex})`, expr: { t: 'diff', x, v: 'x', k: 1 }, env: env.value, angle: angle.value };
  sheet.value = 'steps';
}

export function Graph() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const v = view.value;
  const { curves, errors, letters: free } = model.value;
  const c = current();
  const base = c?.base ?? 0;
  const { derive, shade } = setup.value;

  useEffect(() => mount(canvas.current!), []);
  useEffect(() => { if (!functions.peek().length) functions.value = ['']; drawn = functions.peek(); if (drawn.every((f) => !f.trim())) [row.value, view.value] = [0, 'input']; return () => { running.value = null; typing.value = null; view.value = 'main'; }; }, []);
  // Der Cursor steht in jeder Ansicht dort, wo ihre Tasten wirken.
  useEffect(() => {
    if (sheet.value) return;
    const root = canvas.current!.closest('.graph')!;
    const wait = requestAnimationFrame(() => {
      if (view.peek() !== v) return;
      if (v === 'input') { if (editing() < 0) focusTerm(Math.min(row.peek(), functions.value.length - 1)); }
      else focusStop(v === 'points' || v === 'sliders' ? (root.querySelector<HTMLElement>('.line[aria-current]') ?? root.querySelectorAll<HTMLElement>('.line')[nearestPoint()] ?? root.querySelector<HTMLElement>('.knob') ?? canvas.current!) : canvas.current!);
    });
    return () => cancelAnimationFrame(wait);
  }, [v, sheet.value === null]);
  // In Reglern und Fläche gehört eine Ziffer nicht in die Funktion.
  useEffect(() => { if (v === 'sliders' || v === 'area') setField(null); else if (v !== 'input') aim(base); return () => disarm(); }, [v, base, functions.value.length]);
  useEffect(() => { if (v !== 'sliders') { running.value = null; typing.value = null; } }, [v]);

  useEffect(() => {
    const n = running.value;
    if (!n) return;
    const { r, v: start } = knob(n);
    const began = performance.now() - (Math.asin(start / r) / Math.PI) * 3000;
    let frame = requestAnimationFrame(function loop() {
      turnTo(n, r * Math.sin(((performance.now() - began) / 3000) * Math.PI));
      frame = requestAnimationFrame(loop);
    });
    return () => { cancelAnimationFrame(frame); turnTo(n, Number((Math.round(knob(n).v / (r / 50)) * (r / 50)).toPrecision(10))); };
  }, [running.value]);

  const done = () => { if (view.peek() === 'input') finish(); else view.value = 'main'; };
  const ok = () => { if (finishTyping()) { canvas.current!.closest('.graph')!.querySelector<HTMLElement>('.knob')?.focus(); return true; } return false; };
  useEffect(() => onCommand({
    ok: () => (ok() ? undefined : false),
    equals: () => { if (ok()) return; if (view.peek() !== 'input') return false; done(); },
    down: () => { if (editing() < functions.peek().length - 1) return false; done(); },
    clear: () => {
      const i = editing();
      const f = getField();
      if (i < 0 || !f) return fitAll();
      // Über das Feld selbst, damit ↶ den Term zurückholt.
      focusNow(f);
      f.executeCommand('selectAll');
      f.executeCommand('deleteBackward');
    },
  }), []);
  useEffect(() => {
    if (v === 'main' || v === 'input') return;
    const back = { clear: () => { if (textField()) { typing.value = null; return; } done(); } };
    if (v === 'zoom') {
      const by = (dx: number, dy: number) => () => { const { size, go } = stage!; go(pan(goal!, dx * size.w * 0.12, dy * size.h * 0.12)); };
      return onCommand({ ...back, left: by(1, 0), right: by(-1, 0), up: by(0, 1), down: by(0, -1), ok: () => zoom(1 / 1.6), equals: done }, 1);
    }
    if (v === 'area') {
      const hand = () => { const b = bounds.peek(); if (b) bounds.value = { ...b, hand: b.hand === 'a' ? 'b' : 'a' }; };
      return onCommand({ ...back, left: () => moveBound(-1), right: () => moveBound(1), up: hand, down: hand, ok: hand, equals: hand }, 1);
    }
    return onCommand(back, 1);
  }, [v]);

  const nav = (e: Event) => {
    const dir = (e as CustomEvent<string>).detail;
    if (dir === 'left' || dir === 'right') { e.preventDefault(); step(dir === 'left' ? -1 : 1); return; }
    const to = index() + (dir === 'up' ? -1 : 1);
    e.preventDefault();
    if (to < 0) return edit();
    if (!curves[to]) return;
    trace.value = { curve: to, x: trace.peek().x, at: markAt(to, trace.peek().x) };
  };

  const back: Soft = { label: t('Zurück'), act: done };
  const field = Math.min(row.value, functions.value.length - 1);
  const letter = chosen();
  const only = (kind: typeof filter.value, label: string): Soft => ({ label, act: () => { filter.value = filter.peek() === kind ? 'all' : kind; }, on: filter.value === kind, off: filter.value !== kind && !points.value.some((m) => GROUP[m.kind] === kind) });
  const none = !curves.length;
  const blank = !functions.value[field]?.trim();
  const derived = (i: number, off: boolean): Soft => ({ label: t('Ableitung'), name: t('Ableitung {f} zeigen', { f: `${NAMES[i]}′` }), on: derive.includes(i), act: () => toggleDerived(i), off });
  const side = (to: Relation, name: string): Soft => ({ label: name, on: shade[field] === to, more: true, off: blank, act: () => change({ shade: Array.from({ length: MOST }, (_, k) => (k !== field ? shade[k] ?? '' : shade[k] === to ? '' : to)) }) });
  const single = (to: Axis, name: string): Soft => ({ label: name, on: axis.value === to, more: true, act: () => { axis.value = axis.peek() === to ? 'both' : to; } });
  const keys: Record<View, SoftKeys> = {
    main: [
      { label: t('Funktion'), act: edit }, { label: t('Zoom'), act: () => { view.value = 'zoom'; } }, { label: t('Punkte'), act: () => { filter.value = 'all'; view.value = 'points'; }, off: none },
      { label: t('Regler'), name: t('Regler für {n}', { n: free.join(', ') }), act: () => { view.value = 'sliders'; }, off: !free.length, more: true },
      { label: t('Fläche'), name: t('Fläche berechnen'), act: startArea, off: none, more: true },
      { label: t('Tangente'), name: t('Tangente zeigen'), act: () => change({ tangent: !setup.peek().tangent }), on: setup.value.tangent, off: none, more: true },
      { ...derived(base, none), more: true },
      { label: t('Rechenweg'), name: t('Rechenweg der Ableitung'), act: () => { if (c) openSteps(c); }, off: none, more: true },
      { label: t('Tabelle'), name: t('Als Wertetabelle'), act: () => openMode('table'), off: none, more: true },
      { label: t('Bild'), name: t('Bild kopieren'), act: () => void copyPicture(), off: none, more: true },
    ],
    input: [
      none && blank ? { label: t('Beispiel'), act: () => setTerm(field, 'a\\cdot\\sin(b\\cdot x)') } : { label: t('Zeichnen'), act: done },
      { label: t('Weitere'), act: addTerm, off: blank || (functions.value.length >= MOST && functions.value.every((f) => f.trim())) },
      derived(field, blank),
      side('>', t('Bereich darüber färben')), side('<', t('Bereich darunter färben')),
      { label: t('Löschen'), name: t('Funktion {n} löschen', { n: NAMES[field]! }), act: () => removeTerm(field), off: blank && functions.value.length < 2, more: true },
    ],
    zoom: [
      { label: '+', act: () => zoom(1 / 1.6) }, { label: '−', act: () => zoom(1.6) }, { label: t('Passend'), act: () => fitAll(), off: none },
      { label: t('Zurück'), name: t('Zoom beenden'), act: done, more: true },
      { label: t('Achsen gleich einteilen'), act: square, more: true }, single('x', t('Nur waagerecht zoomen')), single('y', t('Nur senkrecht zoomen')),
    ],
    points: [only('zero', t('Nullstellen')), only('peak', t('Hoch/Tief')), only('inflection', t('Wende')), only('cross', t('Schnitt'))],
    area: [
      { label: t('Grenze'), act: () => { const b = bounds.peek(); if (b) bounds.value = { ...b, hand: b.hand === 'a' ? 'b' : 'a' }; } },
      { label: t('Punkt'), act: () => {
        const b = bounds.peek()!;
        const there = points.peek().filter(inPair);
        const to = there.find((m) => m.x > b[b.hand] + goal!.sx * 1e-3) ?? there[0];
        if (to) setBound(to.x); else say(t('Hier gibt es keine besonderen Punkte'));
      } },
      { label: t('Kurven'), act: () => { const b = bounds.peek(); if (b) bounds.value = { ...b, pair: (b.pair + 1) % pairs.peek().length }; }, off: pairs.value.length < 2 }, back,
    ],
    sliders: letter ? [
      { label: running.value ? t('Stopp') : t('Bewegen'), on: !!running.value, act: () => { running.value = running.peek() ? null : letter; } },
      { label: t('Wert'), on: !!typing.value, act: () => { if (ok()) return; running.value = null; typing.value = { n: letter, text: '' }; requestAnimationFrame(() => document.querySelector<HTMLElement>('.graph .amount input')?.focus()); } },
      { label: `±${show(knob(letter).r)}`, act: () => { const { v: at, r } = knob(letter); running.value = null; turnTo(letter, at, RANGES[(RANGES.indexOf(r) + 1) % RANGES.length]!); } }, back,
    ] : [null, null, null, back],
  };
  useSoft(keys[v], v === 'main' ? 0 : 1);

  return (
    <div class="view graph" data-view={v}>
      <div class="plane">
        <canvas ref={canvas} data-stop tabIndex={0} {...{ onnav: nav }} aria-label={t('Graph: ziehen verschiebt, Mausrad zoomt')}
          onFocus={() => { if (view.peek() === 'input') done(); }} onClick={(e) => { if (e.detail === 0) nextPoint(); }} />
        <div class="terms" onFocusIn={() => {
          // MathLive holt sich den Fokus bis zu 60 ms verspätet, dann ist die Eingabe schon beendet.
          if (view.peek() !== 'input' && performance.now() - finishedAt < 120) { canvas.current!.focus(); return; }
          disarm(); row.value = Math.max(0, editing()); if (view.peek() !== 'input') view.value = 'input';
        }}>
          {functions.value.slice(0, MOST).map((f, i) => (
            <div class={`term${i === (v === 'input' ? field : base) ? ' now' : ''}${f.trim() ? '' : ' blank'}`} key={i} style={{ '--plot': `var(--plot${i + 1})` }}>
              <b>{shade[i] ? <>y {shade[i]}</> : <>{NAMES[i]}(x) =</>}</b>
              <MathInput value={f} label={t('Funktion {n}', { n: NAMES[i]! })} hint={t('Term mit x')} onInput={(x) => typed(i, x)} />
              {errors[i] && <p role="status">{errors[i]}</p>}
            </div>
          ))}
        </div>
      </div>
      {v === 'points' ? <Points /> : v === 'area' ? <Measure /> : v === 'sliders' ? <Knobs /> : <Reading />}
    </div>
  );
}
