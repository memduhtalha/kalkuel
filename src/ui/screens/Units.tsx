import { signal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { approxText, localLatex, numberFormat } from '../../core/format';
import { convert, type Converted, decimal, type Exact, type Group, GROUPS, groupOf, isShown, readValue, roundTo, searchUnits, toLatex, type Unit, unit, valueText } from '../../core/units';
import { EN, t } from '../../i18n';
import { nextPlaceholder } from '../field';
import { niceStep } from '../scale';
import { useSoft } from '../soft';
import { abc, angle, ans, env, mode, persisted, say, screenTheme, sheet } from '../state';
import { editCommand, getField, insert, onCommand, textField } from '../target';
import './units.css';

/* Auch für Tabelle, Statistik und Konstanten */

export function copyText(text: string): void {
  void navigator.clipboard.writeText(text).then(() => say(t('Kopiert: {text}', { text })), () => say(t('Kopieren ging nicht')));
}

/** Wechselt zu Rechnen und setzt die Zahl dort ein: ins nächste leere Kästchen oder ans Ende. */
export function toCalc(latex: string): void {
  mode.value = 'calc';
  let tries = 30;
  const go = () => {
    const f = getField();
    if (!f) { if (tries--) requestAnimationFrame(go); return; }
    let tex = localLatex(latex);
    if (!nextPlaceholder(f)) {
      f.executeCommand('moveToMathfieldEnd');
      // Hinter einer Ziffer oder einem ÷ würde die nackte Zahl falsch gelesen.
      if (f.value && (/^-|\\cdot/.test(tex) || /[\d.,}]\s*$/.test(f.value))) tex = `\\left(${tex}\\right)`;
    }
    insert({ tex, text: '' });
  };
  requestAnimationFrame(go);
}
/** Setzt eine berechnete Zahl ein, ohne die letzten verrauschten Stellen. */
export function valueToCalc(v: number): void {
  if (Number.isFinite(v)) toCalc(toLatex(String(Number(v.toPrecision(12)))));
  else say(t('Hier gibt es keinen Wert'));
}

/** Zahl als Text mit echter Hochzahl. */
export function Digits({ text }: { text: string }) {
  const [mantissa, exponent] = text.split('^');
  return <>{mantissa}{exponent && <sup>{exponent}</sup>}</>;
}

/** Größe eines Elements in CSS-Pixeln und seine Schriftgröße. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0, em: 16 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight, em: parseFloat(getComputedStyle(el).fontSize) });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Nach dem Öffnen, nach einem Blatt und nach jedem Wechsel von `key` steht der Cursor wieder im Bild. */
export function useLanding(land: () => void, key?: unknown): void {
  const open = sheet.value;
  useEffect(() => { if (!open) land(); }, [open, key]);
}

/** Solange das Bild offen ist, tragen die Tasten Buchstaben zum Suchen. Unter einem Blatt gelten wieder die Ziffern. */
export function useLetters(): void {
  const open = sheet.value;
  // Die Funktionssuche schaltet selbst.
  useEffect(() => { if (open !== 'search') abc.value = !open; }, [open]);
  useEffect(() => () => { abc.value = false; }, []);
}

/** Klicken nimmt dem Eingabefeld nicht den Fokus weg, sonst gingen die Tasten ins Leere. */
export const keepFocus = (e: PointerEvent) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); };
export const useVisible = (root: RefObject<HTMLElement | null>, key: unknown) => useEffect(() => root.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }), [key]);

/* Stand */

/** `value` steht mit Punkt als Dezimalzeichen da, egal was eingestellt ist. */
interface Saved { group: string; value: string; pairs: Record<string, [from: string, to: string]> }
const data = persisted<Saved>('units', { group: 'length', value: '1', pairs: {} });
/** Genau das Getippte, damit das Feld den Cursor nicht verliert. */
const typed = signal<{ text: string; mark: string } | null>(null);
/** Zeile, die ←/→ gerade verstellt. Ziffern gehen immer in die Zahl. */
const ROWS = ['group', 'from', 'scale', 'to'] as const;
type RowName = (typeof ROWS)[number];
const active = signal<RowName>('to');
/** Liste aller Einheiten der Größe mit umgerechneten Werten */
const listing = signal(false);
const query = signal('');
const picked = signal(0);

const setValue = (value: string) => { typed.value = null; data.value = { ...data.value, value }; };

function current(): { group: Group; from: Unit; to: Unit } {
  const group = GROUPS.find((g) => g.id === data.value.group) ?? GROUPS[0]!;
  const pair = data.value.pairs[group.id];
  const [from, to] = pair?.every((id) => groupOf(id) === group) ? pair : group.start;
  return { group, from: unit(from)!, to: unit(to)! };
}

