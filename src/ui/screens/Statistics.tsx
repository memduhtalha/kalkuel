import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cdf, density, type Dist, interval, isDiscrete, LIMIT, type Param, PARAMS, problem, quantile } from '../../core/distributions';
import { approxText, localLatex, numberFormat } from '../../core/format';
import { equation, fit, type FitProblem, histogram, type Model, niceStep, type QuartileMethod, type Summary, summary } from '../../core/stats';
import { parseTable, readValue } from '../../core/values';
import { t } from '../../i18n';
import { Line } from '../kit';
import { focusStop, moveFocus } from '../nav';
import { type Soft, type SoftKeys, useSoft } from '../soft';
import { functions, mode, persisted, say } from '../state';
import { editCommand, onCommand, textField } from '../target';
import { Tex } from '../Tex';
import { Field, localize, Num, short } from './parts';
import { Digits, useLanding, useSize, valueToCalc } from './Units';
import './statistics.css';

type Row = [x: string, y: string, count: string];
interface Data { rows: Row[]; two: boolean; freq: boolean }
type Tab = 'data' | 'sum' | 'fit' | 'dist';

const data = persisted<Data>('stats', { rows: [], two: false, freq: false });
const view = persisted('stats.view', { tab: 'data' as Tab, column: 0 as 0 | 1, method: 'halves' as QuartileMethod, model: 'lin' as Model, at: '', chart: false });
const patch = (p: Partial<typeof view.value>) => (view.value = { ...view.value, ...p });
const MAX_DATA = 10_000;
/** Zeile unter dem Diagramm, die der Cursor hat; das Diagramm zeigt sie. */
const spot = signal('');

/* Rückgängig: jeder Schritt merkt sich den Stand davor, Tippen in derselben Zelle zählt als ein Schritt. */
const past = signal<Data[]>([]);
let future: Data[] = [];
let typing = '';
function change(next: Partial<Data>, cell = ''): void {
  if (!cell || cell !== typing) past.value = [...past.value.slice(-99), data.value];
  typing = cell;
  future = [];
  data.value = { ...data.value, ...next };
}
function travel(back: boolean): void {
  const target = back ? past.value.at(-1) : future.at(-1);
  if (!target) return say(t(back ? 'Nichts zum Zurückholen' : 'Nichts zum Wiederholen'));
  if (back) { past.value = past.value.slice(0, -1); future.push(data.value); } else { future.pop(); past.value = [...past.value, data.value]; }
  typing = '';
  data.value = target;
}

const later = (f: () => void) => requestAnimationFrame(() => requestAnimationFrame(f));

/** Zahl um einen Schritt verstellen; sie rastet auf Vielfache des Schritts ein. */
export function nudge(text: string, step: number, by: 1 | -1, { min = -Infinity, max = Infinity, start = 0 } = {}): string {
  const r = readValue(text);
  if (!r.ok) return String(start);
  const at = r.value / step;
  const next = by > 0 ? Math.floor(at + 1e-9) + 1 : Math.ceil(at - 1e-9) - 1;
  return String(Number(Math.max(min, Math.min(max, next * step)).toPrecision(12)) || 0);
}
/** Nach dem Verstellen ersetzt die nächste Ziffer wieder die ganze Zahl. */
const reselect = () => later(() => textField()?.select());

const columns = ({ two, freq }: Data) => [0, ...(two ? [1] : []), ...(freq ? [2] : [])];
/** Zahl, null für eine leere Zelle, NaN für etwas Unlesbares. */
function cell(text: string, c: number): number | null {
  if (!text.trim()) return null;
  const r = readValue(text);
  return r.ok && (c !== 2 || (Number.isInteger(r.value) && r.value >= 0)) ? r.value : NaN;
}

interface Numbers {
  /** Werte und Häufigkeiten je Spalte, nur lesbare Zeilen */
  one: [{ v: number[]; w: number[] }, { v: number[]; w: number[] }];
  pairs: { x: number[]; y: number[]; w: number[] };
  bad: { row: number; c: number; text: string } | null;
}
function numbers(d: Data): Numbers {
  const out: Numbers = { one: [{ v: [], w: [] }, { v: [], w: [] }], pairs: { x: [], y: [], w: [] }, bad: null };
  d.rows.forEach((r, row) => {
    const [x, y, count] = r.map((s, c) => ((c === 1 && !d.two) || (c === 2 && !d.freq) ? null : cell(s, c))) as [number | null, number | null, number | null];
    [x, y, count].forEach((v, c) => { if (Number.isNaN(v)) out.bad ??= { row, c, text: r[c]! }; });
    if (Number.isNaN(count)) return;
    const w = count ?? 1;
    const has = (v: number | null): v is number => v !== null && !Number.isNaN(v);
    if (has(x)) { out.one[0].v.push(x); out.one[0].w.push(w); }
    if (has(y)) { out.one[1].v.push(y); out.one[1].w.push(w); }
    if (has(x) && has(y)) { out.pairs.x.push(x); out.pairs.y.push(y); out.pairs.w.push(w); }
  });
  return out;
}

const example = (two: boolean) => change(two
  ? { two: true, freq: false, rows: [['160', '54', ''], ['165', '61', ''], ['168', '59', ''], ['172', '68', ''], ['175', '71', ''], ['180', '74', ''], ['184', '82', ''], ['191', '88', '']] }
  : { two: false, freq: false, rows: ['2', '3', '1', '2', '4', '3', '2', '5', '3', '2'].map((v) => [v, '', '']) });

