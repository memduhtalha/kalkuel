import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import type { CalcError, Expr } from '../../core/ast';
import { evalFast } from '../../core/fast';
import { numberFormat } from '../../core/format';
import { parse } from '../../core/parse';
import { MAX_ROWS, readValue, sample } from '../../core/values';
import { t } from '../../i18n';
import { focusNow, nextPlaceholder } from '../field';
import { MathInput, readLatex } from '../MathInput';
import { useSoft } from '../soft';
import { angle, env, functions, mode, persisted, say } from '../state';
import { editCommand, getField, onCommand, textField } from '../target';
import { Field, localize, Num, short } from './parts';
import { knob, knobs, letters } from './Graph';
import { useLanding, useSize, valueToCalc } from './Units';
import './table.css';

const LETTERS = ['f', 'g', 'h', 'k'];
/** Die Tabelle hat kein Ende: Zeile n steht bei start + n·step, n darf auch negativ sein. */
interface Setup { start: string; step: string; n: number }
const setup = persisted<Setup>('table', { start: '-5', step: '1', n: 0 });
const put = (p: Partial<Setup>) => (setup.value = { ...setup.value, ...p });
/** Gerade getipptes x in der Cursorzeile; null: die Zeile zeigt ihr eigenes x. */
const draft = signal<string | null>(null);
/** Spalte des Cursors: −1 ist x, sonst die Nummer der Funktion. */
const column = signal(0);
/** Wo der Cursor ist: Nummer der Funktion, bei Start oder Schritt oder in den Werten. */
const place = signal<number | 'start' | 'step' | 'body'>('body');

/** Zeilenhöhe und Schriftgröße der Werte in em, wie in table.css. */
const [ROW, BIG] = [2.2, 1.2];

type F = (x: number) => number;
const tell = (e: CalcError) => t(e.message, e.args);
/** Rechte Seite einer Funktion als rechenbare Funktion, als Meldung oder null, wenn das Feld leer ist. */
function compile(latex: string): F | CalcError | null {
  if (!latex.trim()) return null;
  // „y = …“ und „f(x) = …“ sind wie im Graph erlaubt.
  const r = parse(readLatex(latex.includes('=') ? latex.slice(latex.lastIndexOf('=') + 1) : latex));
  if (!r.ok) return r.error;
  // Andere Buchstaben haben die Werte, die im Graph an den Reglern eingestellt sind.
  const own = [...letters(r.value)];
  if (own.includes('y')) return { kind: 'math', message: 'Nutze x als Variable.' };
  const [a, set] = [angle.value, Object.fromEntries(own.map((n) => [n, knob(n).v]))];
  const e = { ...env.value, vars: { ...env.value.vars, ...Object.fromEntries(own.map((n) => [n, { t: 'sym', n } as Expr])) } };
  const f = (x: number) => evalFast(r.value, e, a, { ...set, x });
  if ([-7.3, -0.6, 0.4, 0.9, 1.7, 25.3, 1000.7].some((x) => Number.isFinite(f(x)))) return f;
  const tree = JSON.stringify(r.value);
  if (/"t":"(int|diff|sum|prod|lim)"/.test(tree)) return { kind: 'math', message: 'Integrale, Ableitungen, Summen und Grenzwerte kann die Tabelle nicht rechnen.' };
  return f;
}
const setFunction = (i: number, latex: string) => {
  const next = [...functions.value];
  while (next.length <= i) next.push('');
  next[i] = latex;
  functions.value = next;
};

/** x der Zeile n. Nie aufaddieren; eine kurze Dezimalzahl im Rahmen der Rundung ist gemeint: −0,3 + 3·0,1 ist genau 0. */
export function xAt(start: number, step: number, n: number): number {
  const raw = start + n * step;
  const size = Math.max(Math.abs(start), Math.abs(n * step));
  if (!size || !n) return raw || 0;
  const near = Number(raw.toFixed(Math.max(0, Math.min(100, 11 - Math.floor(Math.log10(size))))));
  return (Math.abs(near - raw) <= size * 1e-15 ? near : raw) || 0;
}
/** Schritt mal `by`, ohne dass sich das x unter dem Cursor bewegt. */
export function rescale(s: Setup, by: number, x: number, step: number): Setup {
  const n = s.n / by;
  const next = String(Number((step * by).toPrecision(12)));
  return Number.isInteger(n) ? { ...s, step: next, n } : { start: String(x), step: next, n: 0 };
}
/** Rundet auf so viele Ziffern, wie in eine Spalte mit `chars` Zeichen passen. */
export function fitDigits(v: number, chars: number): number {
  if (!v || !Number.isFinite(v)) return v;
  const e = Math.floor(Math.log10(Math.abs(v)));
  // Vorzeichen und Komma, dazu führende Nullen oder ·10⁻¹².
  const extra = 2 + (e >= 10 || e < -4 ? 4 : Math.max(0, -e));
  return Number(v.toPrecision(Math.max(e >= 0 && e < 10 ? Math.min(10, e + 1) : 2, Math.min(10, Math.floor(chars) - extra))));
}

