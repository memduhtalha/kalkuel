import { signal } from '@preact/signals';
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { CONSTANTS, shownLatex } from '../../core/constants';
import { approxLatex, approxText, numberFormat } from '../../core/format';
import {
  check, type Check, exactRequest, example, type Formula, formula, FORMULA_GROUPS, FORMULAS, fromBase, GEOMETRY, isWhole, type Known, type Outcome, presetText, type Quantity, readNumber, searchFormulas,
  type Sketched, solve, toBase, unitOf, unitsFor, type Value,
} from '../../core/formulas';
import { toLatex } from '../../core/units';
import type { Answer } from '../../engine/client';
import { EN, t } from '../../i18n';
import { isExactDecimal } from '../result';
import { toCalc } from '../act';
import { useSoft } from '../soft';
import { abc, angle, engine, env, mode, persisted, say, sheet } from '../state';
import { onCommand, textField } from '../target';
import { Tex } from '../Tex';
import { Field, plain } from './parts';
import { Tiles, useLanding } from './Units';
import './formulas.css';

interface Entry { values: Record<string, string>; units: Record<string, string>; find: string }
interface Saved { open: string | null; group: string; recent: string[]; entries: Record<string, Entry> }
const data = persisted<Saved>('formulas', { open: null, group: '', recent: [], entries: {} });
/** null: keine Suche offen. */
const query = signal<string | null>(null);
/** Zeile unter dem Cursor und ob er dort im Zahlenfeld steht. */
const at = signal<{ id: string; typing: boolean } | null>(null);
/** Hinweis und Naturkonstanten unter den Feldern zeigen */
const hint = signal(false);
const exact = signal<{ key: string; solutions: Answer[] } | null>(null);

const set = (part: Partial<Saved>) => { data.value = { ...data.value, ...part }; };
const recent = () => data.value.recent.flatMap((id) => formula(id) ?? []);
const near = (v: number) => [String(v), '0'] as [string, string];
const later = (go: () => void) => requestAnimationFrame(() => requestAnimationFrame(go));

/* Liste */

/** Leere Gruppe: Die Auswahl der Gruppen ist zu sehen. */
const listed = (): Formula[] => (query.value !== null ? searchFormulas(query.value, EN) : data.value.group === 'recent' ? recent() : FORMULAS.filter((f) => f.group === data.value.group));
/** Aus der Suche direkt in die Formel. */
export function openFormula(id: string): void { open(formula(id)); mode.value = 'formulas'; }
function open(f: Formula | undefined): void {
  if (!f) return;
  query.value = null;
  at.value = null;
  // Die Buchstaben waren für die Suche, jetzt kommen Zahlen.
  abc.value = false;
  hint.value = false;
  set({ open: f.id, recent: [f.id, ...data.value.recent.filter((id) => id !== f.id)].slice(0, 15) });
}
/** Merkt sich, wo der Cursor in der Auswahl der Gruppen stand. */
const lastGroup = signal('');
const goGroup = (group: string) => { if (data.value.group) lastGroup.value = data.value.group; query.value = null; set({ group }); };
/** Suche, Zuletzt und Gruppe liegen in jeder Liste auf denselben Tasten. */
const listKeys = (find: () => void) => [
  { label: t('Suchen'), act: find, on: query.value !== null },
  { label: t('Zuletzt'), act: () => goGroup('recent'), on: query.value === null && data.value.group === 'recent', off: !data.value.recent.length },
  { label: t('Gruppe'), act: () => goGroup(''), on: query.value === null && !data.value.group },
];