/** Runde Achsenwerte zwischen from und to. */
function ticks(from: number, to: number, count: number): number[] {
  if (!(to > from)) return [from];
  const step = niceStep((to - from) / count);
  const first = Math.ceil(from / step - 1e-9);
  return Array.from({ length: Math.max(0, Math.floor(to / step + 1e-9) - first + 1) }, (_, i) => (first + i) * step);
}
const textWidth = (s: string) => s.length * 6.4;

/* ---------- Diagramme ---------- */

/** Rote Haarlinie mit der Zahl, auf die der Cursor zeigt. */
const Hair = ({ x, from, to }: { x: number; from: number; to: number }) => <path class="hot" d={`M${x} ${from}V${to}`} />;
/** Diagramm in voller Größe seines Platzes, die Schrift bleibt überall gleich groß. */
function Chart({ label, children }: { label: string; children: (w: number, h: number) => ComponentChildren }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  return <div class="chart" ref={ref}>{w > 60 && h > 30 && <svg width={w} height={h} role="img" aria-label={label}>{children(w, h)}</svg>}</div>;
}

function Spread({ s, values, counts, mark }: { s: Summary; values: number[]; counts: number[]; mark: number[] }) {
  const h = useMemo(() => histogram(values, counts), [values, counts]);
  const to = h.from + h.step * h.counts.length;
  const most = Math.max(...h.counts);
  return (
    <Chart label={t('Histogramm mit {n} Klassen und Boxplot', { n: h.counts.length })}>{(W, H) => {
      const X = (v: number) => 14 + ((v - h.from) / (to - h.from)) * (W - 28);
      const base = H - 38;
      const box = H - 9;
      const tall = (c: number) => (c / most) * (base - 16);
      const bar = (W - 28) / h.counts.length;
      const inside = mark.filter((v) => v >= h.from && v <= to);
      return (
        <>
          {h.counts.map((c, i) => c > 0 && (
            <g key={i}>
              <rect class="bin" x={X(h.from + i * h.step) + 0.5} y={base - tall(c)} width={Math.max(1, bar - 1)} height={tall(c)} />
              {bar > textWidth(short(c)) + 2 && <text x={X(h.from + (i + 0.5) * h.step)} y={base - tall(c) - 4} text-anchor="middle">{short(c)}</text>}
            </g>
          ))}
          <path class="axis" d={`M0 ${base}H${W}`} />
          {ticks(h.from, to, Math.max(2, W / 60)).map((v) => <g key={v}><path class="axis" d={`M${X(v)} ${base}v5`} /><text x={Math.min(W - textWidth(short(v)) / 2, Math.max(textWidth(short(v)) / 2, X(v)))} y={base + 16} text-anchor="middle">{short(v)}</text></g>)}
          <path class="ink" d={`M${X(s.min)} ${box}H${X(s.q1)}M${X(s.q3)} ${box}H${X(s.max)}M${X(s.min)} ${box - 5}v10M${X(s.max)} ${box - 5}v10`} />
          <rect class="box" x={X(s.q1)} y={box - 7} width={Math.max(1, X(s.q3) - X(s.q1))} height={14} />
          <path class="ink strong" d={`M${X(s.median)} ${box - 7}v14`} />
          {inside.length === 2 && <rect class="band" x={X(inside[0]!)} y={4} width={X(inside[1]!) - X(inside[0]!)} height={base - 4} />}
          {inside.map((v) => <Hair key={v} x={X(v)} from={2} to={H} />)}
        </>
      );
    }}</Chart>
  );
}