/** Alle Ziffern, die sicher stimmen; das Rauschen dahinter (0,30000000000000004) fällt weg. */
const plain = (v: number) => localize(String(Number(v.toPrecision(15))));
/** x ungekürzt, solange es höchstens 15 Ziffern sind: 9999999998 und 9999999999 sollen verschieden aussehen. */
export const xDigits = (v: number): string => (v !== 0 && (Math.abs(v) < 1e-5 || Math.abs(v) >= 1e15) ? '' : plain(v).replace('-', '−'));
function XValue({ v, room }: { v: number; room: number }) {
  const text = xDigits(v);
  // Mit eigenem Zahlenformat gilt dieses, wenn dabei nichts verloren geht.
  if (!text || (numberFormat.value.mode !== 'norm' || numberFormat.value.group) && text.length <= 8) return <Num v={fitDigits(v, room)} />;
  return <span style={{ fontSize: text.length > room ? `${room / text.length}em` : undefined }}>{text}</span>;
}

const body = () => document.querySelector<HTMLInputElement>('.table .now input');
const toBody = () => { const el = body(); el?.focus({ preventScroll: true }); el?.select(); };
function toFunction(i: number, left = 30): void {
  place.value = i;
  const f = document.querySelector(`.table .fn[data-n="${i}"] math-field`);
  if (f) focusNow(f as Parameters<typeof focusNow>[0]);
  // Ein neues Feld nimmt den Fokus erst an, wenn es fertig aufgebaut ist.
  if (left > 0 && f?.isConnected && !f.contains(document.activeElement) && place.peek() === i) requestAnimationFrame(() => toFunction(i, left - 1));
}
const toRange = (which: 'start' | 'step') => () => { const el = document.querySelector<HTMLInputElement>(`.table .${which} input`); el?.focus(); el?.select(); };
const inHead = () => place.value !== 'body';

