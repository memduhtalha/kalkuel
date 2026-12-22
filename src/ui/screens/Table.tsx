import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import type { CalcError } from '../../core/ast';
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
import { Field, localize, Num, plain, short } from './parts';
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
/** Wo der Cursor ist: Nummer der Funktion, beim Schritt oder in den Werten. */
const place = signal<number | 'step' | 'body'>('body');

type F = (x: number) => number;
const tell = (e: CalcError) => t(e.message, e.args);
/** Rechte Seite einer Funktion als rechenbare Funktion, als Meldung oder null, wenn das Feld leer ist. */
function compile(latex: string): F | CalcError | null {
  if (!latex.trim()) return null;
  // „y = …“ und „f(x) = …“ sind wie im Graph erlaubt.
  const r = parse(readLatex(latex.includes('=') ? latex.slice(latex.lastIndexOf('=') + 1) : latex));
  if (!r.ok) return r.error;
  const [e, a] = [env.value, angle.value];
  const f = (x: number) => evalFast(r.value, e, a, { x });
  if ([-7.3, -0.6, 0.4, 0.9, 1.7, 25.3, 1000.7].some((x) => Number.isFinite(f(x)))) return f;
  const tree = JSON.stringify(r.value);
  if (/"t":"(int|diff|sum|prod|lim)"/.test(tree)) return { kind: 'math', message: 'Integrale, Ableitungen, Summen und Grenzwerte kann die Tabelle nicht rechnen.' };
  return /"t":"sym","n":"[a-wyz]"/.test(tree) ? { kind: 'math', message: 'Nutze x als Variable.' } : f;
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

const body = () => document.querySelector<HTMLInputElement>('.table .now input');
const toBody = () => { const el = body(); el?.focus({ preventScroll: true }); el?.select(); };
function toFunction(i: number): void {
  const f = document.querySelectorAll('.table .fn math-field')[i];
  if (f) focusNow(f as Parameters<typeof focusNow>[0]);
}
const toStep = () => { const el = document.querySelector<HTMLInputElement>('.table .step input'); el?.focus(); el?.select(); };
const inHead = () => place.value !== 'body';

export function Table() {
  const [sheetBox, size] = useSize<HTMLDivElement>();
  const { start, step, n: saved = 0 } = setup.value;
  const slots = Math.max(2, Math.min(4, functions.value.length));
  const compiled = useMemo(() => LETTERS.slice(0, slots).map((_, i) => compile(functions.value[i] ?? '')), [functions.value, env.value, angle.value]);
  const columns = compiled.flatMap((f, i) => (typeof f === 'function' ? [{ f, i }] : []));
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
  const above = Math.max(1, Math.floor((size.h / (1.85 * size.em) - 1) / 2));
  const lines = Array.from({ length: 2 * above + 1 }, (_, k) => k - above);
  const chars = (size.w - 7.4 * size.em) / Math.max(1, columns.length) / (0.56 * size.em) - 2;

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
      up: () => (inHead() ? false : live.current.go(-1)), down: () => (inHead() ? toBody() : live.current.go(1)), left: sideways(-1), right: sideways(1), ok: enter(true), equals: enter(false),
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
    const free = Array.from({ length: slots }, (_, i) => i).find((i) => !(functions.value[i] ?? '').trim()) ?? slots;
    if (free > 3) return say(t('Mehr als vier Funktionen gehen nicht'));
    if (free >= functions.value.length) setFunction(free, '');
    later(() => toFunction(free));
  };
  const remove = () => {
    const i = place.value;
    if (typeof i !== 'number') return;
    if (functions.value.length > 2) functions.value = functions.value.filter((_, k) => k !== i);
    else setFunction(i, '');
    later(() => toFunction(Math.min(i, functions.value.length - 1)));
  };
  const scale = (f: number) => () => { commit(); setup.value = rescale({ start: own?.ok ? draft.value ?? String(origin) : start, step, n }, f, x, width); };

  const none = !columns.length;
  const empty = !compiled.some(Boolean);
  useSoft(inHead() ? [
    { label: t('Werte'), act: toBody, off: none },
    empty ? { label: t('Beispiel'), act: () => { setFunction(0, 'x^2-2x'); later(toBody); } } : { label: t('+ Funkt.'), act: add },
    { label: t('Entfernen'), act: remove, off: typeof place.value !== 'number' || !(functions.value[place.value] ?? '').trim() },
    { label: t('Zeichnen'), act: () => { mode.value = 'graph'; }, off: none },
    { label: t('Für Excel'), act: () => copy(true), off: none }, { label: t('Als CSV'), act: () => copy(false), off: none },
  ] : [
    { label: t('Einsetzen'), act: () => valueToCalc(value()) }, { label: t('Funktion'), act: () => toFunction(Math.max(0, col)) },
    { label: t('Start'), act: () => { draft.value = null; put({ n: 0 }); toBody(); }, off: n === 0 && draft.value === null }, { label: t('Schritt'), act: toStep },
    { label: t('Feiner'), act: scale(0.5) }, { label: t('Gröber'), act: scale(2) },
  ]);

  const problem = own && !own.ok ? own.error : !by.ok ? by.error : !from.ok ? from.error : null;
  return (
    <div class="view table">
      <div class="heads">
        <label class="step" onFocusIn={() => { place.value = 'step'; }}><span>x +</span><Field value={localize(step)} label={t('Schritt')} number={false} bad={!by.ok || !by.value} onInput={(v) => put({ step: v })} /></label>
        {LETTERS.slice(0, slots).map((l, i) => (
          <div class="fn" key={l} style={{ '--fn': `var(--plot${i + 1})` }} onFocusIn={() => { place.value = i; }}>
            <b>{l}</b><MathInput value={functions.value[i] ?? ''} label={t('Funktion {name}', { name: l })} hint={i === 0 || !empty ? t('Term mit x') : undefined} onInput={(v) => setFunction(i, v)} />
          </div>
        ))}
      </div>
      <div role="status">
        {compiled.map((f, i) => f && typeof f !== 'function' && <p class="error" key={i}>{LETTERS[i]}(x): {tell(f)}</p>)}
        {problem && <p class="error">{problem.kind === 'empty' ? t('Hier fehlt eine Zahl.') : tell(problem)}</p>}
        {by.ok && !by.value && <p class="error">{t('Der Schritt darf nicht 0 sein.')}</p>}
      </div>
      <div class="values" ref={sheetBox} role="grid" aria-label={t('Wertetabelle')} onWheel={(e) => go(e.deltaY > 0 ? 1 : -1)}>
        {none ? <p class="empty">{empty ? t('Gib oben eine Funktion ein, dann stehen hier ihre Werte.') : ''}</p> : lines.map((d) => {
          const v = xAt(origin, width, n + d);
          return (
            <div key={d} role="row" class={`v-row${d ? '' : ' now'}${(n + d) % 5 ? '' : ' fifth'}`} aria-selected={!d} style={{ '--far': Math.abs(d) / above }} onPointerDown={(e) => { if (!d) return; e.preventDefault(); toBody(); go(d); }}>
              <span role="gridcell" class={`x${!d && col < 0 ? ' at' : ''}`}>{d ? <Num v={fitDigits(v, 11)} />
                : <input type="text" spellcheck={false} autocomplete="off" data-decimal={numberFormat.value.decimal} aria-label={t('Eigener x-Wert')} aria-invalid={own && !own.ok ? true : undefined} value={draft.value ?? localize(plain(x))}
                  onFocus={(e) => { place.value = 'body'; e.currentTarget.select(); }} onInput={(e) => { draft.value = e.currentTarget.value; }} />}</span>
              {columns.map((c) => <span role="gridcell" key={c.i} class={!d && c.i === col ? 'at' : ''} onPointerDown={() => { column.value = c.i; }}>{(!d && own && !own.ok) ? '' : <Num v={fitDigits(sample(c.f, v), chars)} />}</span>)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