function choose(u: Unit, side: 'from' | 'to'): void {
  const group = groupOf(u.id)!;
  data.value = { ...data.value, group: group.id };
  const { from, to } = current();
  const other = side === 'from' ? to : from;
  // Dieselbe Einheit auf beiden Seiten heißt tauschen.
  const kept = other.id === u.id ? (side === 'from' ? from : to) : other;
  // Stand dort schon dieselbe, hilft irgendeine andere der Gruppe.
  const rest = kept.id === u.id ? group.units.find((x) => x.id !== u.id)! : kept;
  data.value = { ...data.value, pairs: { ...data.value.pairs, [group.id]: side === 'from' ? [u.id, rest.id] : [rest.id, u.id] } };
}
const swap = () => choose(current().from, 'to');

type Outcome = Converted | { ok: false; error: Exclude<ReturnType<typeof readValue>, { ok: true }>['error'] };
const near = (x: Exact) => approxText([decimal(x), '0']);
const read = () => readValue(data.value.value, env.value, angle.value);
function outcome(to: Unit): Outcome {
  const v = read();
  return v.ok ? convert(v.value, current().from, to) : v;
}
function explain(error: Exclude<Outcome, { ok: true }>['error'], from: Unit): string {
  const a = approxText(['2.5', '0']);
  switch (error) {
    case 'empty': return t('Gib einen Wert ein, zum Beispiel {a} oder 3/4.', { a });
    case 'syntax': return t('Das ist keine Zahl. So geht es: {a} oder 3/4.', { a });
    case 'zero': return t('Durch 0 kann man nicht teilen.');
    case 'big': return t('Diese Zahl ist zu groß oder zu klein.');
    case 'none': return t('Das ergibt keine reelle Zahl.');
    case 'consumption': return t(from.inverse ? 'Die Strecke je Liter oder Gallone muss größer als 0 sein.' : 'Der Verbrauch muss größer als 0 sein.');
    case 'cold': return t('So kalt kann es nicht werden. Der absolute Nullpunkt liegt bei {n}.', { n: `${approxText([from.offset ? `-${from.offset}` : '0', '0'])} ${t(from.symbol)}` });
  }
}

/* Skalen */

/** Umrechnung für die Teilstriche: y = a·x + b, oder y = a / x bei Verbrauch gegen Reichweite. */
export interface Link { a: number; b: number; inverse: boolean }
export function link(from: Unit, to: Unit): Link {
  const at = (v: string) => { const x = readValue(v, { vars: {}, ans: null }, 'rad'); const r = x.ok && convert(x.value, from, to); return r && r.ok ? Number(decimal(r.value)) : NaN; };
  if (!!from.inverse !== !!to.inverse) return { a: at('1'), b: 0, inverse: true };
  const b = from.offset || to.offset ? at('0') : 0;
  return { a: at('1') - b, b, inverse: false };
}
export const SAME: Link = { a: 1, b: 0, inverse: false };

/** `at` von −1 (linker Rand) bis 1, `size` 2 trägt eine Zahl. */
export interface Tick { at: number; v: number; size: 0 | 1 | 2 }
/** Teilstriche einer Skala, die bei x unter der Haarlinie steht. `reach`: von der Mitte bis zum Rand, `half`: dasselbe in em. */
export function scaleTicks({ a, b, inverse }: Link, x: number, reach: number, half: number): Tick[] {
  const y = (v: number) => (inverse ? a / v : a * v + b);
  const back = (v: number) => (inverse ? a / v : (v - b) / a);
  const slope = inverse ? Math.abs(a / x / x) : Math.abs(a);
  // Umgekehrte Skalen werden nach links enger, sie brauchen in der Mitte mehr Luft.
  const major = niceStep(((inverse ? 6.5 : 3.6) * reach * slope) / half);
  const every = /^5/.test(major.toExponential()) ? 5 : 10;
  const minor = major / every;
  const ends = [y(x - reach), y(x + reach)].sort((p, q) => p - q) as [number, number];
  const first = Math.ceil(ends[0] / minor - 1e-9);
  const count = Math.min(600, Math.floor(ends[1] / minor + 1e-9) - first + 1);
  return Array.from({ length: Math.max(0, count) || 0 }, (_, i) => {
    const n = first + i;
    const v = Number((n * minor).toPrecision(12));
    return { at: (back(v) - x) / reach, v, size: n % every === 0 ? 2 : n % every === every / 2 ? 1 : 0 };
  });
}
/** Wie weit die Skala reicht: beim Verkleinern der Zahl rückt sie näher heran. */
export function reachOf(x: number, from: Unit, inverse: boolean): number {
  if (inverse) return Math.abs(x) * 0.35;
  const own = 1.6 * 10 ** Math.floor(Math.log10(Math.abs(x) || 1));
  return from.offset ? Math.max(16, own) : own;
}
/** Zehnerpotenz, die neben der Skala steht, damit die Zahlen an den Strichen kurz bleiben. */
export const power = (v: number): number => { const e = Math.floor(Math.log10(Math.abs(v) || 1)); return e >= 5 || e < -2 ? Math.floor(e / 3) * 3 : 0; };
/** Einen Teilstrich weiter: zwei führende Ziffern, bei Temperaturen ganze Grad. */
export function slide(x: number, by: 1 | -1, from: Unit): number {
  const step = from.offset || !x ? 1 : 10 ** (Math.floor(Math.log10(Math.abs(x)) + 1e-12) - 1);
  // Von 10 abwärts geht es mit 9,9 weiter und nicht gleich mit 9.
  const fine = !from.offset && by < 0 && Math.abs(x) <= step * 10 * (1 + 1e-9) ? step / 10 : step;
  const next = (Math.round(x / fine) + by) * fine;
  return Number((from.offset ? x + by : next).toPrecision(12));
}