/** Achsenkreuz mit Gitter; liefert die Umrechnung von Werten in Bildpunkte. */
function frame(W: number, H: number, [x0, x1]: [number, number], [y0, y1]: [number, number]) {
  const ys = ticks(y0, y1, Math.max(3, H / 45));
  const left = Math.min(W * 0.35, Math.max(12, ...ys.map((v) => textWidth(short(v)))) + 8);
  const X = (v: number) => left + ((v - x0) / (x1 - x0)) * (W - left - 8);
  const Y = (v: number) => H - 20 - ((v - y0) / (y1 - y0)) * (H - 30);
  const xs = ticks(x0, x1, W / 70);
  const grid = (
    <>
      <path class="gridline" d={xs.map((v) => `M${X(v)} 10V${H - 20}`).join('') + ys.map((v) => `M${left} ${Y(v)}H${W - 8}`).join('')} />
      <path class="axis" d={`M${left} 10V${H - 20}H${W - 8}`} />
      {xs.map((v) => <text key={`x${v}`} x={Math.min(W - textWidth(short(v)) / 2, X(v))} y={H - 6} text-anchor="middle">{short(v)}</text>)}
      {ys.map((v) => <text key={`y${v}`} x={left - 5} y={Y(v) + 4} text-anchor="end">{short(v)}</text>)}
    </>
  );
  return { X, Y, grid, left };
}
const padded = (from: number, to: number, by: number): [number, number] => {
  const gap = (to - from) * by || Math.abs(from) * 0.1 || 1;
  return [from - gap, to + gap];
};
const lineThrough = (points: [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');


function Scatter({ x, y, at, mark }: { x: number[]; y: number[]; at: ((x: number) => number) | null; mark: [number, number] | null }) {
  const least = (v: number[], m?: number) => v.reduce((a, b) => Math.min(a, b), m ?? Infinity);
  const most = (v: number[], m?: number) => v.reduce((a, b) => Math.max(a, b), m ?? -Infinity);
  const xs = padded(least(x, mark?.[0]), most(x, mark?.[0]), 0.06);
  const ys = padded(least(y, mark?.[1]), most(y, mark?.[1]), 0.1);
  const curve = at ? Array.from({ length: 121 }, (_, i) => { const v = xs[0] + ((xs[1] - xs[0]) * i) / 120; return [v, at(v)] as const; }).filter(([, v]) => Number.isFinite(v)) : [];
  const limit = (v: number) => Math.max(-2000, Math.min(4000, v));
  return (
    <Chart label={t('Punktwolke mit {n} Punkten und Kurve', { n: x.length })}>{(W, H) => {
      const { X, Y, grid, left } = frame(W, H, xs, ys);
      return (
        <>
          <clipPath id="plot-area"><rect x={left} y="10" width={W - left - 8} height={H - 30} /></clipPath>
          {grid}
          <path class="curve" clip-path="url(#plot-area)" d={lineThrough(curve.map(([a, b]) => [X(a), limit(Y(b))]))} />
          {x.slice(0, 2000).map((v, i) => <circle key={i} class="dot" cx={X(v)} cy={Y(y[i]!)} r="3" />)}
          {mark && <><Hair x={X(mark[0])} from={10} to={H - 20} /><path class="hot thin" d={`M${left} ${Y(mark[1])}H${X(mark[0])}`} /></>}
        </>
      );
    }}</Chart>
  );
}

/** Dichte oder Balken, gefärbt von a bis b; `hot` ist die Grenze, die ←/→ gerade verschiebt. */
function Bell({ dist, v, a, b, hot }: { dist: Dist; v: number[]; a: number; b: number; hot: number | null }) {
  const discrete = isDiscrete(dist);
  const plot = useMemo(() => {
    const [from, to] = span(dist, v);
    const count = discrete && to - from <= 400 ? to - from + 1 : 241;
    const points = Array.from({ length: count }, (_, i) => {
      const x = from + ((to - from) * i) / (count - 1 || 1);
      return [x, density(dist, v, discrete ? Math.round(x) : x)] as [number, number];
    }).filter(([, y]) => Number.isFinite(y));
    return { from, to, bars: discrete && to - from <= 80, points, top: Math.max(...points.map(([, y]) => y)) * 1.12 || 1 };
  }, [dist, v.join()]);
  const inside = ([x]: [number, number]) => x >= a && x <= b;
  const edge = (x: number) => [x, density(dist, v, discrete ? Math.round(x) : x)] as [number, number];
  const area = plot.points.filter(inside);
  if (!plot.bars && a <= b) {
    if (a > plot.from && a < plot.to) area.unshift(edge(a));
    if (b > plot.from && b < plot.to) area.push(edge(b));
  }
  return (
    <Chart label={t('Verteilung mit markiertem Bereich von a bis b')}>{(W, H) => {
      const [x0, x1] = plot.bars ? [plot.from - 0.5, plot.to + 0.5] : [plot.from, plot.to];
      const X = (x: number) => 14 + ((x - x0) / (x1 - x0)) * (W - 28);
      const Y = (y: number) => H - 19 - (y / plot.top) * (H - 23);
      const wide = Math.max(1, X(1) - X(0) - 1.5);
      return (
        <>
          {plot.bars
            ? plot.points.map(([x, y]) => <rect key={x} class={inside([x, y]) ? 'bin in' : 'bin'} x={X(x) - wide / 2} y={Y(y)} width={wide} height={Math.max(0, Y(0) - Y(y))} />)
            : (
              <>
                {area.length > 1 && <path class="area" d={`${lineThrough(area.map(([x, y]) => [X(x), Y(y)]))}L${X(area.at(-1)![0])} ${Y(0)}L${X(area[0]![0])} ${Y(0)}z`} />}
                <path class="curve" d={lineThrough(plot.points.map(([x, y]) => [X(x), Y(y)]))} />
              </>
            )}
          <path class="axis" d={`M0 ${Y(0)}H${W}`} />
          {ticks(plot.from, plot.to, W / 55).filter((x) => !discrete || Number.isInteger(x)).map((x) => <g key={x}><path class="axis" d={`M${X(x)} ${Y(0)}v5`} /><text x={Math.min(W - textWidth(short(x)) / 2, Math.max(textWidth(short(x)) / 2, X(x)))} y={H - 3} text-anchor="middle">{short(x)}</text></g>)}
          {[a, b].map((x, i) => x >= x0 && x <= x1 && x !== hot && <path key={i} class="limit" d={`M${X(x)} 4V${Y(0)}`} />)}
          {hot !== null && hot >= x0 && hot <= x1 && <Hair x={X(hot)} from={2} to={Y(0) + 5} />}
        </>
      );
    }}</Chart>
  );
}
/** Der Teil der Achse, auf dem fast alles liegt */
function span(dist: Dist, v: number[]): [number, number] {
  const [from, to] = dist === 'normal' ? [v[0]! - 4 * v[1]!, v[0]! + 4 * v[1]!] : dist === 't' ? [-5, 5]
    : dist === 'chi2' ? [0, quantile(dist, v, 0.995) * 1.1] : [quantile(dist, v, 0.0005) - 1, quantile(dist, v, 0.9995) + 1];
  return isDiscrete(dist) ? [Math.max(0, from), dist === 'binomial' ? Math.min(v[0]!, to) : to] : [from, to];
}

/* ---------- Zeilen unter dem Diagramm ---------- */

/** Berechneter Wert: OK setzt ihn ins Rechenfeld ein. */
const Fact = ({ name, side, v, id, count, lead }: { name: string; side?: string; v: number; id: string; count?: boolean; lead?: boolean }) => (
  <div class={lead ? 'lead' : undefined} onFocusCapture={() => { spot.value = id; }}><Line onClick={() => valueToCalc(v)} end={<span><Num v={v} count={count} /></span>}>{name}{side && <small>{side}</small>}</Line></div>
);
/** Eingabe: Ziffern schreiben hinein, ←/→ verstellt den Wert. */
const Ask = ({ name, id, children }: { name: string; id: string; children: ComponentChildren }) => (
  <label class={`line ask-row${spot.value === id ? ' on' : ''}`} onFocusCapture={(e) => { spot.value = id; e.currentTarget.scrollIntoView({ block: 'nearest' }); }}><span class="start">{name}</span><span class="turn">{children}</span></label>
);
/** Tasten für eine Ansicht mit solchen Zeilen. `turn` verstellt die Zeile mit dem Cursor; false: hier gibt es nichts zu verstellen. */
function useRows(turn: (by: 1 | -1) => false | void): void {
  const live = useRef(turn);
  live.current = turn;
  const first = () => { const el = document.querySelector<HTMLElement>('.stats .st-rows input, .stats .st-rows button'); if (el) { focusStop(el); textField()?.select(); } };
  useLanding(first);
  useEffect(() => {
    const sideways = (by: 1 | -1) => () => { if (!textField() || live.current(by) === false) return false; reselect(); };
    const next = () => (textField() ? void (moveFocus('down') || first()) : false);
    const off = [onCommand({ left: sideways(-1), right: sideways(1) }, 1), onCommand({ ok: next, equals: next, clear: () => (textField() ? void editCommand('clear') : first()) })];
    return () => off.forEach((f) => f());
  }, []);
}

/* ---------- Daten ---------- */

const cellAt = (r: number, c: number) => document.querySelector<HTMLInputElement>(`.cells [data-field="${r},${c}"]`);
/** Zeile und Spalte der Zelle mit dem Fokus */
function here(): [number, number] | null {
  const at = (document.activeElement as HTMLElement | null)?.dataset.field;
  return at && document.activeElement!.closest('.cells') ? (at.split(',').map(Number) as [number, number]) : null;
}
/** Setzt den Cursor in eine Zelle und scrollt sie vorher ins Bild, denn nur sichtbare Zeilen sind aufgebaut. */
function go(r: number, c: number): void {
  const list = document.querySelector<HTMLElement>('.cells .cell-list');
  if (!list) return;
  const height = list.querySelector<HTMLElement>('.cell-row')?.offsetHeight ?? 26;
  if (r * height < list.scrollTop) list.scrollTop = r * height;
  else if ((r + 1) * height > list.scrollTop + list.clientHeight) list.scrollTop = (r + 1) * height - list.clientHeight;
  const focus = () => { const el = cellAt(r, c); el?.focus({ preventScroll: true }); el?.select(); return !!el; };
  if (!focus()) later(focus);
}
function step(by: 1 | -1, vertical: boolean): void {
  const cols = columns(data.value);
  const last = data.value.rows.length;
  const at = here();
  if (!at) return go(last, 0);
  const [r, c] = at;
  if (vertical) return go(Math.max(0, Math.min(last, r + by)), c);
  const i = cols.indexOf(c) + by;
  if (i < cols.length) return go(r, cols[i]!);
  // Aus der leeren letzten Zeile geht es nicht weiter nach unten.
  go(Math.min(last, r + 1), 0);
}
function write(r: number, c: number, text: string): void {
  const rows = [...data.value.rows];
  while (rows.length <= r) rows.push(['', '', '']);
  rows[r] = rows[r]!.map((v, i) => (i === c ? text : v)) as Row;
  // Leere Zeilen am Ende fallen weg.
  while (rows.length && !rows.at(-1)!.some((v) => v.trim())) rows.pop();
  change({ rows }, `${r},${c}`);
}

/** Löscht die Zeile mit dem Cursor. */
function dropRow(): void {
  const [r, c] = here() ?? [data.value.rows.length - 1, 0];
  if (r < 0 || r >= data.value.rows.length) return say(t('Diese Zeile ist schon leer'));
  change({ rows: data.value.rows.filter((_, k) => k !== r) });
  later(() => go(Math.min(r, data.value.rows.length), c));
}
const clearAll = () => { change({ rows: [] }); say(t('Geleert, ↶ holt alles zurück')); later(() => go(0, 0)); };
/** Blendet y oder die Anzahl ein oder aus. Kam eine Spalte dazu, geht es dort oben weiter. */
const toggleColumn = (key: 'two' | 'freq') => {
  const at = here() ?? [data.value.rows.length, 0];
  const c = key === 'two' ? 1 : 2;
  change({ [key]: !data.value[key] });
  later(() => (data.value[key] && data.value.rows.length ? go(0, c) : go(at[0], columns(data.value).includes(at[1]) ? at[1] : 0)));
};

/** Übernimmt eine eingefügte Spalte oder Tabelle ab der Zelle mit dem Fokus. false: der Browser soll selbst einfügen. */
function paste(text: string): boolean {
  const p = parseTable(text, numberFormat.value.decimal);
  let block = p.rows;
  if (!block.length) {
    if (!/[\n\t;]/.test(text.trim()) && here()) return false;
    say(t('Darin steht keine Zahl'));
    return true;
  }
  if (here() && /^[+-]?\d*[.,]?\d*$/.test(text.trim())) return false;
  const { two, freq, rows: old } = data.value;
  const wide = Math.max(...block.map((r) => r.findLastIndex(Boolean) + 1));
  // Zwei Werte in einer Zeile sind bei nur einer Spalte einfach zwei Werte.
  if (block.length === 1 && wide === 2 && !two && !freq) block = block[0]!.map((v) => [v]);
  const next: Data = { rows: [...old], two: two || (block !== p.rows ? false : wide > 1 && !freq), freq };
  const cols = columns(next);
  const [r0, c0] = here() ?? [old.length, 0];
  const first = Math.max(0, Math.min(cols.indexOf(c0), cols.length - wide));
  const used = block.slice(0, MAX_DATA - r0);
  used.forEach((line, i) => {
    const row = [...(next.rows[r0 + i] ?? ['', '', ''])] as Row;
    line.forEach((v, j) => { const c = cols[first + j]; if (c !== undefined) row[c] = localize(v); });
    next.rows[r0 + i] = row;
  });
  change(next);
  const n = used.length;
  if (n < block.length) say(t('Mehr als {n} Zeilen gehen nicht', { n: short(MAX_DATA) }));
  else if (p.thousands) say(t(p.thousands === '.' ? '{n} Zeilen, Punkt trennt Tausender' : '{n} Zeilen, Komma trennt Tausender', { n }));
  else if (p.skipped) say(t('{n} Zeilen eingefügt, {skipped} ohne Zahl', { n, skipped: p.skipped }));
  else say(n === 1 ? t('Eine Zeile eingefügt') : t('{n} Zeilen eingefügt', { n }));
  later(() => go(r0 + n, cols[first]!));
  return true;
}
async function pasteButton(): Promise<void> {
  try {
    paste(await navigator.clipboard.readText());
  } catch {
    say(t('Drücke Strg + V zum Einfügen'));
  }
}


function Cells({ n }: { n: Numbers }) {
  const list = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState({ top: 0, height: 400, row: 26 });
  const measure = () => {
    const el = list.current!;
    const row = el.querySelector<HTMLElement>('.cell-row')?.offsetHeight || 26;
    setSeen((s) => (s.top === el.scrollTop && s.height === el.clientHeight && s.row === row ? s : { top: el.scrollTop, height: el.clientHeight, row }));
  };
  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list.current!);
    return () => observer.disconnect();
  }, []);
  useLanding(() => go(data.value.rows.length, 0));
  useEffect(() => {
    // Einfügen geht auch, wenn gerade keine Zelle aktiv ist.
    const onPaste = (e: ClipboardEvent) => { if (paste(e.clipboardData?.getData('text') ?? '')) e.preventDefault(); };
    document.addEventListener('paste', onPaste);
    const off = onCommand({
      ok: () => step(1, false), equals: () => step(1, false), up: () => step(-1, true), down: () => step(1, true),
      undo: () => { travel(true); later(() => { if (!here()) go(data.value.rows.length, 0); }); }, redo: () => travel(false),
      clear: () => { if (textField()) editCommand('clear'); else go(data.value.rows.length, 0); },
    });
    return () => { document.removeEventListener('paste', onPaste); off(); };
  }, []);
  const { rows, two } = data.value;
  const cols = columns(data.value);
  const NAMES = ['x', 'y', t('Anzahl')];
  const total = rows.length + 1;
  const from = Math.max(0, Math.min(total - 1, Math.floor(seen.top / seen.row) - 8));
  const to = Math.min(total, Math.ceil((seen.top + seen.height) / seen.row) + 8);
  const s = useMemo(() => summary(n.one[0].v, n.one[0].w), [n]);
  const keys = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (e.ctrlKey && !e.altKey && (key === 'z' || key === 'y')) { e.preventDefault(); travel(key === 'z' && !e.shiftKey); }
  };
  return (
    <div class="cells" style={{ '--cols': cols.length }} onKeyDown={keys}>
      {cols.length > 1 && <div class="cell-head" aria-hidden="true"><span />{cols.map((c) => <b key={c}>{NAMES[c]}</b>)}</div>}
      <div class="cell-list" ref={list} onScroll={measure}>
        <div style={{ height: `${from * seen.row}px` }} />
        {Array.from({ length: to - from }, (_, i) => {
          const r = from + i;
          const row = rows[r];
          return (
            <div class="cell-row" key={r}>
              <small aria-hidden="true">{r + 1}</small>
              {cols.map((c) => (
                <Field key={c} id={`${r},${c}`} value={row?.[c] ?? ''} label={t('Zeile {n}, {name}', { n: r + 1, name: NAMES[c]! })} bad={!!row && Number.isNaN(cell(row[c]!, c))}
                  placeholder={c === 2 && row ? '1' : !rows.length && c === 0 ? t('Zahl') : undefined} onInput={(v) => write(r, c, v)} />
              ))}
            </div>
          );
        })}
        <div style={{ height: `${(total - to) * seen.row}px` }} />
      </div>
      <div class={`tally${n.bad ? ' bad' : ''}`} role="status">
        {n.bad ? (n.bad.c === 2 ? t('Zeile {n}: Die Anzahl muss eine ganze Zahl ab 0 sein.', { n: n.bad.row + 1 }) : t('Zeile {n}: „{text}“ ist keine Zahl und zählt nicht mit.', { n: n.bad.row + 1, text: n.bad.text }))
          : s && <><span>{t(s.n === 1 ? '{n} Wert' : '{n} Werte', { n: short(s.n) })}</span><span>{t('Mittelwert')}{two && ' x'}<b><Num v={s.mean} /></b></span></>}
      </div>
    </div>
  );
}