export function Table() {
  const [sheetBox, size] = useSize<HTMLDivElement>();
  const { start, step, n: saved = 0 } = setup.value;
  const compiled = useMemo(() => LETTERS.map((_, i) => compile(functions.value[i] ?? '')), [functions.value, env.value, angle.value, knobs.value]);
  const columns = compiled.flatMap((f, i) => (typeof f === 'function' ? [{ f, i }] : []));
  // Leere Spalten stehen nur da, solange man in ihnen schreibt.
  const filled = LETTERS.flatMap((_, i) => ((functions.value[i] ?? '').trim() || place.value === i ? [i] : []));
  const shownFns = filled.length ? filled : [0];
  const read = (s: string) => readValue(s, env.value, angle.value);
  const [from, by] = [read(start), read(step)];
  const own = draft.value === null ? null : read(draft.value);
  const width = by.ok && by.value ? by.value : 1;
  // Schon beim Tippen rückt das Blatt zum neuen x.
  const [origin, n] = own?.ok ? [own.value, 0] : [from.ok ? from.value : 0, saved];
  const x = xAt(origin, width, n);
  const col = column.value < 0 ? -1 : (columns.find((c) => c.i === column.value) ?? columns[0])?.i ?? -1;

  const commit = () => { if (own?.ok) put({ start: draft.value!, n: 0 }); draft.value = null; };
  const go = (d: number) => { if (own?.ok) put({ start: draft.value!, n: d }); else put({ n: saved + d }); draft.value = null; };
  const value = () => (col < 0 ? x : sample(columns.find((c) => c.i === col)!.f, x));
  const live = useRef({ commit, go, value, col, columns, own });
  live.current = { commit, go, value, col, columns, own };

  // Die Cursorzeile liegt fest in der Mitte, die Tabelle gleitet darunter durch.
  const above = Math.max(1, Math.floor((size.h / (ROW * size.em) - 1) / 2));
  const lines = Array.from({ length: 2 * above + 1 }, (_, k) => k - above);
  // Die x-Spalte wird so breit wie ihre längste Zahl; jede Zeile zeigt ihr ganzes x.
  const typed = draft.value ?? localize(plain(x));
  const room = shownFns.length > 2 ? 9 : 12;
  const xText = Math.max(typed.length, ...lines.map((d) => xDigits(xAt(origin, width, n + d)).length));
  const xChars = Math.max(8, Math.min(room, xText + 0.5));
  const xWidth = 0.56 * xChars + 0.3;
  const chars = (size.w - (BIG * xWidth + 1.8) * size.em) / Math.max(1, shownFns.length) / (0.56 * BIG * size.em) - 1.6;

  useLanding(() => (columns.length ? toBody() : toFunction(0)));
  // Nach jedem Schritt ersetzt die nächste Ziffer wieder das ganze x.
  useLayoutEffect(() => { if (draft.value === null && document.activeElement === body()) body()!.select(); }, [setup.value, draft.value]);
  useEffect(() => {
    draft.value = null;
    const sideways = (d: 1 | -1) => () => {
      if (inHead()) return false;
      const { col: at, columns: all } = live.current;
      const order = [-1, ...all.map((c) => c.i)];
      column.value = order[Math.max(0, Math.min(order.length - 1, order.indexOf(at) + d))]!;
    };
    const enter = (insert: boolean) => () => {
      const f = getField();
      if (!inHead()) {
        if (draft.value !== null) live.current.commit();
        else if (insert) valueToCalc(live.current.value());
        else toBody();
      } else if (textField() || !f || !nextPlaceholder(f)) toBody();
    };
    return onCommand({
      up: () => (inHead() ? false : live.current.go(-1)), down: () => (inHead() ? (body() ? toBody() : typeof place.value === 'string' && toFunction(0)) : live.current.go(1)), left: sideways(-1), right: sideways(1), ok: enter(true), equals: enter(false),
      clear: () => {
        if (!inHead()) { if (draft.value === null) put({ n: 0 }); draft.value = null; return; }
        if (textField()) return void editCommand('clear');
        const f = getField();
        if (!f) return;
        // Über das Feld selbst, damit ↶ den Term zurückholt.
        focusNow(f);
        f.executeCommand('selectAll');
        f.executeCommand('deleteBackward');
      },
    });
  }, []);

  /** Kopiert alles vom Start bis zum Cursor, mindestens die sichtbaren Zeilen. */
  const copy = (tab: boolean) => {
    const separator = tab ? '\t' : numberFormat.value.decimal === ',' ? ';' : ',';
    const first = Math.min(0, n - above);
    const xs = Array.from({ length: Math.min(MAX_ROWS, Math.max(0, n + above) - first + 1) }, (_, k) => xAt(origin, width, first + k));
    const text = [['x', ...columns.map((c) => `${LETTERS[c.i]}(x)`)], ...xs.map((v) => [v, ...columns.map((c) => sample(c.f, v))].map((y) => (Number.isNaN(y) ? '' : plain(y))))];
    void navigator.clipboard.writeText(text.map((l) => l.join(separator)).join('\r\n')).then(() => say(t('{n} Zeilen kopiert, x = {a} bis {b}', { n: xs.length, a: short(xs[0]!), b: short(xs.at(-1)!) })), () => say(t('Kopieren ging nicht')));
  };
  const later = (f: () => void) => requestAnimationFrame(() => requestAnimationFrame(f));
  const add = () => {
    const free = LETTERS.findIndex((_, i) => !(functions.value[i] ?? '').trim());
    if (free < 0) return say(t('Mehr als vier Funktionen gehen nicht'));
    place.value = free;
    later(() => toFunction(free));
  };
  const remove = (i: number) => {
    functions.value = functions.value.length > 1 ? functions.value.filter((_, k) => k !== i) : [''];
    later(() => (functions.value.some((f) => f.trim()) ? toBody() : toFunction(0)));
  };
  const scale = (f: number) => () => { commit(); setup.value = rescale({ start: own?.ok ? draft.value ?? String(origin) : start, step, n }, f, x, width); };

  const none = !columns.length;
  const empty = !compiled.some(Boolean);
  const head = inHead();
  const at = typeof place.value === 'number' && (functions.value[place.value] ?? '').trim() ? place.value : null;
  // F1 wechselt zwischen Funktion und Werten, der Rest liegt immer gleich.
  useSoft([
    empty ? { label: t('Beispiel'), act: () => { setFunction(0, 'x^2-2x'); later(toBody); } }
      : head ? { label: t('Werte'), act: toBody, off: none } : { label: t('Funktion'), act: () => toFunction(Math.max(0, col)) },
    { label: t('Start'), act: toRange('start'), on: place.value === 'start', off: none }, { label: t('Schritt'), act: toRange('step'), on: place.value === 'step', off: none },
    { label: t('Weitere'), name: t('Weitere Funktion'), act: add, off: empty || filled.length > 3, more: true },
    { label: t('Entfernen'), name: t('Funktion {n} löschen', { n: LETTERS[at ?? 0]! }), act: () => remove(at!), off: at === null, more: true },
    { label: t('Zeichnen'), name: t('Als Graph zeichnen'), act: () => { mode.value = 'graph'; }, off: none, more: true },
    { label: t('Schritt halbieren'), act: scale(0.5), off: head || none, more: true }, { label: t('Schritt verdoppeln'), act: scale(2), off: head || none, more: true },
    { label: t('Einsetzen'), name: t('Mit diesem Wert rechnen'), act: () => valueToCalc(value()), off: head || none, more: true },
    { label: t('Für Excel kopieren'), act: () => copy(true), off: none, more: true }, { label: t('Als CSV kopieren'), act: () => copy(false), off: none, more: true },
  ]);

  const problem = own && !own.ok ? own.error : !by.ok ? by.error : !from.ok ? from.error : null;
  return (
    <div class="view table" style={{ '--x': `${xWidth}em` }}>
      <div class="range">
        <label class="start" onFocusIn={() => { place.value = 'start'; }}><span>{t('Start')}</span><Field value={localize(start)} label={t('Start')} number={false} bad={!from.ok} onInput={(v) => put({ start: v, n: 0 })} /></label>
        <label class="step" onFocusIn={() => { place.value = 'step'; }}><span>{t('Schritt')}</span><Field value={localize(step)} label={t('Schritt')} number={false} bad={!by.ok || !by.value} onInput={(v) => put({ step: v })} /></label>
      </div>
      <div class="heads">
        <b class="x">x</b>
        {shownFns.map((i) => (
          <div class="fn" key={i} data-n={i} style={{ '--fn': `var(--plot${i + 1})` }} onFocusIn={() => { place.value = i; }}>
            {shownFns.length > 1 && <b>{LETTERS[i]}</b>}<MathInput value={functions.value[i] ?? ''} label={t('Funktion {name}', { name: LETTERS[i]! })} hint={t('Term mit x')} onInput={(v) => setFunction(i, v)} />
          </div>
        ))}
      </div>
      <div role="status">
        {compiled.map((f, i) => f && typeof f !== 'function' && <p class="error" key={i}>{LETTERS[i]}(x): {tell(f)}</p>)}
        {problem && <p class="error">{problem.kind === 'empty' ? t('Hier fehlt eine Zahl.') : tell(problem)}</p>}
        {by.ok && !by.value && <p class="error">{t('Der Schritt darf nicht 0 sein.')}</p>}
      </div>
      <div class="values" ref={sheetBox} role="grid" aria-label={t('Wertetabelle')} onWheel={(e) => go(e.deltaY > 0 ? 1 : -1)}>
        {!none && lines.map((d) => {
          const v = xAt(origin, width, n + d);
          return (
            <div key={d} role="row" class={`v-row${d ? '' : ' now'}`} aria-selected={!d} onPointerDown={(e) => { if (!d) return; e.preventDefault(); toBody(); go(d); }}>
              <span role="gridcell" class={`x${!d && col < 0 ? ' at' : ''}`}>{d ? <XValue v={v} room={xChars} />
                : <input type="text" spellcheck={false} autocomplete="off" data-decimal={numberFormat.value.decimal} aria-label={t('Eigener x-Wert')} aria-invalid={own && !own.ok ? true : undefined} value={typed} style={{ fontSize: typed.length > xChars ? `${xChars / typed.length}em` : undefined }}
                  onFocus={(e) => { place.value = 'body'; e.currentTarget.select(); }} onInput={(e) => { draft.value = e.currentTarget.value; }} />}</span>
              {shownFns.map((i) => { const c = columns.find((k) => k.i === i); return <span role="gridcell" key={i} class={!d && i === col ? 'at' : ''} onPointerDown={() => { if (c) column.value = i; }}>{!c || (!d && own && !own.ok) ? '' : <Num v={fitDigits(sample(c.f, v), chars)} />}</span>; })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