const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
/** Zwei Skalen Rücken an Rücken wie auf einem Rechenschieber; die Haarlinie verbindet gleiche Größen. */
function Slide({ x, from, to }: { x: number | null; from: Unit; to: Unit }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ x: 1, r: 1.6 });
  const theme = screenTheme.value;
  const format = numberFormat.value;
  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const css = getComputedStyle(c);
    const [ink, soft, line, hot] = ['--ink', '--soft', '--line', '--hot'].map((n) => css.getPropertyValue(n)) as [string, string, string, string];
    const other = link(from, to);
    const goal = x === null ? { ...now.current } : { x, r: reachOf(x, from, other.inverse) };
    const label = (v: number, p: number) => approxText([String(Number((v / 10 ** p).toPrecision(9))), '0'], { ...format, mode: 'norm', group: false });
    const draw = () => {
      const dpr = devicePixelRatio;
      const w = (c.width = Math.round(c.clientWidth * dpr));
      const h = (c.height = Math.round(c.clientHeight * dpr));
      const em = parseFloat(css.fontSize) * dpr;
      const thin = Math.max(1, Math.round(dpr * 0.9));
      const mid = Math.round(h / 2);
      const { x: at, r } = now.current;
      const small = `${Math.max(0.78 * em, 10 * dpr)}px ${css.fontFamily}`;
      g.textBaseline = 'middle';
      const one = (l: Link, up: 1 | -1) => {
        const p = power(l.inverse ? l.a / at : l.a * (Math.abs(at) + r) + l.b);
        g.font = small;
        for (const k of scaleTicks(l, at, r, w / 2 / em)) {
          const px = Math.round((w / 2) * (1 + k.at));
          g.globalAlpha = Math.min(1, (1 - Math.abs(k.at)) * 3) * (x === null ? 0.35 : 1);
          g.fillStyle = k.size === 2 ? ink : k.size ? soft : line;
          const long = [0.42, 0.62, 0.9][k.size]! * em;
          g.fillRect(px, up > 0 ? mid - long : mid, thin, long);
          if (k.size < 2) continue;
          const text = label(k.v, p);
          const room = g.measureText(text).width / 2;
          // Unter der Haarlinie steht die Zahl schon groß daneben, am Rand wäre sie abgeschnitten.
          if (Math.abs(px - w / 2) < room + 0.25 * em || px < room || px > w - room) continue;
          g.textAlign = 'center';
          g.fillStyle = soft;
          g.fillText(text, px, mid - up * 1.5 * em);
        }
        g.globalAlpha = 1;
        if (p) { g.textAlign = 'left'; g.fillStyle = ink; g.fillText(`×10${[...String(p)].map((d) => (d === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)])).join('')}`, 0.6 * em, mid - up * 2.45 * em); }
      };
      one(SAME, 1);
      one(other, -1);
      g.globalAlpha = 1;
      g.fillStyle = soft;
      g.fillRect(0, mid, w, thin);
      if (x !== null) { g.fillStyle = hot; g.fillRect(Math.round(w / 2 - dpr * 0.75), 0, Math.max(2, Math.round(1.5 * dpr)), h); }
    };
    const start = { ...now.current };
    // Größenordnungen überblenden, statt kilometerweit zu scrollen.
    if (Math.abs(goal.x - start.x) > 6 * Math.min(goal.r, start.r) || other.inverse) start.x = goal.x - Math.sign(goal.x - start.x) * Math.min(goal.r * 0.5, Math.abs(goal.x - start.x));
    const began = performance.now();
    let frame = 0;
    const step = () => {
      const p = calm() ? 1 : Math.min(1, (performance.now() - began) / 220);
      const e = 1 - (1 - p) ** 3;
      now.current = { x: start.x + (goal.x - start.x) * e, r: start.r * (goal.r / start.r) ** e };
      draw();
      if (p < 1) frame = requestAnimationFrame(step);
    };
    step();
    const size = new ResizeObserver(draw);
    size.observe(c);
    return () => { cancelAnimationFrame(frame); size.disconnect(); };
  }, [x, from, to, theme, format]);
  return <canvas class="slide" ref={canvas} aria-hidden="true" />;
}

