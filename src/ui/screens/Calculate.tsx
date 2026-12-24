import { effect, signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { CalcError, Expr } from '../../core/ast';
import { type Angle, type Env, evalFast } from '../../core/fast';
import { approxLatex, type Approx, localLatex, NORMAL } from '../../core/format';
import { canonical, parse, isEquation, parseEquation } from '../../core/parse';
import type { Answer } from '../../engine/client';
import { message, t } from '../../i18n';
import { braced, type Dial, otherNumber, shiftPlace, shown, startDial, turn } from '../dial';
import { resetTyping } from '../field';
import { MathInput, readLatex } from '../MathInput';
import { Ruler } from '../Ruler';
import { useSoft } from '../soft';
import { angle, ans, busy, engine, engineState, entries, env, functions, mode, say, sheet, vars, type Entry } from '../state';
import { type Subject, subject } from '../subject';
import { getField, handler, onCommand, settled } from '../target';
import { plainText, Result, Tex } from '../Tex';
import './calculate.css';

const draft = signal('');
const preview = signal<Answer | null>(null);
const error = signal<CalcError | null>(null);
/** Mit ↑ ausgewählte Rechnung im Verlauf. */
const picked = signal<number | null>(null);
/** Drehmodus: eine Zahl der Rechnung wird mit ↑ und ↓ verstellt. `from` ist die Rechnung davor. */
const dial = signal<(Dial & { from: string }) | null>(null);

export function setDraft(latex: string): void {
  draft.value = latex;
  resetTyping();
  error.value = null;
  picked.value = null;
  dial.value = null;
  const f = getField();
  if (f) {
    f.setValue(localLatex(latex), { silenceNotifications: true });
    f.executeCommand('moveToMathfieldEnd');
    f.focus();
  }
}

/** Ergebnis als Formelbaum, damit Ans und Variablen exakt weiterrechnen. */
function toExpr(a: Answer, fallback: Expr): Expr {
  if (a.latex) {
    const r = parse(a.latex);
    if (r.ok) return r.value;
  }
  if (a.approx) {
    const r = parse(a.approx.map((v, i) => (i ? `(${number(v)})\\imaginaryI` : number(v))).join('+'));
    if (r.ok) return r.value;
  }
  return fallback;
}
const number = (v: string) => v.replace(/e([+-]?\d+)$/i, (_, e: string) => `\\cdot10^{${Number(e)}}`);

const fast = (e: Expr): Approx | null => {
  const v = evalFast(e, env.value, angle.value);
  return Number.isFinite(v) ? [String(v), '0'] : null;
};

/** Was vor dem exakten Kern fertig sein musste, mit allem, was damals galt. */
let rough: { id: number; expr: Expr; env: Env; angle: Angle }[] = [];
effect(() => { if (engineState.value === 'ready') void refine(); });
/** Ersetzt frühe Näherungen im Verlauf durch das exakte Ergebnis. */
async function refine(): Promise<void> {
  const todo = rough;
  rough = [];
  for (const r of todo) {
    const a = await engine.run<Answer>({ kind: 'calculate', expr: r.expr, env: r.env, angle: r.angle }, 8000);
    if (!a.ok) continue;
    if (entries.value.at(-1)?.id === r.id) ans.value = toExpr(a, r.expr);
    entries.value = entries.value.map((e) => (e.id === r.id ? { ...e, latex: a.latex, approx: a.approx, plusC: a.plusC, notes: a.notes } : e));
  }
}

export async function calculate(decimal = false): Promise<void> {
  if (busy.value) return;
  // MathLive verarbeitet Tastendrücke leicht verzögert; ein sofort folgendes Enter muss das letzte Zeichen noch sehen.
  await settled();
  const input = canonical(getField()?.value ?? draft.value);
  // Eine Gleichung hat kein Ergebnis, aber eine Antwort: Stimmt sie, immer, nie oder nur für bestimmte Werte?
  if (isEquation(input)) {
    const s = toSubject(input);
    if (s) return check(input, s);
  }
  const r = parse(readLatex(input));
  if (!r.ok) {
    if (r.error.kind !== 'empty') error.value = r.error;
    return;
  }
  const expr = r.value;
  const inner = expr.t === 'store' ? expr.x : expr;
  busy.value = true;
  const mode = angle.value;
  let a: Answer | { ok: false; error: CalcError };
  const quick = fast(inner);
  const early = engineState.value === 'loading' && !!quick;
  const before = env.value;
  if (engineState.value !== 'ready' && quick) a = { ok: true, latex: null, approx: quick, plusC: false, notes: ['Näherung, der exakte Kern lädt noch'] };
  else a = await engine.run<Answer>({ kind: 'calculate', expr: inner, env: env.value, angle: mode }, 30_000);
  busy.value = false;
  if (!a.ok) {
    // Die Näherung bleibt brauchbar, auch wenn der exakte Weg zu lange dauert.
    if (a.error.kind === 'timeout' && quick) a = { ok: true, latex: null, approx: quick, plusC: false, notes: ['Nur als Näherung'] };
    else {
      if (a.error.kind !== 'aborted') error.value = a.error;
      return;
    }
  }
  const value = toExpr(a, inner);
  if (expr.t === 'store') {
    vars.value = { ...vars.value, [expr.to]: { latex: a.latex ?? approxLatex(a.approx!, NORMAL), expr: value } };
    say(t('In {n} gespeichert', { n: expr.to }));
  }
  ans.value = value;
  const id = Date.now();
  if (early) rough.push({ id, expr: inner, env: before, angle: mode });
  const entry: Entry = { id, input, angle: mode, latex: a.latex, approx: a.approx, plusC: a.plusC, notes: a.notes, decimal, before: before.ans };
  entries.value = [...entries.value, entry];
  preview.value = null;
  if (draft.value === input) setDraft('');
}

/** Gleichung: Die Lösungen kommen in den Verlauf wie jedes andere Ergebnis. Mehr dazu zeigt der Einblick. */
async function check(input: string, s: Subject): Promise<void> {
  busy.value = true;
  const a = await engine.run<{ ok: true; title?: string; latex?: string }>({ kind: 'insight', what: 'check', expr: s.expr, sides: s.sides, env: s.env, angle: s.angle }, 20_000);
  busy.value = false;
  if (!a.ok) { if (a.error.kind !== 'aborted') error.value = a.error; return; }
  entries.value = [...entries.value, { id: Date.now(), input, angle: s.angle, latex: a.latex ?? null, approx: null, plusC: false, notes: [], decimal: false, before: s.env.ans, said: a.title ?? '' }];
  preview.value = null;
  if (draft.value === input) setDraft('');
}
/** Ergebnis einer Zeile: Zahl, Lösungen oder ein Urteil wie „Stimmt“. */
export const Outcome = ({ e }: { e: Entry }) => (e.said && !e.latex ? <span class="main said">{t(e.said)}</span> : <Result value={e} decimal={e.decimal} />);
/** Aus „x = 2; x = 3“ die erste Lösung. */
const firstSolution = (latex: string | null) => /^[a-zA-Z]\s*=\s*([^;]+)/.exec(latex ?? '')?.[1]?.trim() ?? '';

/** M+ und M−: letztes Ergebnis zum Speicher M dazuzählen oder abziehen. */
export async function memory(sign: 1 | -1): Promise<void> {
  if (!ans.value) return say(t('Es gibt noch kein Ergebnis'));
  if (busy.value) return;
  const last: Expr = sign > 0 ? ans.value : { t: 'neg', x: ans.value };
  const expr: Expr = { t: 'add', a: [vars.value.M?.expr ?? { t: 'num', v: '0' }, last] };
  busy.value = true;
  const a = await engine.run<Answer>({ kind: 'calculate', expr, env: env.value, angle: angle.value }, 30_000);
  busy.value = false;
  if (!a.ok) return say(message(a.error));
  vars.value = { ...vars.value, M: { latex: a.latex ?? approxLatex(a.approx!, NORMAL), expr: toExpr(a, expr) } };
  say(t('In {n} gespeichert', { n: 'M' }));
}

export function copy(e: Entry | undefined, form: 'latex' | 'text' = 'latex'): void {
  if (!e) return say(t('Es gibt noch kein Ergebnis'));
  const text = e.said && !e.latex ? t(e.said) : form === 'text' || !e.latex ? plainText(e) : localLatex(e.latex) + (e.plusC ? '+C' : '');
  void navigator.clipboard.writeText(text).then(() => say(t('Kopiert: {text}', { text: text.length > 34 ? `${text.slice(0, 32)}…` : text })), () => say(t('Kopieren ging nicht')));
}

export const useResult = (e: Entry) => insertLatex(e.said !== undefined ? firstSolution(e.latex) : e.id === entries.value.at(-1)?.id && (e.latex?.length ?? 99) > 14 ? '\\mathrm{Ans}' : e.latex ?? (e.approx ? approxLatex(e.approx, NORMAL) : ''));
function insertLatex(latex: string): void {
  const f = getField();
  if (!f || !latex) return;
  f.focus();
  const wrap = f.value !== '' && /[+-]/.test(latex.slice(1));
  const shown = localLatex(latex);
  f.insert(wrap ? `\\left(${shown}\\right)` : shown, { format: 'latex', selectionMode: 'after' });
}

const pickedEntry = () => entries.value.find((e) => e.id === picked.value);
/** ↑ und ↓ im Verlauf. Unter der letzten Rechnung geht es zurück ins Eingabefeld. */
function browse(step: 1 | -1): void | false {
  const list = entries.value;
  const at = list.findIndex((e) => e.id === picked.value);
  if (at < 0 && step > 0) return false;
  const next = at < 0 ? list.length - 1 : Math.max(0, at + step);
  picked.value = list[next]?.id ?? null;
}

/** Worum es im Lösungsweg und im Einblick geht: gewählte Rechnung, sonst die Eingabe, sonst die letzte Rechnung. */
export function toSubject(latex: string, before = ans.value): Subject | null {
  const base = { latex, env: { ...env.value, ans: before }, angle: angle.value };
  if (isEquation(latex)) {
    const r = parseEquation(readLatex(latex));
    return r.ok ? { ...base, sides: r.value, expr: { t: 'add', a: [r.value[0], { t: 'neg', x: r.value[1] }] } } : null;
  }
  const r = parse(readLatex(latex));
  return r.ok ? { ...base, expr: r.value.t === 'store' ? r.value.x : r.value } : null;
}
function explain(view: 'steps' | 'insight'): void {
  const e = pickedEntry() ?? (draft.value ? undefined : entries.value.at(-1));
  const s = e ? toSubject(e.input, e.before ?? ans.value) : toSubject(draft.value);
  if (!s) return say(draft.value ? t('Die Rechnung ist noch nicht vollständig') : t('Es gibt noch kein Ergebnis'));
  subject.value = e ? { ...s, angle: e.angle } : s;
  sheet.value = view;
}

function openDial(): void {
  if (dial.value) return closeDial(true);
  const from = braced((pickedEntry() ?? (draft.value ? undefined : entries.value.at(-1)))?.input ?? draft.value);
  const d = startDial(from);
  if (!d) return say(t('Hier gibt es keine Zahl zum Drehen'));
  if (draft.value !== from) setDraft(from);
  picked.value = null;
  dial.value = { ...d, from: draft.value };
}
function closeDial(keep: boolean): void {
  const d = dial.value;
  setDraft(keep || !d ? draft.value : d.from);
}
function spin(by: number): void {
  const d = dial.value;
  if (d) draft.value = turn(draft.value, d, by);
}
const move = (d: Dial) => { dial.value = { ...dial.value!, ...d }; };

/** Term mit x in den Graph legen: auf den ersten freien Platz, sonst auf den letzten. */
export function draw(latex: string): void {
  // Von einer Gleichung kommen beide Seiten in den Graph; die Schnittpunkte sind die Lösungen.
  if (isEquation(latex)) return latex.split('=').map((x) => x.trim()).filter((x) => x && x !== '0').forEach(draw);
  const all = [...functions.value];
  const free = all.findIndex((f) => !f.trim());
  if (all.includes(latex)) { /* steht schon dort */ } else if (free >= 0) all[free] = latex;
  else if (all.length < 4) all.push(latex);
  else all[3] = latex;
  functions.value = all;
  mode.value = 'graph';
}

/** Buchstaben, die es auf dem Gehäuse nicht gibt, erscheinen dann, wenn man sie braucht. */
function Letters({ input }: { input: string }) {
  const store = /\\to\s*(\\placeholder\{\})?$/.test(input);
  const letters = store ? [...'ABCDFGHMNTXYZ'] : /\\(sum|prod)_/.test(input) ? ['k', 'n'] : [];
  if (!letters.length) return null;
  return (
    <div class="letters">{store ? t('Speichern in') : t('Buchstabe')}
      {letters.map((l) => <button key={l} onPointerDown={(e) => e.preventDefault()} onClick={() => { getField()?.insert(l, { selectionMode: 'after' }); if (store) void calculate(); }}>{l}</button>)}
    </div>
  );
}

export function Calculate() {
  const list = useRef<HTMLDivElement>(null);
  const count = entries.value.length;
  const chosen = pickedEntry();
  const d = dial.value;
  useEffect(() => {
    const el = list.current!;
    const at = el.querySelector<HTMLElement>('[aria-selected=true]');
    if (at) at.scrollIntoView({ block: 'nearest' });
    else el.scrollTop = el.scrollHeight;
  }, [count, error.value, picked.value]);
  // Wächst das Eingabefeld, bleibt das letzte Ergebnis trotzdem zu sehen.
  useEffect(() => {
    const el = list.current!;
    const o = new ResizeObserver(() => { if (picked.value === null) el.scrollTop = el.scrollHeight; });
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const last = (): Entry | undefined => pickedEntry() ?? entries.value.at(-1);
  const swap = () => {
    const e = last();
    if (e) entries.value = entries.value.map((x) => (x === e ? { ...x, decimal: !x.decimal } : x));
  };
  useEffect(
    () =>
      onCommand({
        equals: () => void calculate(),
        decimalEquals: () => void calculate(true),
        clear: () => {
          if (busy.value) return engine.cancel();
          setDraft('');
        },
        decimal: swap,
        up: () => browse(-1),
        copy: () => copy(last()),
      }),
    [],
  );
  // Im Verlauf und beim Drehen gehören Steuerkreuz und OK nicht mehr dem Eingabefeld.
  useLayoutEffect(() => {
    if (!chosen) return;
    const edit = () => setDraft(chosen.input);
    const back = () => { picked.value = null; };
    return onCommand({ up: () => browse(-1), down: () => { if (entries.value.at(-1) === pickedEntry()) back(); else browse(1); }, left: back, right: () => explain('insight'), ok: edit, equals: edit, clear: back,
      back: () => { const rest = entries.value.filter((e) => e !== chosen); browse(-1); if (rest[0] && picked.value === chosen.id) picked.value = rest[0].id; entries.value = rest; } }, 1);
  }, [chosen]);
  useLayoutEffect(() => {
    if (!d) return;
    return onCommand({
      up: () => spin(1), down: () => spin(-1), left: () => move(shiftPlace(draft.value, dial.value!, 1)), right: () => move(shiftPlace(draft.value, dial.value!, -1)),
      ok: () => closeDial(true), clear: () => closeDial(false), back: () => closeDial(false), equals: () => { closeDial(true); void calculate(); },
    }, 1);
  }, [!d]);

  // Vorschau: erst der schnelle Näherungswert, dann das exakte Ergebnis.
  const input = draft.value;
  const ready = engineState.value;
  const environment = env.value;
  const turned = angle.value;
  useEffect(() => {
    const r = parse(readLatex(input));
    if (!r.ok) {
      preview.value = null;
      return;
    }
    const inner = r.value.t === 'store' ? r.value.x : r.value;
    const quick = fast(inner);
    preview.value = quick ? { ok: true, latex: null, approx: quick, plusC: false, notes: [] } : null;
    if (ready !== 'ready') return;
    const timer = setTimeout(async () => {
      const a = await engine.run<Answer>({ kind: 'calculate', expr: inner, env: environment, angle: turned }, 1500, 'preview');
      if (a.ok && draft.value === input) preview.value = a;
    }, 140);
    return () => clearTimeout(timer);
  }, [input, ready, environment, turned]);

  const graphable = /(^|[^\\a-zA-Z])x/.test((chosen?.input ?? draft.value) || (entries.value.at(-1)?.input ?? ''));
  useSoft(d ? [
    { label: t('Fertig'), act: () => closeDial(true) },
    { label: t('◂ Zahl'), act: () => move(otherNumber(draft.value, dial.value!, -1)) },
    { label: t('Zahl ▸'), act: () => move(otherNumber(draft.value, dial.value!, 1)) },
    { label: t('Abbrechen'), act: () => closeDial(false) },
  ] : chosen ? [
    { label: t('Einsetzen'), act: () => { picked.value = null; useResult(chosen); } },
    { label: t('Lösungsweg'), act: () => explain('steps') },
    { label: t('Kopieren'), act: () => copy(chosen) },
    { label: t('Einblick'), name: t('Mehr zum Ergebnis'), act: () => explain('insight'), more: true },
    { label: t('Drehen'), name: t('Zahl verstellen'), act: openDial, more: true },
    { label: t('Entfernen'), act: () => handler('back', 1)?.(), more: true },
  ] : [
    { label: t('Lösungsweg'), act: () => explain('steps'), off: !draft.value && !count },
    { label: t('Zeichnen'), act: () => draw(draft.value || entries.value.at(-1)!.input), off: !graphable },
    { label: t('Kopieren'), act: () => copy(last()), off: !count },
    { label: t('Einblick'), name: t('Mehr zum Ergebnis'), act: () => explain('insight'), off: !draft.value && !count, more: true },
    { label: t('Drehen'), name: t('Zahl verstellen'), act: openDial, off: !draft.value && !count, more: true },
    { label: t('Einheit'), name: t('Einheit einfügen'), act: () => { sheet.value = 'unitpicker'; }, more: true },
    { label: t('Variablen'), act: () => { sheet.value = 'vars'; }, more: true },
  ], d ? 1 : 0);

  const near = chosen ? chosen.approx : draft.value ? preview.value?.approx : entries.value.at(-1)?.approx;
  const point = near && Number(near[1]) === 0 ? Number(near[0]) : null;
  const first = Math.max(0, count - 60);
  return (
    <div class={`view calc${chosen ? ' browsing' : ''}`}>
      <div class="list" ref={list}>
        {entries.value.slice(first).map((e, i) => (
          <div class={`entry${i + first === count - 1 ? ' last' : ''}`} key={e.id} aria-selected={e === chosen} onClick={() => { picked.value = e === chosen ? null : e.id; }}>
            <span class="q"><Tex>{e.input}</Tex></span>
            <span class="r"><Outcome e={e} /></span>
            {e.notes.length > 0 && <small>{e.notes.map((n) => t(n)).join(' · ')}</small>}
          </div>
        ))}
      </div>
      <div class={`live${d ? ' dialing' : ''}`} onWheel={(e) => { if (dial.value) spin(e.deltaY < 0 ? 1 : -1); }}>
        {d && <Ruler value={point} />}
        {d && <div class="dial-view"><Tex>{shown(draft.value, d)}</Tex></div>}
        <MathInput value={draft.value} label={t('Rechnung')} focus
          onInput={(v) => { draft.value = v; error.value = null; picked.value = null; dial.value = null; }} />
        <Letters input={draft.value} />
        <div class={error.value ? 'a error' : 'a'} role="status">
          {error.value ? message(error.value) : busy.value ? <><i class="spin" />{t('Kalkül rechnet, AC bricht ab')}</> : preview.value && <Result value={preview.value} decimal={false} />}
        </div>
      </div>
    </div>
  );
}
