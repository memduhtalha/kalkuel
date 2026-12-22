import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cdf, density, type Dist, interval, isDiscrete, LIMIT, type Param, PARAMS, problem, quantile } from '../../core/distributions';
import { localLatex, numberFormat } from '../../core/format';
import { equation, fit, type FitProblem, histogram, type Model, niceStep, type QuartileMethod, type Summary, summary } from '../../core/stats';
import { parseTable, readValue } from '../../core/values';
import { t } from '../../i18n';
import { ICON } from '../keys';
import { functions, persisted, say } from '../state';
import { editCommand, onCommand, textField } from '../target';
import { Tex } from '../Tex';
import { Field, localize, nextInput, Num, short, useWidth } from './parts';
import './statistics.css';

type Row = [x: string, y: string, count: string];
interface Data { rows: Row[]; two: boolean; freq: boolean }
type Tab = 'data' | 'fit' | 'dist';

const data = persisted<Data>('stats', { rows: [], two: false, freq: false });
const view = persisted('stats.view', { tab: 'data' as Tab, column: 0 as 0 | 1, method: 'halves' as QuartileMethod, model: 'lin' as Model, at: '' });
const patch = (p: Partial<typeof view.value>) => (view.value = { ...view.value, ...p });
const MAX_DATA = 10_000;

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
/** Nach einem Mausklick auf eine Auswahl ins erste Feld, damit die Zifferntasten gleich wirken. Mit der Tastatur bleibt der Fokus stehen. */
function land(e: MouseEvent): void {
  if (!e.detail) return;
  later(() => {
    if (view.value.tab === 'data') return go(data.value.rows.length, 0);
    const el = document.querySelector<HTMLInputElement>('.stats .list input');
    el?.focus({ preventScroll: true });
    el?.select();
  });
}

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

/* ---------- Diagramme ---------- */

/** Runde Achsenwerte zwischen from und to. */
function ticks(from: number, to: number, count: number): number[] {
  if (!(to > from)) return [from];
  const step = niceStep((to - from) / count);
  const first = Math.ceil(from / step - 1e-9);
  return Array.from({ length: Math.max(0, Math.floor(to / step + 1e-9) - first + 1) }, (_, i) => (first + i) * step);
}
const textWidth = (s: string) => s.length * 6.4;

function Spread({ s, values, counts }: { s: Summary; values: number[]; counts: number[] }) {
  const [ref, W] = useWidth();
  const h = useMemo(() => histogram(values, counts), [values, counts]);
  const to = h.from + h.step * h.counts.length;
  const [H, base, box] = [142, 92, 128];
  const X = (v: number) => 10 + ((v - h.from) / (to - h.from)) * (W - 20);
  const most = Math.max(...h.counts);
  const tall = (c: number) => (c / most) * (base - 16);
  const bar = (W - 20) / h.counts.length;
  return (
    <figure ref={ref} class="chart">
      {W > 60 && (
        <svg width={W} height={H} role="img" aria-label={t('Histogramm mit {n} Klassen und Boxplot', { n: h.counts.length })}>
          {h.counts.map((c, i) => c > 0 && (
            <g key={i}>
              <rect class="bin" x={X(h.from + i * h.step) + 0.5} y={base - tall(c)} width={Math.max(1, bar - 1)} height={tall(c)}>
                <title>{t('{from} bis unter {to}: {n}', { from: short(h.from + i * h.step), to: short(h.from + (i + 1) * h.step), n: short(c) })}</title>
              </rect>
              {bar > textWidth(short(c)) + 2 && <text x={X(h.from + (i + 0.5) * h.step)} y={base - tall(c) - 3} text-anchor="middle">{short(c)}</text>}
            </g>
          ))}
          <path class="axis" d={`M10 ${base}H${W - 10}`} />
          {ticks(h.from, to, Math.max(2, W / 60)).map((v) => <text key={v} x={Math.min(W - textWidth(short(v)) / 2, Math.max(textWidth(short(v)) / 2, X(v)))} y={base + 14} text-anchor="middle">{short(v)}</text>)}
          <path class="ink" d={`M${X(s.min)} ${box}H${X(s.q1)}M${X(s.q3)} ${box}H${X(s.max)}M${X(s.min)} ${box - 6}v12M${X(s.max)} ${box - 6}v12`} />
          <rect class="box" x={X(s.q1)} y={box - 10} width={Math.max(1, X(s.q3) - X(s.q1))} height={20} />
          <path class="ink strong" d={`M${X(s.median)} ${box - 10}v20`} />
        </svg>
      )}
      <figcaption>{t('Balken: wie oft. Kasten: Quartile, dicker Strich: Median.')}</figcaption>
    </figure>
  );
}

