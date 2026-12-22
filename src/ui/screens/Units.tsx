import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { approxLatex, approxText, localLatex, numberFormat } from '../../core/format';
import { convert, type Converted, decimal, type Exact, type Group, GROUPS, groupOf, isShown, readValue, roundTo, searchUnits, toLatex, type Unit, unit, valueText } from '../../core/units';
import { EN, t } from '../../i18n';
import { nextPlaceholder } from '../field';
import { ICON } from '../keys';
import { angle, ans, env, mode, persisted, say, sheet } from '../state';
import { getField, insert, onCommand } from '../target';
import { Tex } from '../Tex';
import './units.css';

/** `value` steht mit Punkt als Dezimalzeichen da, egal was eingestellt ist. */
interface Saved { group: string; value: string; pairs: Record<string, [from: string, to: string]> }
const data = persisted<Saved>('units', { group: 'length', value: '1', pairs: {} });
/** Genau das Getippte, damit das Feld den Cursor nicht verliert. */
const typed = signal<{ text: string; mark: string } | null>(null);
/** Offene Auswahl: Gruppe oder eine der beiden Einheiten. */
const picking = signal<'group' | 'from' | 'to' | null>(null);
const query = signal('');

const canonical = (text: string, mark: string) => (mark === ',' ? text.replaceAll(',', '.') : text);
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
function swap(): void {
  const { from } = current();
  choose(from, 'to');
}

type Outcome = Converted | { ok: false; error: Exclude<ReturnType<typeof readValue>, { ok: true }>['error'] };
const near = (x: Exact) => [decimal(x), '0'] as [string, string];
function outcome(to: Unit): Outcome {
  const v = readValue(data.value.value, env.value, angle.value);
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

/* Auch für die Konstanten */

export const Icon = ({ d, label, onClick }: { d: string; label: string; onClick: () => void }) => (
  <button class="icon" aria-label={label} title={label} onClick={onClick} dangerouslySetInnerHTML={{ __html: d }} />
);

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

/** Fokus in einer Liste oder einem Raster von [data-pick] bewegen; über der ersten Zeile liegt das Suchfeld. */
export function step(dir: 'up' | 'down' | 'left' | 'right', box: HTMLElement | null): void {
  const all = [...document.querySelectorAll<HTMLElement>('.view [data-pick]')];
  const at = all.indexOf(document.activeElement as HTMLElement);
  if (!all.length) return;
  if (at < 0) { if (dir === 'down') all[0]!.focus(); return; }
  const tiles = all[0]!.classList.contains('tile');
  const row = tiles ? all.filter((b) => b.offsetTop === all[0]!.offsetTop).length : 1;
  const by = { up: -row, down: row, left: tiles ? -1 : 0, right: tiles ? 1 : 0 }[dir];
  if (at + by < 0) box?.focus();
  else all[Math.min(all.length - 1, at + by)]!.focus();
}
const ARROWS: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
export const arrow = (e: KeyboardEvent) => ARROWS[e.key];

/** Enter kommt als =-Taste an. Ein per Tastatur gewählter Knopf wird dann gedrückt. */
export function pressFocused(): boolean {
  const b = document.activeElement;
  if (!(b instanceof HTMLButtonElement) || !b.closest('.view') || !b.matches(':focus-visible, [data-pick]')) return false;
  b.click();
  return true;
}
/** Knöpfe nehmen dem Eingabefeld beim Klicken nicht den Fokus weg, sonst gingen die Zifferntasten ins Leere. */
export const keepFocus = (e: PointerEvent) => { if ((e.target as Element).closest('button')) e.preventDefault(); };
/** Lostippen führt immer ins Eingabefeld. */
export const typeInto = (e: KeyboardEvent, box: HTMLInputElement | null) => {
  if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey && !(e.target instanceof HTMLInputElement)) box?.focus();
};

/* Auswahl von Gruppe und Einheit */

