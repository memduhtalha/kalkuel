import { signal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { approxText, localLatex, numberFormat } from '../../core/format';
import { convert, type Converted, decimal, type Exact, type Group, GROUPS, groupOf, isShown, readValue, roundTo, searchUnits, toLatex, type Unit, unit, valueText } from '../../core/units';
import { EN, t } from '../../i18n';
import { nextPlaceholder } from '../field';
import { useSoft } from '../soft';
import { abc, angle, ans, env, mode, persisted, say, sheet } from '../state';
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

/** Auswahl als Raster wie im Menü: alle Gruppen auf einen Blick, OK nimmt die mit dem Cursor. */
export function Tiles({ items, value, pick, back, label }: { items: { id: string; name: string }[]; value: string; pick: (id: string) => void; back?: () => void; label: string }) {
  const root = useRef<HTMLDivElement>(null);
  useLanding(() => root.current!.querySelector<HTMLElement>('[aria-current=true], button')?.focus());
  useEffect(() => onCommand({ clear: () => (back ? back() : false) }, 1), []);
  return (
    <div class="tiles" ref={root} role="group" aria-label={label} style={{ '--n': Math.ceil(items.length / 2) }}>
      {items.map((x, i) => <button type="button" key={x.id} style={{ '--i': i }} aria-current={x.id === value || undefined} onClick={() => pick(x.id)}>{t(x.name)}</button>)}
    </div>
  );
}

/* Stand */

/** `value` steht mit Punkt als Dezimalzeichen da, egal was eingestellt ist. */
interface Saved { group: string; value: string; pairs: Record<string, [from: string, to: string]> }
const data = persisted<Saved>('units', { group: 'length', value: '1', pairs: {} });
/** Genau das Getippte, damit das Feld den Cursor nicht verliert. */
const typed = signal<{ text: string; mark: string } | null>(null);
/** Seite, deren Einheit ←/→ wechselt. Ziffern gehen immer in die Zahl. */
export const active = signal<'from' | 'to'>('to');
/** Offene Auswahl statt der Umrechnung */
const picking = signal<'unit' | 'group' | null>(null);
const query = signal('');
const picked = signal(0);

const setValue = (value: string) => { typed.value = null; data.value = { ...data.value, value }; };

/** Alltägliche Paare, wo die Tabelle in units.ts etwas anderes vorschlägt. */
const EVERYDAY: Record<string, [from: string, to: string]> = {
  length: ['cm', 'm'], volume: ['ml', 'l'], mass: ['g', 'kg'], speed: ['kmh', 'mps'], force: ['N', 'kN'], data: ['MB', 'GB'], consumption: ['l100', 'kml'], charge: ['mAh', 'Ah'],
};
const startOf = (g: Group) => EVERYDAY[g.id] ?? g.start;
/** Wohin man eine Einheit meist umrechnet, wenn man nach ihr sucht. */
const PARTNER: Record<string, string> = {
  km: 'm', m: 'cm', cm: 'm', mm: 'cm', in: 'cm', ft: 'm', yd: 'm', mi: 'km', nmi: 'km', mil: 'mm', ly: 'km', au: 'km', m2: 'cm2', ac: 'm2', in2: 'cm2', ft2: 'm2', mi2: 'km2', m3: 'l', galUS: 'l', galUK: 'l', bbl: 'l', l: 'ml', ml: 'l', kg: 'g', g: 'kg', t: 'kg', lb: 'kg', st: 'kg', oz: 'g', ozt: 'g', ct: 'g',
  min: 's', d: 'h', wk: 'd', yr: 'd', mph: 'kmh', kn: 'kmh', mps: 'kmh', degF: 'degC', K: 'degC', degR: 'degC', psi: 'bar', atm: 'bar', Pa: 'bar', kWh: 'kJ', J: 'kJ', PS: 'kW', hp: 'kW', W: 'kW', rad: 'deg', gon: 'deg', mpgUS: 'l100', mpgUK: 'l100', TB: 'GB', Mbit: 'MB', Gbit: 'MB',
};
/** Aus der Suche: rechnet von dieser Einheit um. */
export function openUnit(id: string): void {
  const u = unit(id)!;
  choose(u, 'from');
  if (PARTNER[id]) choose(unit(PARTNER[id])!, 'to');
  land();
}
export function openGroup(id: string): void { data.value = { ...data.value, group: id }; land(); }
function land(): void { picking.value = null; active.value = 'to'; mode.value = 'units'; }

export function current(): { group: Group; from: Unit; to: Unit } {
  const group = GROUPS.find((g) => g.id === data.value.group) ?? GROUPS[0]!;
  const pair = data.value.pairs[group.id];
  const [from, to] = pair?.every((id) => groupOf(id) === group) ? pair : startOf(group);
  return { group, from: unit(from)!, to: unit(to)! };
}

export function choose(u: Unit, side: 'from' | 'to'): void {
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
const turns = signal(0);
export const swap = () => { turns.value++; choose(current().from, 'to'); };

type Outcome = Converted | { ok: false; error: Exclude<ReturnType<typeof readValue>, { ok: true }>['error'] };
const near = (x: Exact) => approxText([decimal(x), '0']);
const read = () => readValue(data.value.value, env.value, angle.value);
function outcome(to: Unit): Outcome {
  const v = read();
  return v.ok ? convert(v.value, current().from, to) : v;
}
function explain(error: Exclude<Outcome, { ok: true }>['error'], from: Unit): string {
  switch (error) {
    case 'empty': return '';
    case 'syntax': return t('Das ist keine Zahl.');
    case 'zero': return t('Durch 0 kann man nicht teilen.');
    case 'big': return t('Diese Zahl ist zu groß oder zu klein.');
    case 'none': return t('Das ergibt keine reelle Zahl.');
    case 'consumption': return t(from.inverse ? 'Die Strecke je Liter oder Gallone muss größer als 0 sein.' : 'Der Verbrauch muss größer als 0 sein.');
    case 'cold': return t('So kalt kann es nicht werden. Der absolute Nullpunkt liegt bei {n}.', { n: `${approxText([from.offset ? `-${from.offset}` : '0', '0'])} ${t(from.symbol)}` });
  }
}

/* Bedienung */

/** Wechselt die Einheit der gewählten Seite; die der anderen wird übersprungen. */
export function turn(by: 1 | -1): void {
  const { group, from, to } = current();
  const [mine, other] = active.value === 'from' ? [from, to] : [to, from];
  const list = group.units.filter((u) => u !== other);
  choose(list[(list.indexOf(mine) + by + list.length) % list.length]!, active.value);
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
const openList = () => { query.value = ''; const { group, from, to } = current(); picked.value = group.units.indexOf(active.value === 'from' ? from : to); picking.value = 'unit'; };
const openGroups = () => { picking.value = 'group'; };
/** Einheit und Gruppe liegen überall auf denselben Tasten. */
const pickKeys = (open: 'unit' | 'group' | null) => [
  { label: t('Einheit'), act: open === 'unit' ? close : openList, on: open === 'unit' }, { label: t('Gruppe'), act: open === 'group' ? close : openGroups, on: open === 'group' },
];
const close = () => { picking.value = null; };

function UnitList() {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const { group, from, to } = current();
  const units = query.value.trim() ? searchUnits(query.value, EN, group.id) : group.units;
  const at = Math.min(picked.value, units.length - 1);
  const take = (u = units[at]) => { if (!u) return; choose(u, active.value); close(); };
  const live = useRef({ take, last: 0 });
  live.current = { take, last: units.length - 1 };
  const move = (by: number) => () => { picked.value = Math.max(0, Math.min(live.current.last, picked.value + by)); };
  useEffect(() => {
    const go = () => live.current.take();
    return onCommand({ up: move(-1), down: move(1), ok: go, equals: go, clear: () => { if (query.value) { query.value = ''; picked.value = 0; } else close(); } }, 1);
  }, []);
  useLetters();
  useLanding(() => box.current?.focus());
  useVisible(root, `${at} ${group.id} ${query.value}`);
  useSoft([null, ...pickKeys('unit')], 1);
  return (
    <div class="view units" ref={root} onPointerDown={keepFocus}>
      <input ref={box} type="text" class="find" spellcheck={false} value={query.value} aria-label={t('Einheit suchen')} placeholder={t(active.value === 'from' ? 'Von welcher Einheit?' : 'In welche Einheit?')}
        onInput={(e) => { query.value = e.currentTarget.value; picked.value = 0; }} />
      <div class="rows" role="listbox" aria-label={t('Einheit')}>
        {units.map((u, i) => {
          const o = groupOf(u.id) === group ? outcome(u) : null;
          return (
            <div key={u.id} class="line" role="option" aria-selected={i === at} onClick={() => take(u)}>
              <span class="start">{t(u.name)}</span>
              <span class={`end${u === from || u === to ? ' used' : ''}`}>{!o ? t(groupOf(u.id)!.name) : o.ok && <span><Digits text={near(o.value)} /></span>}<b>{t(u.symbol)}</b></span>
            </div>
          );
        })}
        {!units.length && <p class="empty">{t('Nichts gefunden.')}</p>}
      </div>
    </div>
  );
}

function GroupList() {
  useSoft([null, ...pickKeys('group')], 1);
  return <div class="view units"><Tiles label={t('Gruppe')} items={GROUPS} value={current().group.id} back={close} pick={(id) => { data.value = { ...data.value, group: id }; close(); }} /></div>;
}

function Convert() {
  const box = useRef<HTMLInputElement>(null);
  const { from, to } = current();
  const { decimal: mark } = numberFormat.value;
  const raw = typed.value?.mark === mark ? typed.value.text : data.value.value.replaceAll('.', mark);
  const r = outcome(to);
  const text = r.ok ? near(r.value) : '';
  const land = () => { box.current?.focus(); box.current?.select(); };
  useLanding(land);
  // Nach jedem Verstellen ersetzt die nächste Ziffer wieder die ganze Zahl.
  useLayoutEffect(() => { if (!typed.value) box.current?.select(); }, [data.value]);
  useEffect(() => onCommand({
    up: () => { active.value = 'from'; }, down: () => { active.value = 'to'; }, left: () => turn(-1), right: () => turn(1), ok: openList, equals: land,
    clear: () => { if (textField()) editCommand('clear'); else setValue(''); },
  }, 1), []);
  useSoft([
    { label: t('Tauschen'), act: swap }, ...pickKeys(null),
    { label: t('Ins Rechnen'), name: t('Ergebnis ins Rechnen übernehmen'), act: () => withResult((x) => toCalc(toLatex(roundTo(x, 15)))), off: !r.ok, more: true },
    { label: t('Kopieren'), name: t('Ergebnis kopieren'), act: () => withResult((x) => copyText(near(x))), off: !r.ok, more: true },
    { label: 'Ans', name: t('Letztes Ergebnis umrechnen'), act: takeAns, off: !ans.value, more: true },
  ], 1);
  const side = (name: 'from' | 'to', u: Unit) => (
    <button type="button" class="which" data-skip tabIndex={-1} onClick={() => { active.value = name; openList(); }}>{t(u.name)}</button>
  );
  const row = (name: 'from' | 'to') => ({ 'aria-current': active.value === name || undefined, onClick: () => { active.value = name; } });
  const long = (n: number) => (n > 16 ? ' longer' : n > 10 ? ' long' : '');
  return (
    <div class="view units" onPointerDown={keepFocus}>
      <div class="amount" {...row('from')}>
        {side('from', from)}
        <div class={`figure${long(raw.length)}`}>
          <input ref={box} type="text" data-only="number" data-decimal={mark} spellcheck={false} autocomplete="off" aria-label={t('Wert')} placeholder="0" value={raw}
            onInput={(e) => { const value = e.currentTarget.value; typed.value = { text: value, mark }; data.value = { ...data.value, value: mark === ',' ? value.replaceAll(',', '.') : value }; }} />
          <b>{t(from.symbol)}</b>
        </div>
      </div>
      <button type="button" class="swap" data-skip tabIndex={-1} aria-label={t('Tauschen')} onClick={swap}><svg viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${turns.value * 180}deg` }}><path d="M8 5v14M4.500 15.500 8 19l3.500-3.500M16 19V5M12.500 8.500 16 5l3.500 3.500" /></svg></button>
      <div class="amount out" {...row('to')} role="status">
        {side('to', to)}
        {r.ok ? <div class={`figure${long(text.length)}`}><span>{!isShown(r.value, text) && <i>≈</i>}<Digits text={text} /></span><b>{t(to.symbol)}</b></div> : r.error !== 'empty' && <p class="why">{explain(r.error, from)}</p>}
      </div>
    </div>
  );
}

export function Units() {
  useEffect(() => () => { picking.value = null; }, []);
  return picking.value === 'unit' ? <UnitList key="unit" /> : picking.value === 'group' ? <GroupList key="group" /> : <Convert key="convert" />;
}