/** Achsenkreuz mit Gitter; liefert die Umrechnung von Werten in Bildpunkte. */
function frame(W: number, H: number, [x0, x1]: [number, number], [y0, y1]: [number, number]) {
  const ys = ticks(y0, y1, H / 45);
  const left = Math.min(W * 0.35, Math.max(...ys.map((v) => textWidth(short(v)))) + 8);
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
  const [ref, W] = useWidth();
  const H = Math.round(Math.max(150, Math.min(340, W * 0.62)));
  const xs = padded(Math.min(...x, mark?.[0] ?? Infinity), Math.max(...x, mark?.[0] ?? -Infinity), 0.06);
  const ys = padded(Math.min(...y, mark?.[1] ?? Infinity), Math.max(...y, mark?.[1] ?? -Infinity), 0.1);
  const { X, Y, grid, left } = frame(W, H, xs, ys);
  const curve = at ? Array.from({ length: 121 }, (_, i) => { const v = xs[0] + ((xs[1] - xs[0]) * i) / 120; return [v, at(v)] as const; }).filter(([, v]) => Number.isFinite(v)) : [];
  const limit = (v: number) => Math.max(-2000, Math.min(4000, v));
  return (
    <figure ref={ref} class="chart">
      {W > 60 && (
        <svg width={W} height={H} role="img" aria-label={t('Punktwolke mit {n} Punkten und Kurve', { n: x.length })}>
          <clipPath id="plot-area"><rect x={left} y="10" width={W - left - 8} height={H - 30} /></clipPath>
          {grid}
          <path class="curve" clip-path="url(#plot-area)" d={lineThrough(curve.map(([a, b]) => [X(a), limit(Y(b))]))} />
          {x.slice(0, 2000).map((v, i) => <circle key={i} class="dot" cx={X(v)} cy={Y(y[i]!)} r="3.6" />)}
          {mark && <path class="mark" d={`M${X(mark[0])} ${Y(mark[1]) - 7}l7 7-7 7-7-7z`} />}
        </svg>
      )}
    </figure>
  );
}