const found = (): Unit[] => {
  const { group } = current();
  return query.value.trim() ? searchUnits(query.value, EN, group.id) : picking.value === 'group' ? [] : group.units;
};
function pick(u: Unit): void {
  choose(u, picking.value === 'to' ? 'to' : 'from');
  picking.value = null;
}

function Picker() {
  const { group, from, to } = current();
  const role = picking.value!;
  const units = found();
  const label = t(role === 'from' ? 'Von welcher Einheit?' : role === 'to' ? 'In welche Einheit?' : 'Einheit suchen');
  const now = role === 'from' ? from : role === 'to' ? to : null;
  const searching = !!query.value.trim();
  return (
    <>
      <div class="bar">
        <input type="text" class="find" spellcheck={false} value={query.value} aria-label={label} placeholder={role === 'group' ? t('Einheit suchen, zum Beispiel Meilen') : label}
          onInput={(e) => (query.value = e.currentTarget.value)} />
        <Icon d={ICON.close} label={t('Schließen')} onClick={() => (picking.value = null)} />
      </div>
      {role === 'group' && !searching ? (
        <div class="tiles">
          {GROUPS.map((g) => (
            <button key={g.id} class="tile" data-pick aria-current={g === group} onClick={() => { data.value = { ...data.value, group: g.id }; picking.value = null; }}><b>{t(g.name)}</b></button>
          ))}
        </div>
      ) : (
        <div class="rows">
          {units.map((u) => (
            <button key={u.id} class="row" data-pick aria-current={u === now} onClick={() => pick(u)}>
              <b>{t(u.symbol)}</b><span>{t(u.name)}</span>{searching && <small>{t(groupOf(u.id)!.name)}</small>}
            </button>
          ))}
          {!units.length && <p class="empty">{t('Nichts gefunden.')}</p>}
        </div>
      )}
    </>
  );
}

const open = (what: 'group' | 'from' | 'to') => { query.value = ''; picking.value = what; };

function takeAns(): void {
  if (!ans.value) return say(t('Es gibt noch kein Ergebnis'));
  const v = readValue('\\mathrm{Ans}', env.value, angle.value);
  if (v.ok) setValue(valueText(v.value));
  else say(t('Das letzte Ergebnis ist keine reelle Zahl'));
}
function copyResult(): void {
  const r = outcome(current().to);
  if (r.ok) copyText(approxText(near(r.value)));
  else say(t('Es gibt noch kein Ergebnis'));
}