function List() {
  const root = useRef<HTMLDivElement>(null);
  const searching = query.value !== null;
  const group = data.value.group === 'recent' && !recent().length ? '' : data.value.group;
  const choosing = !searching && !group;
  const list = listed();
  const last = data.value.recent[0];
  const name = FORMULA_GROUPS.find((g) => g.id === group)?.name ?? 'Zuletzt';

  const find = () => { query.value ??= ''; later(() => root.current?.querySelector('input')?.focus()); };
  useSoft(listKeys(find));
  useEffect(() => onCommand({
    equals: () => (textField() ? open(listed()[0]) : false),
    clear: () => {
      if (query.value !== null) { if (textField()?.value) return false; query.value = null; } else if (data.value.group) goGroup(''); else return false;
    },
  }), []);
  // Der Cursor steht beim Öffnen auf der zuletzt benutzten Formel, nach einem Wechsel der Gruppe auf der ersten.
  useLanding(() => {
    if (searching) return root.current?.querySelector('input')?.focus();
    const rows = [...root.current!.querySelectorAll<HTMLElement>('.f-line')];
    const row = rows.find((r) => r.dataset.id === last) ?? rows[0];
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
  }, `${group} ${searching}`);

  const type = (e: KeyboardEvent) => {
    if (e.key.length !== 1 || e.key === ' ' || e.ctrlKey || e.altKey || e.metaKey || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    query.value = (query.value ?? '') + e.key;
    later(() => { const box = root.current?.querySelector('input'); box?.focus(); box?.setSelectionRange(99, 99); });
  };
  return (
    <div class="view formulas f-list" ref={root} onKeyDown={type}>
      {searching ? <input type="text" class="f-find" spellcheck={false} autocomplete="off" value={query.value!} aria-label={t('Formel suchen')} placeholder={t('Formel suchen')} onInput={(e) => (query.value = e.currentTarget.value)} />
        : !choosing && <h2 class="f-group">{t(name)}</h2>}
      {choosing ? <Tiles label={t('Gruppe')} items={[...FORMULA_GROUPS]} value={lastGroup.value} pick={goGroup} /> : (
        <div class="rows">
          {list.map((f) => (
            <button type="button" class="line f-line" key={f.id} data-id={f.id} onClick={() => open(f)}><span class="f-name">{t(f.name)}</span><Tex>{f.latex}</Tex></button>
          ))}
          {!list.length && searching && <p class="empty">{t('Nichts gefunden.')}</p>}
        </div>
      )}
    </div>
  );
}

/* Rechnen */

const blank = (f: Formula): Entry => ({ values: {}, units: {}, find: f.quantities[0]!.id });
const entryOf = (f: Formula): Entry => data.value.entries[f.id] ?? blank(f);
const change = (f: Formula, part: Partial<Entry>) => set({ entries: { ...data.value.entries, [f.id]: { ...entryOf(f), ...part } } });
/** Wie ein Satz: erst die Angaben, zuletzt, was herauskommt. */
export const inOrder = (f: Formula): Quantity[] => [...f.quantities.slice(1), f.quantities[0]!];
const unitIn = (e: Entry, q: Quantity) => e.units[q.id] ?? q.unit;
/** Eine Zahl für ein Feld, mit dem eingestellten Dezimalzeichen. */
const local = (text: string) => text.replace('.', numberFormat.value.decimal);
const digits = (v: number) => local(String(Number(v.toPrecision(10))));
const textIn = (e: Entry, q: Quantity) => e.values[q.id] ?? (q.preset ? digits(fromBase(toBase(Number(presetText(q)), q.unit), unitIn(e, q))) : '');

interface State {
  entry: Entry;
  read: Record<string, Value | null>;
  empty: Quantity[];
  /** Hier steht etwas, das keine Zahl ist. */
  bad?: Quantity;
  /** Gesuchte Größe. */
  goal?: Quantity;
  result: Outcome | Check | null;
  known: Known;
}
function compute(f: Formula): State {
  const entry = entryOf(f);
  const text = (q: Quantity) => textIn(entry, q).trim();
  const read = Object.fromEntries(f.quantities.map((q) => [q.id, readNumber(text(q), env.value, angle.value)]));
  const empty = f.quantities.filter((q) => !text(q));
  const bad = f.quantities.find((q) => text(q) && !read[q.id]);
  const goal = empty.length === 1 ? empty[0] : empty.find((q) => q.id === entry.find);
  const known = Object.fromEntries(f.quantities.flatMap((q) => (read[q.id] ? [[q.id, toBase(read[q.id]!.value, unitIn(entry, q))]] : [])));
  const result = bad || empty.length > 1 ? null : goal ? solve(f, goal.id, known)
    : check(f, Object.fromEntries(f.quantities.map((q) => [q.id, { text: textIn(entry, q), unit: unitIn(entry, q), base: known[q.id]! }])));
  return { entry, read, empty, bad, goal, result, known };
}

const withUnit = (text: string, u: string) => (u ? `${text} ${t(unitOf(u)!.symbol)}` : text);
const say1 = (v: number, u: string) => withUnit(approxText(near(fromBase(v, u))), u);
function rangeText(q: Quantity, u: string, v?: number): string {
  const { lo, hi, closed } = q.range;
  const [name, a, b] = [t(q.name), say1(lo, u), say1(hi, u)];
  if (q.whole && v !== undefined && !isWhole(v)) return t('{name}: Es muss eine ganze Zahl sein.', { name });
  // Bei km/l kehrt sich die Grenze um, größer als 0 bleibt sie trotzdem.
  if (unitOf(u)?.inverse) return t('{name}: Der Wert muss größer als {a} sein.', { name, a: withUnit('0', u) });
  if (Number.isFinite(hi)) return t('{name}: Der Wert muss zwischen {a} und {b} liegen.', { name, a, b });
  return closed ? t('{name}: Der Wert muss mindestens {a} sein.', { name, a }) : t('{name}: Der Wert muss größer als {a} sein.', { name, a });
}
/** Was statt eines Ergebnisses dasteht. */
function explain(f: Formula, { entry, bad, goal, result: r, known }: State): { text: string; mild?: true } | null {
  const u = (q: Quantity) => unitIn(entry, q);
  const quantity = (id: string) => f.quantities.find((q) => q.id === id)!;
  if (bad) return /[-+*/^(−,.]$/.test(textIn(entry, bad).trim()) ? null : { text: `${t(bad.name)}: ${t('Das ist keine Zahl.')}` };
  // Was noch fehlt, sieht man an den leeren Feldern.
  if (!r) return null;
  switch (r.kind) {
    case 'solved': return null;
    case 'range': return { text: rangeText(quantity(r.id), u(quantity(r.id)), known[r.id]) };
    case 'where': return { text: t(r.text) };
    case 'none': return { text: t(r.text ?? 'Mit diesen Werten gibt es keine Lösung.') };
    case 'any': return { text: t('Jeder Wert passt.'), mild: true };
    case 'outside': return { text: goal ? `${t('Rechnerisch wäre es {v}.', { v: say1(r.value, u(goal)) })} ${rangeText(goal, u(goal))}` : t('Mit diesen Werten gibt es keine Lösung.') };
    case 'fits': return { text: t(r.exact ? 'Alle Werte passen genau zusammen.' : 'Alle Werte passen zusammen, wenn man rundet.'), mild: true };
    case 'differs': return { text: t('Das passt nicht zusammen. Mit den übrigen Werten wäre es {name} = {v}.', { name: t(quantity(r.id).name), v: say1(r.value, u(quantity(r.id))) }) };
  }
}

/** Steht die Zahl vollständig da oder ist sie gerundet? */
const kept = (v: number) => {
  const shown = Number(approxText(near(v), { ...numberFormat.value, decimal: '.', group: false }).replaceAll('−', '-').replace('·10^', 'e'));
  return Math.abs(shown - v) <= 1e-12 * Math.abs(v);
};
/** Exakte Form nur, wenn man an ihr mehr sieht als an der Dezimalzahl. */
const neat = (a: Answer | undefined) => (a?.latex && a.latex.length <= 60 && !/\d{6}/.test(a.latex) ? a.latex : null);
interface Solution { value: number; latex: string | null }
function solutions(s: State, key: string): Solution[] {
  if (s.result?.kind !== 'solved' || !s.goal) return [];
  const u = unitIn(s.entry, s.goal);
  const forms = exact.value?.key === key ? exact.value.solutions : [];
  return s.result.values.map((v) => {
    const value = fromBase(v, u);
    return { value, latex: neat(forms.find((a) => a.approx && Math.abs(Number(a.approx[0]) - value) <= 1e-9 * Math.max(Math.abs(value), 1e-300))) };
  });
}
const use = ({ value, latex }: Solution) => toCalc(latex && !isExactDecimal(latex) ? latex : toLatex(String(Number(value.toPrecision(15)))));

function Sheet({ f }: { f: Formula }) {
  const root = useRef<HTMLDivElement>(null);
  const s = compute(f);
  const { entry, goal } = s;
  const request = s.result?.kind === 'solved' && goal && !f.constants.length
    ? exactRequest(f, goal.id, Object.fromEntries(f.quantities.flatMap((q) => (s.read[q.id] ? [[q.id, { expr: s.read[q.id]!.expr, unit: unitIn(entry, q) }]] : []))), unitIn(entry, goal), env.value, angle.value) : null;
  const key = request ? JSON.stringify(request) : '';
  useEffect(() => {
    if (!request) return;
    const timer = setTimeout(() => {
      void engine.run<{ ok: true; solutions: Answer[] }>(request, 3000, 'formulas').then((r) => { if (r.ok) exact.value = { key, solutions: r.solutions }; });
    }, 80);
    return () => clearTimeout(timer);
  }, [key]);
  const found = solutions(s, key);
  const problem = explain(f, s);
  const here = f.quantities.find((q) => q.id === at.value?.id);

  const inputs = () => [...root.current!.querySelectorAll<HTMLInputElement>('.f-row input')];
  const focusRow = (id: string) => later(() => root.current?.querySelector<HTMLElement>(`[data-q="${id}"] input, [data-q="${id}"] .f-out, [data-q="${id}"] [data-stop]`)?.focus());
  const start = () => later(() => {
    if (sheet.value) return;
    const given = inputs().filter((i) => !i.closest('.f-wanted'));
    const box = given.find((i) => !i.value) ?? given[0];
    box?.focus();
    // Stand der Cursor schon dort, meldet sich das Feld nicht noch einmal.
    if (box) at.value = { id: box.closest<HTMLElement>('.f-row')!.dataset.q!, typing: true };
  });
  const turnUnit = (q: Quantity, d: number) => {
    const all = unitsFor(q.unit);
    change(f, { units: { ...entryOf(f).units, [q.id]: all[(all.indexOf(unitIn(entryOf(f), q)) + d + all.length) % all.length]! } });
  };
  /** Die Zeile wird gesucht; was vorher gesucht war, behält sein Ergebnis als Angabe. */
  const seek = (q: Quantity) => {
    const values = { ...entry.values, [q.id]: '' };
    if (goal && goal !== q && found[0]) values[goal.id] = digits(found[0].value);
    change(f, { values, find: q.id });
    focusRow(goal && goal !== q ? goal.id : q.id);
  };
  const reset = (values: Record<string, string>, units = entry.units) => { change(f, { values, units, find: f.quantities[0]!.id }); at.value = null; start(); };
  const chosen = () => found[Number((document.activeElement as HTMLElement | null)?.dataset.n ?? 0)] ?? found[0];
  const back = () => { at.value = null; set({ open: null }); };
  const hints = f.constants.length > 0 || !!f.note;
  useSoft([
    { label: t('Gesucht'), act: () => here && seek(here), on: !!here && here === goal, off: !here || (here === goal && s.empty.length === 1) },
    { label: t('Einheit'), act: () => here && turnUnit(here, 1), off: !here || unitsFor(here.unit).length < 2 },
    { label: t('Ins Rechnen'), name: t('Ergebnis ins Rechnen übernehmen'), act: () => { const x = chosen(); if (x) use(x); }, off: !found.length },
    { label: t('Kopieren'), name: t('Ergebnis kopieren'), act: () => live.copy(), off: !found.length, more: true },
    { label: t('Beispiel'), name: t('Beispiel laden'), act: () => reset(Object.fromEntries(f.quantities.map((q) => [q.id, local(q.example)])), {}), more: true },
    { label: t('Leeren'), name: t('Alle Felder leeren'), act: () => reset({}), more: true },
    { label: t('Hinweis'), act: () => { hint.value = !hint.value; later(() => root.current?.querySelector('.note')?.scrollIntoView({ block: 'nearest' })); }, on: hint.value, off: !hints, more: true },
    { label: t('Liste'), name: t('Andere Formel'), act: back, more: true },
  ], 1);

  /** Von der Einheit zurück ins Zahlenfeld der Zeile. */
  const enter = () => {
    const unit = document.activeElement?.closest('.f-unit');
    const box = unit?.parentElement!.querySelector<HTMLElement>('input, .f-out');
    return box ? box.focus() : false;
  };
  const live = { enter, next: () => {
    const all = inputs();
    const i = all.indexOf(textField() as HTMLInputElement);
    const order = [...all.slice(i + 1), ...all.slice(0, i)];
    const blankOne = order.find((x) => !x.value);
    (blankOne ?? root.current!.querySelector<HTMLElement>('.f-out') ?? order[0])?.focus();
  }, clear: () => {
    if (textField()?.value) return false;
    if (here && !textField() && textIn(entry, here)) return change(f, { values: { ...entry.values, [here.id]: '' } });
    back();
  }, copy: () => {
    const x = chosen();
    if (!x) return say(t('Es gibt noch kein Ergebnis'));
    const text = plain(x.value);
    void navigator.clipboard.writeText(text).then(() => say(t('Kopiert: {text}', { text })), () => say(t('Kopieren ging nicht')));
  } };
  const now = useRef(live);
  now.current = live;
  useEffect(() => onCommand({ equals: () => (textField() ? now.current.next() : now.current.enter()), ok: () => now.current.enter(), clear: () => now.current.clear(), copy: () => now.current.copy() }, 1), []);
  useEffect(() => { start(); }, [sheet.value]);

  const row = (q: Quantity) => {
    const u = unitIn(entry, q);
    const units = unitsFor(q.unit);
    const isGoal = q === goal;
    const done = isGoal && s.empty.length === 1;
    const symbol = u && t(unitOf(u)!.symbol);
    const name = t(q.name);
    const nav = (e: Event) => {
      const dir = (e as CustomEvent<string>).detail;
      // Vor der ersten Einheit führt ← zurück ins Zahlenfeld.
      if (dir !== 'right' && !(dir === 'left' && units.indexOf(u) > 0)) return;
      e.preventDefault();
      turnUnit(q, dir === 'left' ? -1 : 1);
    };
    return (
      <div class={`f-row${isGoal ? ' f-wanted' : ''}`} key={q.id} data-q={q.id} onFocusIn={(e: FocusEvent) => (at.value = { id: q.id, typing: e.target instanceof HTMLInputElement })}>
        <span class="f-sym"><Tex>{q.symbol}</Tex></span><span class="f-name">{name}</span>
        {(!done || (at.value?.id === q.id && at.value.typing)) && (
          <Field number={false} id={q.id} value={textIn(entry, q)} label={name} bad={s.bad === q || (s.result?.kind === 'range' && s.result.id === q.id)} placeholder={isGoal ? '?' : ''}
            onInput={(text) => change(f, { values: { ...entryOf(f).values, [q.id]: text } })} />
        )}
        {units.length > 1
          ? <span class="f-unit" data-stop tabIndex={0} role="spinbutton" aria-label={t('Einheit von {name}', { name })} aria-valuetext={symbol} {...{ onnav: nav }} onClick={() => turnUnit(q, 1)}>{symbol}</span>
          : <span class="f-unit fixed">{symbol}</span>}
        {done && (found.length ? (
          <span class="f-outs">
            {found.map((x, i) => (
              <button type="button" class="f-out" key={i} data-n={i} title={t('Ergebnis ins Rechnen übernehmen')} onClick={() => use(x)}>
                {i > 0 && <small>{t('oder')}</small>}
                {x.latex && !isExactDecimal(x.latex) && <span class="f-exact"><Tex>{`= ${x.latex}`}</Tex></span>}
                {q.whole && !isWhole(x.value) && <small>{t('Aufgerundet: {n}', { n: approxText(near(Math.ceil(x.value))) })}</small>}
                <span class="big-value"><Tex>{`${kept(x.value) ? '' : '\\approx '}${approxLatex(near(x.value))}`}</Tex></span>
              </button>
            ))}
          </span>
        ) : problem && <p class={`f-out f-why${problem.mild ? ' mild' : ''}`} data-stop tabIndex={0} role="status">{problem.text}</p>)}
      </div>
    );
  };
  // Die Skizze folgt den Werten, sobald alle bekannt sind; vorher zeigt sie das Beispiel.
  const sample = () => { const all = example(f); const r = solve(f, f.quantities[0]!.id, all); return { ...all, ...(r.kind === 'solved' && { [f.quantities[0]!.id]: r.values[0]! }) }; };
  const shape = s.result?.kind === 'solved' && goal ? { ...s.known, [goal.id]: s.result.values[0]! } : s.result?.kind === 'fits' ? s.known : null;
  return (
    <div class="view formulas f-sheet" ref={root}>
      <div class="rows">
        <Top f={f}>{GEOMETRY.has(f.id) && <Sketch f={f} v={shape ?? sample()} find={goal?.id} />}</Top>
        {inOrder(f).map(row)}
        {problem && s.empty.length !== 1 && <p class={`f-state${problem.mild ? ' mild' : ''}`} role="status">{problem.text}</p>}
        {hint.value && <Notes f={f} />}
      </div>
    </div>
  );
}
const Top = ({ f, children }: { f: Formula; children?: ComponentChildren }) => (
  <div class={`f-top${children ? ' drawn' : ''}`}><div><h2>{t(f.name)}</h2>{f.quantities.length > 0 && <Tex>{f.latex}</Tex>}</div>{children}</div>
);
const Notes = ({ f }: { f: Formula }) => (
  <>
    {f.constants.map((id) => { const c = CONSTANTS.find((x) => x.id === id)!; return <p class="note" key={id}><Tex>{`${c.symbol}=${shownLatex(c)}`}</Tex> {c.unit}, {t(c.name)}</p>; })}
    {f.note && <p class="note">{t(f.note)}</p>}
  </>
);

/** Reine Regeln zum Nachschlagen, ohne Größen. */
function Rules({ f }: { f: Formula }) {
  const root = useRef<HTMLDivElement>(null);
  const back = () => set({ open: null });
  useSoft([null, null, null, { label: t('Zurück'), act: back }], 1);
  useEffect(() => onCommand({ clear: back }, 1), []);
  useEffect(() => { if (!sheet.value) root.current!.querySelector<HTMLElement>('.f-rule')!.focus(); }, [sheet.value]);
  return (
    <div class="view formulas f-sheet" ref={root}><div class="rows"><Top f={f} />{f.lines!.map((l) => <div class="line f-rule" key={l} data-stop tabIndex={0}><Tex>{l}</Tex></div>)}</div></div>
  );
}

export function Formulas() {
  const f = formula(data.value.open);
  return !f ? <List /> : f.lines ? <Rules f={f} key={f.id} /> : <Sheet f={f} key={f.id} />;
}

/* Skizzen: Strichzeichnungen im Feld 100 × 56, die gesuchte Größe in Rot */

type P = [x: number, y: number];
type Pen = ReturnType<typeof pen>;
const GREEK: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ' };
const M: P = [50, 28];
const polar = ([x, y]: P, r: number, a: number): P => [x + r * Math.cos(a), y - r * Math.sin(a)];
function pen(find: string | undefined) {
  const hot = (id: string) => (id === find ? 'hot' : undefined);
  const put = (id: string, [x, y]: P) => <text class={hot(id)} x={x} y={y + 3}>{GREEK[id] ?? id}</text>;
  /** Strecke, deren Buchstabe an einer eigenen Stelle steht, weil er sonst auf einer anderen Linie läge. */
  const mark = (id: string, a: P, b: P, place: P) => <g key={id}><line class={hot(id)} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />{put(id, place)}</g>;
  /** Strecke mit Buchstabe daneben, auf der Seite, die von `inner` wegzeigt. */
  const seg = (id: string, a: P, b: P, inner: P = M, dashed = false) => {
    const m: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let [dx, dy] = [(a[1] - b[1]) / n, (b[0] - a[0]) / n];
    if (dx * (m[0] - inner[0]) + dy * (m[1] - inner[1]) < 0) [dx, dy] = [-dx, -dy];
    return <g key={id + a}><line class={`${hot(id) ?? ''}${dashed ? ' dash' : ''}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />{put(id, [m[0] + dx * 6, m[1] + dy * 6])}</g>;
  };
  const poly = (...p: P[]) => <polygon points={p.join(' ')} />;
  /** Bogen um c von Winkel a bis b (gegen den Uhrzeigersinn). */
  const arc = (c: P, r: number, a: number, b: number, id = '') => { const [p, q] = [polar(c, r, a), polar(c, r, b)]; return <path class={hot(id)} d={`M${p}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 0 ${q}`} />; };
  const corner = (id: string, c: P, a: number, b: number) => <g key={id}>{arc(c, 8, a, b, id)}{put(id, polar(c, b - a < 0.6 ? 17 : 13, (a + b) / 2))}</g>;
  return { hot, put, mark, seg, poly, arc, corner };
}
/** Größtes Rechteck im Feld mit diesem Seitenverhältnis; sehr schmale werden gestaucht, damit man noch etwas sieht. */
function box(w: number, h: number, maxW = 62, maxH = 38): P {
  const ratio = Math.max(0.2, Math.min(5, w / h));
  return ratio > maxW / maxH ? [maxW, maxW / ratio] : [maxH * ratio, maxH];
}
/** Dreieck aus drei Seiten: c liegt unten, A links, B rechts. */
function triangle(p: Pen, a: number, b: number, c: number, show: string[]): JSX.Element {
  const cx = (b * b + c * c - a * a) / (2 * c);
  const cy = Math.sqrt(Math.max(0, b * b - cx * cx));
  const [lo, hi] = [Math.min(0, cx), Math.max(c, cx)];
  const k = Math.min(70 / (hi - lo), 36 / cy);
  const at2 = (x: number, y: number): P => [50 + (x - (lo + hi) / 2) * k, 46 - y * k];
  const [A, B, C] = [at2(0, 0), at2(c, 0), at2(cx, cy)];
  const mid: P = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
  const [alpha, beta] = [Math.atan2(cy, cx), Math.atan2(cy, c - cx)];
  const has = (id: string) => show.includes(id);
  return (
    <>
      {p.poly(A, B, C)}{has('a') && p.seg('a', B, C, mid)}{has('b') && p.seg('b', A, C, mid)}{has('c') && p.seg('c', A, B, mid)}
      {has('alpha') && p.corner('alpha', A, 0, alpha)}{has('beta') && p.corner('beta', B, Math.PI - beta, Math.PI)}{has('gamma') && p.corner('gamma', C, Math.PI + alpha, 2 * Math.PI - beta)}{has('A') && p.put('A', mid)}
    </>
  );
}
/** Rechtwinkliges Dreieck: rechter Winkel unten links, Winkel unten rechts. */
function right(p: Pen, up: number, along: number, [u, l, h]: [string, string, string], angleId?: string): JSX.Element {
  const [w, t2] = box(along, up, 66, 38);
  const [O, X, Y]: P[] = [[50 - w / 2, 28 + t2 / 2], [50 + w / 2, 28 + t2 / 2], [50 - w / 2, 28 - t2 / 2]] as [P, P, P];
  const mid: P = [O![0] + w / 3, O![1] - t2 / 3];
  return (
    <>
      {p.poly(O!, X!, Y!)}<path d={`M${O![0]} ${O![1] - 5}h5v5`} />{u && p.seg(u, O!, Y!, mid)}{l && p.seg(l, O!, X!, mid)}{h && p.seg(h, X!, Y!, mid)}
      {angleId && p.corner(angleId, X!, Math.PI - Math.atan2(t2, w), Math.PI)}
    </>
  );
}
function solid(p: Pen, a: number, b: number, c: number, [x, y, z]: [string, string, string], diagonal = false): JSX.Element {
  const top = Math.max(a, b, c);
  const [w, d, h] = [a, b, c].map((v) => Math.max(0.25, v / top)) as [number, number, number];
  const k = Math.min(66 / (w + d * 0.45), 42 / (h + d * 0.35));
  const [W, H, dx, dy] = [w * k, h * k, d * k * 0.45, d * k * 0.35];
  const [l, u] = [50 - (W + dx) / 2, 28 + (H + dy) / 2];
  const F = (i: number, j: number, r: number): P => [l + i * W + r * dx, u - j * H - r * dy];
  return (
    <>
      <path class="dash" d={`M${F(0, 0, 0)}L${F(0, 0, 1)}L${F(1, 0, 1)}M${F(0, 0, 1)}L${F(0, 1, 1)}`} />{p.poly(F(0, 0, 0), F(1, 0, 0), F(1, 1, 0), F(0, 1, 0))}<path d={`M${F(0, 1, 0)}L${F(0, 1, 1)}L${F(1, 1, 1)}L${F(1, 1, 0)}M${F(1, 1, 1)}L${F(1, 0, 1)}L${F(1, 0, 0)}`} />
      {p.seg(x, F(0, 0, 0), F(1, 0, 0))}{y && p.seg(y, F(1, 0, 0), F(1, 0, 1))}{z && p.seg(z, F(0, 0, 0), F(0, 1, 0))}{diagonal && p.seg('d', F(0, 0, 0), F(1, 1, 1), F(1, 0, 0))}
    </>
  );
}
/** Zylinder oder Kegel. */
function round(p: Pen, r: number, h: number, tip: boolean): JSX.Element {
  const [w, H] = box(2 * r, h, 52, 38);
  const [R, e] = [w / 2, Math.max(2.5, Math.min(6, w / 9))];
  const [lo, hi] = [28 + H / 2, 28 - H / 2];
  return (
    <>
      <path class="dash" d={`M${50 - R} ${lo}A${R} ${e} 0 0 1 ${50 + R} ${lo}`} /><path d={`M${50 - R} ${lo}A${R} ${e} 0 0 0 ${50 + R} ${lo}`} />
      {tip ? <path d={`M${50 - R} ${lo}L50 ${hi}L${50 + R} ${lo}`} /> : <><ellipse cx={50} cy={hi} rx={R} ry={e} /><path d={`M${50 - R} ${lo}V${hi}M${50 + R} ${lo}V${hi}`} /></>}
      {tip ? <>{p.seg('h', [50, lo], [50, hi], [60, 28], true)}{p.mark('r', [50, lo], [50 + R, lo], [50 + R / 3, lo - 5])}</> : <>{p.mark('r', [50, hi], [50 + R, hi], [50 + R / 2, hi - e - 4])}{p.seg('h', [50 + R, lo], [50 + R, hi])}</>}
    </>
  );
}
const circle = (r: number, dash = false) => <circle class={dash ? 'dash' : undefined} cx={50} cy={28} r={r} />;
const rect = (p: Pen, v: Known, inside?: string) => {
  const [w, h] = box(v.a!, v.b!);
  const [l, r, o, u] = [50 - w / 2, 50 + w / 2, 28 - h / 2, 28 + h / 2];
  return <>{p.poly([l, u], [r, u], [r, o], [l, o])}{p.seg('a', [l, u], [r, u])}{p.seg('b', [r, u], [r, o])}{inside && p.put(inside, M)}</>;
};
const sphere = (p: Pen) => <>{circle(23)}<path class="dash" d="M27 28A23 6 0 0 1 73 28" /><path d="M27 28A23 6 0 0 0 73 28" />{p.seg('r', M, [73, 28], [60, 60])}</>;

const SKETCHES: Record<Sketched, (p: Pen, v: Known) => JSX.Element> = {
  circle: (p) => <>{circle(23)}{p.seg('r', M, [73, 28], [60, 60])}{p.put('A', [42, 36])}</>,
  circumference: (p) => <><circle class={p.hot('U')} cx={50} cy={28} r={23} />{p.put('U', polar(M, 30, 0.75))}{p.seg('r', M, [73, 28], [60, 60])}</>,
  sector: (p, v) => <>{circle(23, true)}{p.arc(M, 23, 0, v.alpha! % (2 * Math.PI))}<path d={`M${M}L${polar(M, 23, v.alpha!)}`} />{p.seg('r', M, [73, 28], [60, 0])}{p.corner('alpha', M, 0, Math.min(v.alpha!, 6.2))}{p.put('A', polar(M, 30, v.alpha! / 2))}</>,
  arc: (p, v) => <>{circle(23, true)}{p.arc(M, 23, 0, v.alpha! % (2 * Math.PI), 'b')}<path d={`M${M}L${polar(M, 23, v.alpha!)}`} />{p.seg('r', M, [73, 28], [60, 0])}{p.corner('alpha', M, 0, Math.min(v.alpha!, 6.2))}{p.put('b', polar(M, 30, v.alpha! / 2))}</>,
  ring: (p, v) => { const r = 24 * Math.max(0.15, Math.min(0.93, v.r! / v.R!)); return <>{circle(24)}{circle(r)}{p.mark('R', M, polar(M, 24, 0.5), polar(M, 30, 0.5))}{p.seg('r', M, polar(M, r, Math.PI), [40, 0])}</>; },
  ellipse: (p, v) => { const [w, h] = box(v.a!, v.b!, 72, 40); return <><ellipse cx={50} cy={28} rx={w / 2} ry={h / 2} />{p.seg('a', M, [50 + w / 2, 28], [60, 0])}{p.seg('b', M, [50, 28 - h / 2], [70, 28])}</>; },
  rectangle: (p, v) => rect(p, v, 'A'),
  perimeter: (p, v) => rect(p, v),
  trianglearea: (p, v) => { const [w, h] = box(v.g!, v.h!, 70, 38); const [l, u] = [50 - w / 2, 28 + h / 2]; const top: P = [l + w * 0.38, u - h]; return <>{p.poly([l, u], [l + w, u], top)}{p.seg('g', [l, u], [l + w, u])}{p.seg('h', [top[0], u], top, [l + w, 28], true)}{p.put('A', [l + w * 0.55, u - h * 0.25])}</>; },
  trapezoid: (p, v) => {
    const wide = Math.max(v.a!, v.c!);
    const [w, h] = box(wide, v.h!, 66, 34);
    const [a, c] = [v.a! / wide * w, v.c! / wide * w];
    const [u, o] = [28 + h / 2, 28 - h / 2];
    return <>{p.poly([50 - a / 2, u], [50 + a / 2, u], [50 + c / 2, o], [50 - c / 2, o])}{p.seg('a', [50 - a / 2, u], [50 + a / 2, u])}{p.seg('c', [50 - c / 2, o], [50 + c / 2, o])}{p.seg('h', [50, u], [50, o], [40, 28], true)}</>;
  },
  polygon: (p, v) => {
    const n = Math.max(3, Math.min(40, Math.round(v.n!)));
    const pts = Array.from({ length: n }, (_, i) => polar(M, 23, -Math.PI / 2 + (2 * i - 1) * Math.PI / n));
    return <>{p.poly(...pts)}{p.seg('s', pts[0]!, pts[1]!)}{p.put('A', M)}</>;
  },
  cube: (p) => solid(p, 1, 1, 1, ['a', 'a', 'a']),
  cuboid: (p, v) => solid(p, v.a!, v.b!, v.c!, ['a', 'b', 'c']),
  cuboidsurface: (p, v) => solid(p, v.a!, v.b!, v.c!, ['a', 'b', 'c']),
  diagonal: (p, v) => solid(p, v.a!, v.b!, v.c!, ['a', 'b', 'c'], true),
  cylinder: (p, v) => round(p, v.r!, v.h!, false),
  cylindersurface: (p, v) => round(p, v.r!, v.h!, false),
  cone: (p, v) => round(p, v.r!, v.h!, true),
  conesurface: (p, v) => round(p, v.r!, v.h!, true),
  sphere, spheresurface: sphere,
  pyramid: (p, v) => {
    const [w, h] = box(v.a!, v.h!, 50, 32);
    const [l, u, d] = [50 - w * 0.68, 31 + h / 2, w * 0.36];
    const e = d * 0.5;
    const [A, B, C, D]: P[] = [[l, u], [l + w, u], [l + w + d, u - e], [l + d, u - e]] as [P, P, P, P];
    const foot: P = [l + (w + d) / 2, u - e / 2];
    const top: P = [foot[0], foot[1] - h];
    return <><path class="dash" d={`M${A}L${D}L${C}M${D}L${top}`} /><path d={`M${A}L${B}L${C}L${top}L${A}M${B}L${top}`} />{p.seg('a', A!, B!)}{p.seg('h', foot, top, [70, 28], true)}</>;
  },
  torus: (p, v) => { const k = Math.min(0.85, Math.max(0.12, v.r! / v.R!)); const R = 24 / (1 + k); return <>{circle(24)}{circle(R * (1 - k))}{circle(R, true)}{p.mark('R', M, polar(M, R, Math.PI), [50, 23])}{p.mark('r', polar(M, R, 0), [74, 28], [80, 28])}</>; },
  pythagoras: (p, v) => right(p, v.a!, v.b!, ['a', 'b', 'c']),
  sine: (p, v) => triangle(p, Math.sin(v.alpha!), Math.sin(v.beta!), Math.sin(v.alpha! + v.beta!), ['a', 'b', 'alpha', 'beta']),
  cosine: (p, v) => triangle(p, v.a!, v.b!, v.c!, ['a', 'b', 'c', 'gamma']),
  heron: (p, v) => triangle(p, v.a!, v.b!, v.c!, ['a', 'b', 'c', 'A']),
  sas: (p, v) => triangle(p, v.a!, v.b!, Math.sqrt(v.a! ** 2 + v.b! ** 2 - 2 * v.a! * v.b! * Math.cos(v.gamma!)), ['a', 'b', 'gamma']),
  anglesum: (p, v) => triangle(p, Math.sin(v.alpha!), Math.sin(v.beta!), Math.sin(v.gamma!), ['alpha', 'beta', 'gamma']),
  rightsin: (p, v) => right(p, v.G!, Math.sqrt(v.H! ** 2 - v.G! ** 2), ['G', '', 'H'], 'alpha'),
  rightcos: (p, v) => right(p, Math.sqrt(v.H! ** 2 - v.A! ** 2), v.A!, ['', 'A', 'H'], 'alpha'),
  righttan: (p, v) => right(p, v.G!, v.A!, ['G', 'A', ''], 'alpha'),
};
const Sketch = ({ f, v, find }: { f: Formula; v: Known; find: string | undefined }) => <svg class="f-sketch" viewBox="0 0 100 56" aria-hidden="true">{SKETCHES[f.id as Sketched](pen(find), v)}</svg>;