/* Bedienung */

const cycle = <T,>(list: readonly T[], at: T, by: number): T => list[(list.indexOf(at) + by + list.length) % list.length]!;
function turnGroup(by: 1 | -1): void {
  picked.value = 0;
  data.value = { ...data.value, group: cycle(GROUPS, current().group, by).id };
}
function turn(by: 1 | -1): void {
  const { group, from, to } = current();
  const row = active.value;
  if (row === 'group') return turnGroup(by);
  if (row === 'scale') {
    const v = read();
    if (v.ok) setValue(String(slide(Number(decimal(v.value)), by, from)));
    return;
  }
  const [mine, other] = row === 'from' ? [from, to] : [to, from];
  choose(cycle(group.units.filter((u) => u !== other), mine, by), row);
}
function takeAns(): void {
  if (!ans.value) return say(t('Es gibt noch kein Ergebnis'));
  const v = readValue('\\mathrm{Ans}', env.value, angle.value);
  if (v.ok) setValue(valueText(v.value));
  else say(t('Das letzte Ergebnis ist keine reelle Zahl'));
}
function withResult(use: (v: Exact) => void): void {
  const r = outcome(current().to);
  if (r.ok) use(r.value);
  else say(t('Es gibt noch kein Ergebnis'));
}
const openList = () => { query.value = ''; const { group, from, to } = current(); picked.value = group.units.indexOf(active.value === 'from' ? from : to); listing.value = true; };

/** Die gewählte Größe zwischen ihren Nachbarn, damit man sieht, wohin ←/→ führt. */
const Groups = ({ group, on, onClick }: { group: Group; on: boolean; onClick?: () => void }) => (
  <div class={`groups${on ? ' on' : ''}`} onClick={onClick}>
    <button data-skip tabIndex={-1} onClick={() => turnGroup(-1)}>{t(cycle(GROUPS, group, -1).name)}</button>
    <b role="status">{t(group.name)}</b>
    <button data-skip tabIndex={-1} onClick={() => turnGroup(1)}>{t(cycle(GROUPS, group, 1).name)}</button>
  </div>
);

function UnitList() {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const { group, from, to } = current();
  const searching = !!query.value.trim();
  const units = searching ? searchUnits(query.value, EN, group.id) : group.units;
  const at = Math.min(picked.value, units.length - 1);
  const side = active.value === 'from' ? 'from' : 'to';
  const take = (as: 'from' | 'to', u = units[at]) => { if (!u) return; choose(u, as); listing.value = false; };
  const live = useRef({ take, last: 0 });
  live.current = { take, last: units.length - 1 };
  const move = (by: number) => () => { picked.value = Math.max(0, Math.min(live.current.last, picked.value + by)); };
  const sideways = (by: 1 | -1) => () => (query.value ? false : turnGroup(by));
  useEffect(() => {
    const go = () => live.current.take(active.value === 'from' ? 'from' : 'to');
    return onCommand({
      up: move(-1), down: move(1), left: sideways(-1), right: sideways(1), ok: go, equals: go,
      clear: () => { if (query.value) { query.value = ''; picked.value = 0; } else listing.value = false; },
    }, 1);
  }, []);
  useLetters();
  useLanding(() => box.current?.focus());
  useVisible(root, `${at} ${group.id} ${query.value}`);
  useSoft([
    { label: t('Als Ziel'), act: () => take('to'), off: at < 0 }, { label: t('Als Start'), act: () => take('from'), off: at < 0 },
    { label: t('◂ Größe'), act: () => turnGroup(-1), off: searching }, { label: t('Größe ▸'), act: () => turnGroup(1), off: searching }, null,
    { label: t('Zurück'), act: () => { listing.value = false; } },
  ], 1);
  return (
    <div class="view units" ref={root} onPointerDown={keepFocus}>
      <Groups group={group} on={!searching} />
      <input ref={box} type="text" class="find" spellcheck={false} value={query.value} aria-label={t('Einheit suchen')} placeholder={t('Einheit suchen, zum Beispiel Meilen')}
        onInput={(e) => { query.value = e.currentTarget.value; picked.value = 0; }} />
      <div class="rows" role="listbox" aria-label={t('In allen anderen Einheiten')}>
        {units.map((u, i) => {
          const o = groupOf(u.id) === group ? outcome(u) : null;
          return (
            <div key={u.id} class="line" role="option" aria-selected={i === at} onClick={() => take(side, u)}>
              <span class="start"><b>{t(u.symbol)}</b><span>{t(u.name)}</span></span>
              <span class={`end${u === from || u === to ? ' used' : ''}`}>{!o ? t(groupOf(u.id)!.name) : o.ok && <Digits text={near(o.value)} />}</span>
            </div>
          );
        })}
        {!units.length && <p class="empty">{t('Nichts gefunden.')}</p>}
      </div>
    </div>
  );
}