function Bell({ dist, v, a, b }: { dist: Dist; v: number[]; a: number; b: number }) {
  const [ref, W] = useWidth();
  const H = Math.round(Math.max(140, Math.min(300, W * 0.5)));
  const discrete = isDiscrete(dist);
  const plot = useMemo(() => {
    let [from, to] = dist === 'normal' ? [v[0]! - 4 * v[1]!, v[0]! + 4 * v[1]!] : dist === 't' ? [-5, 5]
      : dist === 'chi2' ? [0, quantile(dist, v, 0.995) * 1.1] : [quantile(dist, v, 0.0005) - 1, quantile(dist, v, 0.9995) + 1];
    if (discrete) [from, to] = [Math.max(0, from), dist === 'binomial' ? Math.min(v[0]!, to) : to];
    const count = discrete && to - from <= 400 ? to - from + 1 : 241;
    const points = Array.from({ length: count }, (_, i) => {
      const x = from + ((to - from) * i) / (count - 1);
      return [x, density(dist, v, discrete ? Math.round(x) : x)] as [number, number];
    }).filter(([, y]) => Number.isFinite(y));
    return { from, to, bars: discrete && to - from <= 80, points, top: Math.max(...points.map(([, y]) => y)) * 1.12 || 1 };
  }, [dist, v.join()]);
  const { X, Y, grid, left } = frame(W, H, plot.bars ? [plot.from - 0.5, plot.to + 0.5] : [plot.from, plot.to], [0, plot.top]);
  const inside = ([x]: [number, number]) => x >= a && x <= b;
  const edge = (x: number) => [x, density(dist, v, discrete ? Math.round(x) : x)] as [number, number];
  const area = plot.points.filter(inside);
  if (!plot.bars && a <= b) {
    if (a > plot.from && a < plot.to) area.unshift(edge(a));
    if (b > plot.from && b < plot.to) area.push(edge(b));
  }
  const wide = Math.max(1, X(1) - X(0) - 1.5);
  return (
    <figure ref={ref} class="chart">
      {W > 60 && (
        <svg width={W} height={H} role="img" aria-label={t('Verteilung mit markiertem Bereich von a bis b')}>
          {grid}
          {plot.bars
            ? plot.points.map(([x, y]) => <rect key={x} class={inside([x, y]) ? 'bin in' : 'bin'} x={X(x) - wide / 2} y={Y(y)} width={wide} height={Math.max(0, Y(0) - Y(y))}><title>{`P(X = ${short(x)}) = ${short(y)}`}</title></rect>)
            : (
              <>
                {area.length > 1 && <path class="area" d={`${lineThrough(area.map(([x, y]) => [X(x), Y(y)]))}L${X(area.at(-1)![0])} ${Y(0)}L${X(area[0]![0])} ${Y(0)}z`} />}
                <path class="curve" d={lineThrough(plot.points.map(([x, y]) => [X(x), Y(y)]))} />
              </>
            )}
          {a <= b && [['a', a, -0.5] as const, ['b', b, 0.5] as const].map(([name, x, side]) => {
            const px = X(plot.bars ? Math.round(x) + side : x);
            return px >= left && px <= W - 7 && <g key={name}><path class="limit" d={`M${px} 14V${H - 20}`} /><text class="name" x={px} y="11" text-anchor="middle">{name}</text></g>;
          })}
        </svg>
      )}
    </figure>
  );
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
  const list = document.querySelector<HTMLElement>('.cells .list');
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

function Cells() {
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
  const { rows } = data.value;
  const cols = columns(data.value);
  const NAMES = ['x', 'y', t('Anzahl')];
  const total = rows.length + 1;
  const from = Math.max(0, Math.min(total - 1, Math.floor(seen.top / seen.row) - 8));
  const to = Math.min(total, Math.ceil((seen.top + seen.height) / seen.row) + 8);
  return (
    <div class="cells" style={{ '--cols': cols.length }}>
      <div class="cell-head" aria-hidden="true"><span />{cols.map((c) => <b key={c}>{NAMES[c]}</b>)}<span /></div>
      <div class="list" ref={list} onScroll={measure}>
        <div style={{ height: `${from * seen.row}px` }} />
        {Array.from({ length: to - from }, (_, i) => {
          const r = from + i;
          const row = rows[r];
          return (
            <div class="cell-row" key={r}>
              <small aria-hidden="true">{r + 1}</small>
              {cols.map((c) => (
                <Field key={c} id={`${r},${c}`} value={row?.[c] ?? ''} label={t('Zeile {n}, {name}', { n: r + 1, name: NAMES[c]! })} bad={!!row && Number.isNaN(cell(row[c]!, c))}
                  placeholder={c === 2 && row ? '1' : undefined} onInput={(v) => write(r, c, v)} />
              ))}
              {row ? <button class="icon" aria-label={t('Zeile {n} löschen', { n: r + 1 })} title={t('Zeile löschen')}
                onClick={() => { change({ rows: rows.filter((_, k) => k !== r) }); go(Math.min(r, rows.length - 1), 0); }} dangerouslySetInnerHTML={{ __html: ICON.close }} /> : <span />}
            </div>
          );
        })}
        <div style={{ height: `${(total - to) * seen.row}px` }} />
      </div>
    </div>
  );
}

function Facts({ n }: { n: Numbers }) {
  const { method } = view.value;
  const { two, rows } = data.value;
  const column = two ? view.value.column : 0;
  const { v, w } = n.one[column];
  const s = useMemo(() => summary(v, w, method), [v, w, method]);
  if (!rows.length) {
    return (
      <div class="empty">
        {t('Gib Zahlen ein, Enter springt weiter. Spalten aus Excel fügst du mit Strg + V ein.')}
        <div class="examples">
          {past.value.length > 0 && <button onClick={() => travel(true)}>{t('Rückgängig')}</button>}
          <button onClick={() => example(false)}>{t('Beispiel: Noten')}</button>
          <button onClick={() => example(true)}>{t('Beispiel: Größe und Gewicht')}</button>
        </div>
      </div>
    );
  }
  const line = (name: string, value: number, count = false) => <><dt>{name}</dt><dd><Num v={value} count={count} /></dd></>;
  const letter = column ? 'y' : 'x';
  return (
    <>
      <div role="status">
        {n.bad && <p class="error">{n.bad.c === 2 ? t('Zeile {n}: Die Anzahl muss eine ganze Zahl ab 0 sein.', { n: n.bad.row + 1 }) : t('Zeile {n}: „{text}“ ist keine Zahl und zählt nicht mit.', { n: n.bad.row + 1, text: n.bad.text })}</p>}
      </div>
      {two && (
        <div class="bar pick"><span class="seg" role="group" aria-label={t('Spalte auswerten')}>
          {(['x', 'y'] as const).map((l, i) => <button key={l} aria-pressed={column === i} onClick={() => patch({ column: i as 0 | 1 })}>{l}</button>)}
        </span></div>
      )}
      {!s ? <p class="note">{t('In dieser Spalte steht noch keine Zahl.')}</p> : (
        <div class="split">
          <dl>
            {line(t('Anzahl n'), s.n, true)}
            {line(`${t('Mittelwert')} ${letter}\u0304`, s.mean)}
            {line(t('Median'), s.median)}
            <dt>{t('Modus')}</dt>
            <dd>{s.modes.length ? s.modes.slice(0, 4).map((m, i) => <span key={m}>{i > 0 && '; '}<Num v={m} /></span>) : t('keiner')}{s.modes.length > 4 && ` ${t('und {n} weitere', { n: s.modes.length - 4 })}`}</dd>
            {line(`${t('Summe')} Σ${letter}`, s.sum)}
            <dt class="group">{t('Streuung der Stichprobe')} <small>{t('geteilt durch n − 1')}</small></dt>
            {line(`${t('Standardabw.')} s`, s.sdS)}
            {line(`${t('Varianz')} s²`, s.varS)}
            <dt class="group">{t('Streuung der Grundgesamtheit')} <small>{t('geteilt durch n')}</small></dt>
            {line(`${t('Standardabw.')} σ`, s.sdP)}
            {line(`${t('Varianz')} σ²`, s.varP)}
            <dt class="group">{t('Lage')}</dt>
            {line(t('Minimum'), s.min)}
            {line(`${t('Unteres Quartil')} Q₁`, s.q1)}
            {line(`${t('Oberes Quartil')} Q₃`, s.q3)}
            {line(t('Maximum'), s.max)}
            {line(t('Spannweite'), s.range)}
          </dl>
          <Spread s={s} values={v} counts={w} />
          <div class="note">
            {method === 'halves' ? t('Quartile: Median der unteren und oberen Hälfte, ohne den mittleren Wert (wie viele Taschenrechner).') : t('Quartile: wie QUARTILE.INKL in Excel.')}
            <button class="link" onClick={() => patch({ method: method === 'halves' ? 'excel' : 'halves' })}>{method === 'halves' ? t('Wie Excel rechnen') : t('Wie Taschenrechner rechnen')}</button>
          </div>
        </div>
      )}
    </>
  );
}

function DataTab({ n }: { n: Numbers }) {
  const { two, freq, rows } = data.value;
  return (
    <>
      <div class="bar tools-row">
        <button class="chip" aria-pressed={two} title={t('Zweite Spalte für Wertepaare')} onClick={() => { change({ two: !two }); later(() => (two ? go(rows.length, 0) : go(0, 1))); }}>{t('Spalte y')}</button>
        <button class="chip" aria-pressed={freq} title={t('Spalte mit der Häufigkeit jedes Werts')} onClick={() => { change({ freq: !freq }); later(() => (freq ? go(rows.length, 0) : go(0, 2))); }}>{t('Anzahl')}</button>
        <button class="chip" onClick={() => void pasteButton()}>{t('Einfügen')}</button>
        <button class="chip" disabled={!rows.length} onClick={() => { change({ rows: [] }); say(t('Geleert, ↶ holt alles zurück')); go(0, 0); }}>{t('Leeren')}</button>
      </div>
      <div class="data"><Cells /><div class="list facts"><Facts n={n} /></div></div>
    </>
  );
}

/* ---------- Regression ---------- */

const MODELS: [Model, string, string][] = [['lin', 'Linear', 'a·x + b'], ['quad', 'Quadratisch', 'a·x² + b·x + c'], ['exp', 'Exponentiell', 'a·e^(b·x)'], ['pow', 'Potenz', 'a·x^b'], ['log', 'Logarithmisch', 'a + b·ln x']];
const WHY: Record<Exclude<FitProblem, 'few' | 'sameX'>, string> = {
  xPositive: 'Diese Kurve geht nur, wenn alle x größer als 0 sind.',
  yPositive: 'Diese Kurve geht nur, wenn alle y größer als 0 sind.',
  range: 'Die x-Werte liegen zu weit von 0 weg. Zähle x zum Beispiel ab dem ersten Jahr.',
};

function toGraph(latex: string): void {
  const list = functions.value;
  const same = list.indexOf(latex);
  const free = list.findIndex((f) => !f.trim());
  const at = same >= 0 ? same : free >= 0 ? free : list.length;
  if (at > 3) return say(t('Im Graph ist kein Platz mehr'));
  if (same < 0) functions.value = at < list.length ? list.map((f, i) => (i === at ? latex : f)) : [...list, latex];
  say(t(same >= 0 ? 'Steht schon als {name}(x) im Graph' : 'Steht jetzt als {name}(x) im Graph', { name: 'fghk'[at]! }));
}

function FitTab({ n }: { n: Numbers }) {
  const { model, at } = view.value;
  const { x, y, w } = n.pairs;
  const f = useMemo(() => fit(model, x, y, w), [x, y, w, model]);
  if (!data.value.two || !x.length) {
    return (
      <div class="list"><div class="empty">
        {t('Eine Regression legt eine Kurve durch Wertepaare. Dafür braucht es zwei Spalten, x und y.')}
        <div class="examples">
          <button onClick={() => { if (!data.value.two) change({ two: true }); patch({ tab: 'data' }); later(() => go(0, 0)); }}>{t('Werte eingeben')}</button>
          {!data.value.rows.length && <button onClick={() => example(true)}>{t('Beispiel: Größe und Gewicht')}</button>}
        </div>
      </div></div>
    );
  }
  const need = model === 'quad' ? 3 : 2;
  const value = at.trim() ? readValue(at) : null;
  const guess = f.ok && value?.ok ? f.at(value.value) : NaN;
  const outside = value?.ok && (value.value < Math.min(...x) || value.value > Math.max(...x));
  return (
    <div class="list">
      <div class="bar models" role="group" aria-label={t('Art der Kurve')}>
        {MODELS.map(([m, name, form]) => <button key={m} class="chip" aria-pressed={m === model} title={`y = ${form}`} onClick={(e) => { patch({ model: m }); land(e); }}>{t(name)}</button>)}
      </div>
      <div class="equation" role="status">
        {f.ok ? <Tex>{localLatex(`y=${equation(model, f.params, 5)}`)}</Tex>
          : <p class="error">{f.why === 'few' ? t('Dafür braucht es mindestens {n} Punkte.', { n: need }) : f.why === 'sameX' ? t('Dafür braucht es mindestens {n} verschiedene x-Werte.', { n: need }) : t(WHY[f.why])}</p>}
      </div>
      <div class="split fit">
        <div>
          {f.ok && (
            <>
              <div class="forecast">
                <label><span>x =</span><Field value={at} label={t('x für die Vorhersage')} placeholder="?" bad={!!value && !value.ok} onInput={(v) => patch({ at: v })} /></label>
                <output>y ≈ {value ? <Num v={guess} /> : '?'}</output>
                <button class="go" onClick={() => toGraph(equation(model, f.params))}>{t('In Graph übernehmen')}</button>
              </div>
              {value?.ok && Number.isNaN(guess) && <p class="note">{t(WHY.xPositive)}</p>}
              {outside && !Number.isNaN(guess) && <p class="note">{t('Dieses x liegt außerhalb der Daten, der Wert ist unsicher.')}</p>}
              <dl>
                {f.params.map((p, i) => <><dt>{'abc'[i]}</dt><dd><Num v={p} /></dd></>)}
                {f.r !== null && <><dt>r</dt><dd><Num v={f.r} /></dd></>}
                <dt>R²</dt><dd><Num v={f.r2} /></dd>
              </dl>
              <p class="note">
                {Number.isNaN(f.r2) ? t('Alle y sind gleich, deshalb gibt es kein r.') : t('R² nahe 1 heißt: Die Kurve passt gut.')}
                {(model === 'exp' || model === 'pow') && ` ${t('r und R² gelten für die logarithmierten Werte, wie bei Taschenrechnern üblich.')}`}
              </p>
            </>
          )}
        </div>
        <Scatter x={x} y={y} at={f.ok ? f.at : null} mark={value?.ok && Number.isFinite(guess) ? [value.value, guess] : null} />
      </div>
    </div>
  );
}

/* ---------- Verteilungen ---------- */

const chance = persisted('stats.dist', {
  dist: 'normal' as Dist, a: '-1', b: '1', p: '0.95',
  params: { normal: ['0', '1'], binomial: ['10', '0.5'], poisson: ['3'], t: ['10'], chi2: ['5'] } as Record<Dist, string[]>,
});
const DISTS: [Dist, string, string][] = [['normal', 'Normal', 'Normalverteilung'], ['binomial', 'Binomial', 'Binomialverteilung'], ['poisson', 'Poisson', 'Poisson-Verteilung'], ['t', 't', 'Student-t-Verteilung'], ['chi2', 'χ²', 'Chi-Quadrat-Verteilung']];
const PARAM_NAME: Record<Param, string> = { mu: 'Mittelwert μ', sigma: 'Standardabw. σ', n: 'Versuche n', p: 'Trefferchance p', lambda: 'Mittelwert λ', nu: 'Freiheitsgrade ν' };
const PARAM_RULE: Record<Param, string> = {
  mu: 'μ muss eine Zahl sein.', sigma: 'σ muss größer als 0 sein.', n: 'n muss eine ganze Zahl von 0 bis {max} sein.', p: 'p muss zwischen 0 und 1 liegen.',
  lambda: 'λ muss zwischen 0 und {max} liegen.', nu: 'ν muss größer als 0 und höchstens {max} sein.',
};

function DistTab() {
  const { dist, a, b, p, params } = chance.value;
  const set = (next: Partial<typeof chance.value>) => (chance.value = { ...chance.value, ...next });
  const read = (s: string) => { const r = readValue(s); return r.ok ? r.value : NaN; };
  const v = params[dist].map(read);
  const [from, to, share] = [read(a), read(b), read(p)];
  const wrong = problem(dist, v);
  const discrete = isDiscrete(dist);
  const r = useMemo(() => {
    if (wrong) return null;
    const upper = discrete ? cdf(dist, v, Math.ceil(to) - 1)[1] : cdf(dist, v, to)[1];
    return { point: density(dist, v, to), lower: cdf(dist, v, to)[0], upper, inside: interval(dist, v, from, to), x: quantile(dist, v, share) };
  }, [dist, v.join(), from, to, share]);
  const B = Number.isNaN(to) ? 'b' : short(to);
  const A = Number.isNaN(from) ? 'a' : short(from);
  const label = (text: string, field: preact.JSX.Element) => <label key={text}><span>{text}</span>{field}</label>;
  return (
    <div class="list">
      <div class="bar models" role="group" aria-label={t('Verteilung')}>
        {DISTS.map(([d, name, long]) => <button key={d} class="chip" aria-pressed={d === dist} title={t(long)} aria-label={t(long)} onClick={(e) => { set({ dist: d }); land(e); }}>{name}</button>)}
      </div>
      <div class="split fit">
        <div>
          <div class="inputs">
            {PARAMS[dist].map((name, i) => label(t(PARAM_NAME[name]), (
              <Field key={`${dist}${name}`} value={params[dist][i]!} label={t(PARAM_NAME[name])} bad={wrong === name}
                onInput={(text) => set({ params: { ...params, [dist]: params[dist].map((o, k) => (k === i ? text : o)) } })} />
            )))}
          </div>
          <div class="inputs">
            {label(t('Untere Grenze a'), <Field value={a} label={t('Untere Grenze a')} bad={Number.isNaN(from)} onInput={(text) => set({ a: text })} />)}
            {label(t('Obere Grenze b'), <Field value={b} label={t('Obere Grenze b')} bad={Number.isNaN(to)} onInput={(text) => set({ b: text })} />)}
          </div>
          <div role="status">
            {wrong && <p class="error">{t(PARAM_RULE[wrong], { max: short(LIMIT) })}</p>}
            {from > to && <p class="error">{t('a ist größer als b.')}</p>}
          </div>
          {r && (
            <dl>
              <dt>P(X ≤ {B})</dt><dd><Num v={r.lower} /></dd>
              <dt>P(X ≥ {B})</dt><dd><Num v={r.upper} /></dd>
              <dt>P({A} ≤ X ≤ {B})</dt><dd><Num v={r.inside} /></dd>
              <dt>{discrete ? `P(X = ${B})` : `${t('Dichte')} f(${B})`}</dt><dd><Num v={r.point} /></dd>
            </dl>
          )}
          {r && (
            <div class="forecast quantile">
              <label><span>P(X ≤ x) {discrete ? '≥' : '='}</span><Field value={p} label={t('Wahrscheinlichkeit für das Quantil')} bad={!(share >= 0 && share <= 1)} onInput={(text) => set({ p: text })} /></label>
              <output>{t('Quantil')} x = <Num v={r.x} /></output>
            </div>
          )}
          {r && !(share >= 0 && share <= 1) && <p class="error">{t('Diese Wahrscheinlichkeit muss zwischen 0 und 1 liegen.')}</p>}
        </div>
        {!wrong && <Bell dist={dist} v={v} a={from} b={to} />}
      </div>
    </div>
  );
}

/* ---------- Bereich ---------- */

export function Statistics() {
  const root = useRef<HTMLDivElement>(null);
  const { tab } = view.value;
  const n = useMemo(() => numbers(data.value), [data.value]);

  useEffect(() => {
    if (tab !== 'data') {
      const next = () => nextInput(root.current!, (el) => { el.focus(); (el as HTMLInputElement).select(); });
      return onCommand({ ok: next, equals: next });
    }
    // Einfügen geht auch, wenn gerade keine Zelle aktiv ist.
    const onPaste = (e: ClipboardEvent) => { if (paste(e.clipboardData?.getData('text') ?? '')) e.preventDefault(); };
    document.addEventListener('paste', onPaste);
    const off = onCommand({
      ok: () => step(1, false), equals: () => step(1, false), up: () => step(-1, true), down: () => step(1, true),
      undo: () => travel(true), redo: () => travel(false),
      clear: () => { if (textField()) editCommand('clear'); else say(t('Wähle zuerst eine Zelle')); },
    });
    return () => { document.removeEventListener('paste', onPaste); off(); };
  }, [tab]);
  useEffect(() => {
    if (tab === 'data') go(data.value.rows.length, 0);
    else root.current!.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  }, []);

  const keys = (e: KeyboardEvent) => {
    if (tab !== 'data') return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey && !e.altKey && (key === 'z' || key === 'y')) { e.preventDefault(); travel(key === 'z' && !e.shiftKey); return; }
    if (here() && !e.ctrlKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); step(e.key === 'ArrowUp' ? -1 : 1, true); }
  };
  return (
    <div class="view stats" ref={root} onKeyDown={keys}>
      <div class="bar tabs"><span class="seg" role="group" aria-label={t('Statistik')}>
        {([['data', 'Daten'], ['fit', 'Regression'], ['dist', 'Verteilungen']] as [Tab, string][]).map(([id, name]) => <button key={id} aria-pressed={tab === id} onClick={(e) => { patch({ tab: id }); land(e); }}>{t(name)}</button>)}
      </span></div>
      {tab === 'data' ? <DataTab n={n} /> : tab === 'fit' ? <FitTab n={n} /> : <DistTab />}
    </div>
  );
}