/* ---------- Kennzahlen ---------- */

const show = (tab: Tab) => { spot.value = ''; patch({ tab }); };
/** Leere Ansicht: ein kurzer Satz und die Zeile, die weiterhilft. */
const Missing = ({ text, go: name, act }: { text: string; go: string; act: () => void }) => (
  <div class="missing st-rows"><p>{text}</p><Line onClick={act}>{name}</Line></div>
);

function Facts({ n }: { n: Numbers }) {
  const { method, chart } = view.value;
  const { two } = data.value;
  const col = two ? view.value.column : 0;
  const { v, w } = n.one[col];
  const s = useMemo(() => summary(v, w, method), [v, w, method]);
  useRows(() => false);
  if (!s) return <Missing text={col && n.one[0].v.length ? t('In dieser Spalte steht noch keine Zahl.') : t('Noch keine Daten')} go={t('Zahlen eingeben')} act={() => show('data')} />;
  const around = (d: number) => [s.mean - d, s.mean + d];
  const marks: Record<string, number[]> = { mean: [s.mean], median: [s.median], sdS: around(s.sdS), sdP: around(s.sdP), min: [s.min], q1: [s.q1], q3: [s.q3], max: [s.max], range: [s.min, s.max], ...Object.fromEntries(s.modes.map((m, i) => [`mode${i}`, [m]])) };
  const [sample, whole] = [t('Stichprobe'), t('Gesamtheit')];
  return (
    <div class={`facts${chart ? ' charted' : ''}`}>
      <Spread s={s} values={v} counts={w} mark={(marks[spot.value] ?? []).filter(Number.isFinite)} />
      <div class="st-rows">
        <Fact lead id="mean" name={t('Mittelwert')} side={two ? 'xy'[col] : undefined} v={s.mean} />
        <Fact id="median" name={t('Median')} v={s.median} />
        <Fact id="sdS" name={t('Standardabweichung')} side="s" v={s.sdS} />
        <Fact id="n" name={t('Anzahl')} v={s.n} count />
        <Fact id="sum" name={t('Summe')} v={s.sum} />
        <Fact id="min" name={t('Kleinster Wert')} v={s.min} />
        <Fact id="max" name={t('Größter Wert')} v={s.max} />
        <Fact id="range" name={t('Spannweite')} v={s.range} />
        {s.modes.slice(0, 4).map((m, i) => <Fact key={m} id={`mode${i}`} name={t('Häufigster Wert')} side={i === 3 && s.modes.length > 4 ? t('und {n} weitere', { n: s.modes.length - 4 }) : undefined} v={m} />)}
        <Fact id="q1" name={t('Unteres Quartil')} side="Q₁" v={s.q1} />
        <Fact id="q3" name={t('Oberes Quartil')} side="Q₃" v={s.q3} />
        <Fact id="varS" name={t('Varianz')} side={`s², ${sample}`} v={s.varS} />
        <Fact id="sdP" name={t('Standardabweichung')} side={`σ, ${whole}`} v={s.sdP} />
        <Fact id="varP" name={t('Varianz')} side={`σ², ${whole}`} v={s.varP} />
      </div>
    </div>
  );
}