function Convert() {
  const box = useRef<HTMLInputElement>(null);
  const { group, from, to } = current();
  const { decimal: mark } = numberFormat.value;
  const raw = typed.value?.mark === mark ? typed.value.text : data.value.value.replaceAll('.', mark);
  const v = read();
  const r = outcome(to);
  const text = r.ok ? near(r.value) : '';
  const land = () => { box.current?.focus(); box.current?.select(); };
  useLanding(land);
  // Nach jedem Verstellen ersetzt die nächste Ziffer wieder die ganze Zahl.
  useLayoutEffect(() => { if (!typed.value) box.current?.select(); }, [data.value]);
  useEffect(() => {
    const move = (by: number) => () => { active.value = ROWS[Math.max(0, Math.min(ROWS.length - 1, ROWS.indexOf(active.value) + by))]!; };
    const list = () => { if (active.value === 'scale') land(); else openList(); };
    return onCommand({
      up: move(-1), down: move(1), left: () => turn(-1), right: () => turn(1), ok: list, equals: land,
      clear: () => { if (textField()) editCommand('clear'); else setValue(''); },
    }, 1);
  }, []);
  useSoft([
    { label: t('Einsetzen'), act: () => withResult((x) => toCalc(toLatex(roundTo(x, 15)))), off: !r.ok }, { label: t('Tauschen'), act: swap }, { label: t('Liste'), act: openList },
    { label: 'Ans', act: takeAns, off: !ans.value }, { label: t('Kopieren'), act: () => withResult((x) => copyText(near(x))), off: !r.ok }, null,
  ], 1);
  const row = (name: RowName) => ({ 'aria-current': active.value === name || undefined, onClick: () => { active.value = name; } });
  const Which = (u: Unit) => <span class="which"><b>{t(u.symbol)}</b><small>{t(u.name)}</small></span>;
  return (
    <div class="view units" onPointerDown={keepFocus}>
      <Groups group={group} on={active.value === 'group'} onClick={() => { active.value = 'group'; }} />
      <div class="amount" {...row('from')}>
        <input ref={box} type="text" data-only="number" data-decimal={mark} spellcheck={false} autocomplete="off" aria-label={t('Wert')} value={raw}
          onInput={(e) => { const value = e.currentTarget.value; typed.value = { text: value, mark }; data.value = { ...data.value, value: mark === ',' ? value.replaceAll(',', '.') : value }; }} />
        {Which(from)}
      </div>
      <div class="rule" {...row('scale')} onWheel={(e) => { active.value = 'scale'; turn(e.deltaY < 0 ? 1 : -1); }}><Slide x={v.ok && r.ok ? Number(decimal(v.value)) : null} from={from} to={to} /></div>
      <div class="amount out" {...row('to')} role="status">
        {r.ok ? <span class={`big${text.length > 11 ? ' long' : ''}`}>{!isShown(r.value, text) && <i>≈</i>}<Digits text={text} /></span> : <span class={r.error === 'empty' ? 'why' : 'why bad'}>{explain(r.error, from)}</span>}
        {Which(to)}
      </div>
    </div>
  );
}

export function Units() {
  useEffect(() => () => { listing.value = false; }, []);
  return listing.value ? <UnitList key="list" /> : <Convert key="convert" />;
}