export function Units() {
  const root = useRef<HTMLDivElement>(null);
  const box = () => root.current?.querySelector<HTMLInputElement>('input') ?? null;
  const { group, from, to } = current();
  const mark = numberFormat.value.decimal;
  const raw = typed.value?.mark === mark ? typed.value.text : null;
  const others = group.units.filter((u) => u !== from);
  const r = outcome(to);

  useEffect(() => {
    picking.value = null;
    const move = (dir: 'up' | 'down') => {
      if (picking.value) return step(dir, box());
      const now = current();
      const list = now.group.units.filter((u) => u !== now.from);
      const next = list[list.indexOf(now.to) + (dir === 'up' ? -1 : 1)];
      if (next) choose(next, 'to');
    };
    const pickNow = () => { if (!pressFocused() && query.value.trim() && found()[0]) pick(found()[0]!); };
    return onCommand({
      equals: () => { if (picking.value) pickNow(); else if (!pressFocused()) { box()?.focus(); box()?.select(); } },
      ok: () => { if (picking.value) pickNow(); else open('to'); },
      up: () => move('up'), down: () => move('down'),
      left: () => { if (picking.value) step('left', box()); }, right: () => { if (picking.value) step('right', box()); },
      clear: () => { if (picking.value) picking.value = null; else { setValue(''); box()?.focus(); } },
      copy: copyResult,
    });
  }, []);
  // Nach dem Öffnen, nach einer Auswahl und nach einem Menü kann man sofort tippen.
  useEffect(() => { if (!sheet.value) { box()?.focus(); box()?.select(); } }, [sheet.value, picking.value]);
  useEffect(() => root.current?.querySelector('.others [aria-pressed=true], .pick [aria-current=true]')?.scrollIntoView({ block: 'nearest' }), [from, to, picking.value]);

  const keys = (e: KeyboardEvent) => {
    const dir = arrow(e);
    if (dir && !((dir === 'left' || dir === 'right') && (!picking.value || e.target instanceof HTMLInputElement))) {
      e.preventDefault();
      if (picking.value) step(dir, box());
      else {
        const next = others[others.indexOf(to) + (dir === 'up' ? -1 : 1)];
        if (next) choose(next, 'to');
      }
    } else typeInto(e, box());
  };
  const UnitButton = (u: Unit, side: 'from' | 'to') => (
    <button class="unit" aria-label={t(side === 'from' ? 'Von: {name}' : 'Nach: {name}', { name: t(u.name) })} title={t(u.name)} onClick={() => open(side)}>
      <b>{t(u.symbol)}</b><span>{t(u.name)}</span><i dangerouslySetInnerHTML={{ __html: ICON.down }} />
    </button>
  );
  const text = r.ok ? approxText(near(r.value)) : '';
  return (
    <div class={`view units${picking.value ? ' pick' : ''}`} ref={root} onPointerDown={keepFocus} onKeyDown={keys} onClick={() => { if (document.activeElement === document.body) box()?.focus(); }}>
      {picking.value ? <Picker key={picking.value} /> : (
        <>
          <div class="bar">
            <button class="chip drop" aria-label={t('Gruppe wechseln: {name}', { name: t(group.name) })} onClick={() => open('group')}><b>{t(group.name)}</b><i dangerouslySetInnerHTML={{ __html: ICON.down }} /></button>
            <Icon d={FIND} label={t('Einheit suchen')} onClick={() => open('group')} />
            <button class="chip end" title={t('Letztes Ergebnis als Wert übernehmen')} onClick={takeAns}>{t('Ans übernehmen')}</button>
          </div>
          <div class="convert">
            <input type="text" data-only="number" data-decimal={mark} spellcheck={false} aria-label={t('Wert')} value={raw ?? data.value.value.replaceAll('.', mark)}
              onInput={(e) => { typed.value = { text: e.currentTarget.value, mark }; data.value = { ...data.value, value: canonical(e.currentTarget.value, mark) }; }} />
            {UnitButton(from, 'from')}
            <button class="swap" aria-label={t('Von und Nach tauschen')} title={t('Von und Nach tauschen')} onClick={swap} dangerouslySetInnerHTML={{ __html: SWAP }} />
            <div class={`out${text.length > 12 ? ' long' : ''}`} role="status">
              {r.ok && <><span class="hear">{text} {t(to.name)}</span><span aria-hidden="true"><Tex>{`${isShown(r.value, text) ? '=' : '\\approx'} ${approxLatex(near(r.value))}`}</Tex></span></>}
            </div>
            {UnitButton(to, 'to')}
          </div>
          {r.ok ? (
            <>
              <div class="bar ops">
                <button onClick={copyResult} title={t('Ergebnis kopieren')}>{t('Kopieren')}</button>
                <button onClick={() => toCalc(toLatex(roundTo(r.value, 15)))}>{t('In Rechnen einsetzen')}</button>
              </div>
              <div class="rows others" role="group" aria-label={t('In allen anderen Einheiten')}>
                {others.map((u) => {
                  const o = outcome(u);
                  return o.ok && <button key={u.id} class="row" aria-pressed={u === to} onClick={() => choose(u, 'to')}><b>{t(u.symbol)}</b><span>{t(u.name)}</span><Tex>{approxLatex(near(o.value))}</Tex></button>;
                })}
              </div>
            </>
          ) : <p class={r.error === 'empty' ? 'empty' : 'error'} role="status">{explain(r.error, from)}</p>}
        </>
      )}
    </div>
  );
}
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const FIND = svg('M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500 20 20');
const SWAP = svg('M8 4v15M4 15.500 8 19.500l4-4M16 20V5M12 8.500 16 4.500l4 4');