/* ---------- Regression ---------- */

const MODELS: [Model, string][] = [['lin', 'Linear'], ['quad', 'Quadratisch'], ['exp', 'Exponentiell'], ['pow', 'Potenz'], ['log', 'Logarithmisch']];
const WHY: Record<Exclude<FitProblem, 'few' | 'sameX'>, string> = {
  xPositive: 'Diese Kurve geht nur, wenn alle x größer als 0 sind.',
  yPositive: 'Diese Kurve geht nur, wenn alle y größer als 0 sind.',
  range: 'Die x-Werte liegen zu weit von 0 weg. Zähle x zum Beispiel ab dem ersten Jahr.',
};

/** Legt die Kurve in den Graph. false: dort ist kein Platz mehr. */
function toGraph(latex: string): boolean {
  const list = functions.value;
  const same = list.indexOf(latex);
  const free = list.findIndex((f) => !f.trim());
  const at = same >= 0 ? same : free >= 0 ? free : list.length;
  if (at > 3) { say(t('Im Graph ist kein Platz mehr')); return false; }
  if (same < 0) functions.value = at < list.length ? list.map((f, i) => (i === at ? latex : f)) : [...list, latex];
  say(t(same >= 0 ? 'Steht schon als {name}(x) im Graph' : 'Steht jetzt als {name}(x) im Graph', { name: 'fghk'[at]! }));
  return true;
}

const fitOf = (n: Numbers) => fit(view.value.model, n.pairs.x, n.pairs.y, n.pairs.w);

function FitTab({ n }: { n: Numbers }) {
  const { model, at } = view.value;
  const { x, y } = n.pairs;
  const f = useMemo(() => fitOf(n), [n, model]);
  const [low, high] = [x.reduce((a, b) => Math.min(a, b), Infinity), x.reduce((a, b) => Math.max(a, b), -Infinity)];
  const stepX = niceStep((high - low || 1) / 40);
  useRows((by) => { if (!x.length) return false; patch({ at: localize(nudge(at, stepX, by, { start: Number((Math.round((low + high) / 2 / stepX) * stepX).toPrecision(12)) })) }); });
  if (!data.value.two) return <Missing text={t('Eine Kurve braucht Paare aus x und y.')} go={t('Spalte y dazu')} act={() => { show('data'); later(() => toggleColumn('two')); }} />;
  if (!x.length) return <Missing text={t('Eine Kurve braucht Paare aus x und y.')} go={t('Zahlen eingeben')} act={() => show('data')} />;
  const need = model === 'quad' ? 3 : 2;
  const value = at.trim() ? readValue(at) : null;
  const guess = f.ok && value?.ok ? f.at(value.value) : NaN;
  // Wie bei Taschenrechnern üblich, gelten r und R² hier für die logarithmierten Werte.
  const logs = model === 'exp' || model === 'pow' ? t('logarithmiert') : undefined;
  const outside = value?.ok && (value.value < low || value.value > high);
  return (
    <>
      <div class="law" role="status">
        <small>{t(MODELS.find(([m]) => m === model)![1])}</small>
        {f.ok ? <Tex>{localLatex(`y=${equation(model, f.params, 5)}`)}</Tex>
          : <span class="why">{f.why === 'few' ? t('Dafür braucht es mindestens {n} Punkte.', { n: need }) : f.why === 'sameX' ? t('Dafür braucht es mindestens {n} verschiedene x-Werte.', { n: need }) : t(WHY[f.why])}</span>}
      </div>
      <Scatter x={x} y={y} at={f.ok ? f.at : null} mark={value?.ok && Number.isFinite(guess) ? [value.value, guess] : null} />
      <div class="st-rows">
        {f.ok && (
          <>
            <Ask id="at" name="x ="><Field value={localize(at)} label={t('x für die Vorhersage')} placeholder="?" bad={!!value && !value.ok} onInput={(v) => patch({ at: v })} /></Ask>
            {value?.ok && Number.isNaN(guess) && <p class="note">{t(WHY.xPositive)}</p>}
            {outside && !Number.isNaN(guess) && <p class="note">{t('Außerhalb der Daten, unsicher')}</p>}
            {value?.ok && !Number.isNaN(guess) && <Fact lead id="y" name="y ≈" v={guess} />}
            <Fact id="r2" name="R²" side={logs} v={f.r2} />
            {f.r !== null && <Fact id="r" name="r" side={logs} v={f.r} />}
            {f.params.map((p, i) => <Fact key={i} id={`p${i}`} name={'abc'[i]!} v={p} />)}
          </>
        )}
      </div>
    </>
  );
}

/* ---------- Verteilungen ---------- */

const chance = persisted('stats.dist', {
  dist: 'normal' as Dist, a: '-1', b: '1', p: '0.95',
  params: { normal: ['0', '1'], binomial: ['10', '0.5'], poisson: ['3'], t: ['10'], chi2: ['5'] } as Record<Dist, string[]>,
});
const setChance = (next: Partial<typeof chance.value>) => (chance.value = { ...chance.value, ...next });
const DISTS: [Dist, string][] = [['normal', 'Normalverteilung'], ['binomial', 'Binomialverteilung'], ['poisson', 'Poisson-Verteilung'], ['t', 'Student-t-Verteilung'], ['chi2', 'Chi-Quadrat-Verteilung']];
const PARAM_NAME: Record<Param, string> = { mu: 'Mittelwert μ', sigma: 'Standardabw. σ', n: 'Versuche n', p: 'Trefferchance p', lambda: 'Mittelwert λ', nu: 'Freiheitsgrade ν' };
const PARAM_RULE: Record<Param, string> = {
  mu: 'μ muss eine Zahl sein.', sigma: 'σ muss größer als 0 sein.', n: 'n muss eine ganze Zahl von 0 bis {max} sein.', p: 'p muss zwischen 0 und 1 liegen.',
  lambda: 'λ muss zwischen 0 und {max} liegen.', nu: 'ν muss größer als 0 und höchstens {max} sein.',
};

const number = (s: string) => { const r = readValue(s); return r.ok ? r.value : NaN; };
const inRange = (p: number) => p >= 0 && p <= 1;

/** Wechselt die Verteilung. Wo nur ganze Zahlen vorkommen, rasten die Grenzen darauf ein. */
function setDist(next: Dist): void {
  const { a, b } = chance.value;
  const whole = (s: string) => { const v = Math.max(0, Math.round(number(s))); return Number.isFinite(v) ? String(v) : s; };
  spot.value = 'a';
  setChance(isDiscrete(next) ? { dist: next, a: whole(a), b: whole(b) } : { dist: next });
  later(() => { const el = document.querySelector<HTMLInputElement>('.stats .st-rows input'); if (el) { focusStop(el); el.select(); } });
}
/** Alles, was zur eingestellten Verteilung gehört */
function solveChance() {
  const { dist, a, b, p, params } = chance.value;
  const v = params[dist].map(number);
  const [from, to, share] = [number(a), number(b), number(p)];
  const wrong = problem(dist, v);
  if (wrong) return { dist, v, from, to, share, wrong, r: null };
  const upper = isDiscrete(dist) ? cdf(dist, v, Math.ceil(to) - 1)[1] : cdf(dist, v, to)[1];
  return { dist, v, from, to, share, wrong, r: { point: density(dist, v, to), lower: cdf(dist, v, to)[0], upper, inside: interval(dist, v, from, to), x: inRange(share) ? quantile(dist, v, share) : NaN } };
}
/** Die große Zahl oben: Wahrscheinlichkeit von a bis b oder, auf der Zeile dafür, das Quantil. */
const headline = () => { const { r } = solveChance(); return r ? (spot.value === 'p' ? r.x : r.inside) : NaN; };

function DistTab() {
  const { dist, a, b, p, params } = chance.value;
  const { v, from, to, share, wrong, r } = useMemo(solveChance, [chance.value]);
  const discrete = isDiscrete(dist);
  const [low, high] = wrong ? [-4, 4] : span(dist, v);
  const stepX = discrete ? Math.max(1, niceStep((high - low) / 80)) : niceStep((high - low) / 80);
  const setParam = (i: number, text: string) => setChance({ params: { ...params, [dist]: params[dist].map((o, k) => (k === i ? text : o)) } });
  useRows((by) => {
    const at = spot.value;
    if (at === 'a') return void setChance({ a: localize(nudge(a, stepX, by)) });
    if (at === 'b') return void setChance({ b: localize(nudge(b, stepX, by)) });
    if (at === 'p') return void setChance({ p: localize(nudge(p, 0.01, by, { min: 0, max: 1, start: 0.95 })) });
    const i = PARAMS[dist].findIndex((name) => name === at.slice(1));
    if (i < 0) return false;
    const name = PARAMS[dist][i]!;
    const old = params[dist][i]!;
    // Kleine Werte werden feiner verstellt, damit σ und λ nie auf 0 springen.
    const fine = niceStep((Math.abs(number(old)) || 1) / 20);
    const [size, limits] = { mu: [stepX, {}], sigma: [fine, { min: fine }], n: [1, { min: 0, max: LIMIT }], p: [0.01, { min: 0, max: 1 }], lambda: [fine, { min: 0, max: LIMIT }], nu: [1, { min: 1, max: LIMIT }] }[name] as [number, { min?: number; max?: number }];
    setParam(i, localize(nudge(old, size, by, limits)));
  });
  const B = Number.isNaN(to) ? 'b' : short(to);
  const A = Number.isNaN(from) ? 'a' : short(from);
  const back = spot.value === 'p';
  const big = headline();
  const hot = { a: from, b: to, p: r?.x ?? NaN }[spot.value];
  const error = wrong ? t(PARAM_RULE[wrong], { max: short(LIMIT) }) : back && !inRange(share) ? t('Diese Wahrscheinlichkeit muss zwischen 0 und 1 liegen.') : !back && from > to ? t('a ist größer als b.') : '';
  return (
    <>
      <div class="law" role="status">
        <small>{t(DISTS.find(([d]) => d === dist)![1])}<span>{back ? `P(X ≤ x) ${discrete ? '≥' : '='} ${Number.isNaN(share) ? '?' : short(share)}` : `P(${A} ≤ X ≤ ${B})`}</span></small>
        {error ? <span class="why">{error}</span> : <b class="big">{back && 'x = '}{Number.isNaN(big) ? '?' : <Digits text={approxText([String(big), '0'])} />}</b>}
      </div>
      {!wrong && <Bell dist={dist} v={v} a={back ? -Infinity : from} b={back ? r!.x : to} hot={hot !== undefined && Number.isFinite(hot) ? hot : null} />}
      <div class="st-rows">
        <Ask id="a" name={t('Von')}><Field value={localize(a)} label={t('Von')} bad={Number.isNaN(from)} onInput={(text) => setChance({ a: text })} /></Ask>
        <Ask id="b" name={t('Bis')}><Field value={localize(b)} label={t('Bis')} bad={Number.isNaN(to)} onInput={(text) => setChance({ b: text })} /></Ask>
        {PARAMS[dist].map((name, i) => <Ask key={`${dist}${name}`} id={`=${name}`} name={t(PARAM_NAME[name])}><Field value={localize(params[dist][i]!)} label={t(PARAM_NAME[name])} bad={wrong === name} onInput={(text) => setParam(i, text)} /></Ask>)}
        <Ask id="p" name={t('Grenze suchen zu P')}><Field value={localize(p)} label={t('Wahrscheinlichkeit für das Quantil')} bad={!inRange(share)} onInput={(text) => setChance({ p: text })} /></Ask>
        {r && <Fact id="lower" name={`P(X ≤ ${B})`} v={r.lower} />}
        {r && <Fact id="upper" name={`P(X ≥ ${B})`} v={r.upper} />}
        {r && <Fact id="point" name={discrete ? `P(X = ${B})` : `${t('Dichte')} f(${B})`} v={r.point} />}
      </div>
    </>
  );
}

/* ---------- Bereich ---------- */

const TABS: [Tab, string][] = [['data', 'Daten'], ['sum', 'Ergebnis'], ['fit', 'Kurve']];

export function Statistics() {
  const { tab, model, column, method, chart } = view.value;
  const { rows, two, freq } = data.value;
  const n = useMemo(() => numbers(data.value), [data.value]);
  const [empty, line] = [!rows.length, tab === 'fit' && two ? fitOf(n) : null];
  const own: Omit<Soft, 'more'>[] = {
    data: [
      { label: t('Spalte y'), act: () => toggleColumn('two'), on: two }, { label: t('Spalte Anzahl'), act: () => toggleColumn('freq'), on: freq },
      { label: t('Einfügen'), name: t('Aus Zwischenablage einfügen'), act: () => void pasteButton() },
      { label: t('Beispiel'), name: t('Beispiel laden'), act: () => { example(two); later(() => go(data.value.rows.length, 0)); }, off: !empty },
      { label: t('Zeile löschen'), act: dropRow, off: empty }, { label: t('Leeren'), name: t('Alle Zeilen löschen'), act: clearAll, off: empty },
    ],
    sum: [
      { label: t('Spalte y auswerten'), act: () => patch({ column: column ? 0 : 1 }), on: !!column, off: !two },
      // Im Querformat ist das Diagramm immer zu sehen.
      { label: t('Diagramm'), act: () => patch({ chart: !chart }), on: chart, off: empty || !!document.querySelector('.device.wide') },
      { label: t('Quartile wie in Excel'), act: () => patch({ method: method === 'halves' ? 'excel' : 'halves' }), on: method === 'excel', off: empty },
    ],
    fit: [
      ...MODELS.map(([m, name]) => ({ label: t(name), act: () => patch({ model: m }), on: model === m, off: !two })),
      { label: t('Im Graph zeichnen'), act: () => { if (line?.ok && toGraph(equation(model, line.params))) mode.value = 'graph'; }, off: !line?.ok },
    ],
    dist: [...DISTS.map(([d, name]) => ({ label: t(name), act: () => setDist(d), on: chance.value.dist === d })), { label: t('Einsetzen'), name: t('Ergebnis einsetzen'), act: () => valueToCalc(headline()) }],
  }[tab];
  const keys: SoftKeys = [...TABS.map(([id, name]) => ({ label: t(name), on: tab === id, act: () => show(id) })), ...own.map((k) => ({ ...k, more: true }))];
  useSoft(tab === 'dist' ? keys : [...keys, { label: t('Verteilungen'), act: () => show('dist'), more: true }]);
  return (
    <div class="view stats">
      {tab === 'data' ? <Cells n={n} /> : tab === 'sum' ? <Facts n={n} /> : tab === 'fit' ? <FitTab n={n} /> : <DistTab />}
    </div>
  );
}
