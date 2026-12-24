import { effect, signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { CalcError, Expr } from '../../core/ast';
import { type Angle, type Env, evalFast } from '../../core/fast';
import { shortest, nudgeGoal, solveFor } from '../../core/backwards';
import { approxLatex, type Approx, approxText, localLatex, NORMAL, numberFormat } from '../../core/format';
import { compare, hints } from '../../core/hints';
import { canonical, parse, isEquation, parseEquation } from '../../core/parse';
import { fromText } from '../../core/paste';
import { hasUnits } from '../../core/quantity';
import type { Answer } from '../../engine/client';
import { message, t } from '../../i18n';
import { braced, type Dial, numbers, otherNumber, replaceNumber, shiftPlace, shown, startDial, turn } from '../dial';
import { resetTyping } from '../field';
import { fit } from '../shrink';
import { Hints } from '../Hints';
import { MathInput, readLatex } from '../MathInput';
import { present, readable } from '../result';
import { Ruler } from '../Ruler';
import { useSoft } from '../soft';
import { angle, ans, busy, engine, engineState, entries, env, equation, form, fresh, functions, mode, running, say, sheet, vars, type Entry } from '../state';
import { type Subject, subject } from '../subject';
import { capture, getField, handler, insert, onCommand, settled, textField, typedAt } from '../target';
import { plainText, Result, Tex } from '../Tex';
import { arrive } from './Graph';
import { autoSolve } from './Solve';
import './calculate.css';

const draft = signal('');
const preview = signal<Answer | null>(null);
const error = signal<CalcError | null>(null);
/** Mit ↑ ausgewählte Rechnung im Verlauf. */
const picked = signal<number | null>(null);
/** Drehmodus: eine Zahl der Rechnung wird mit ↑ und ↓ verstellt. `from` ist die Rechnung davor. */
const dial = signal<(Dial & { from: string }) | null>(null);
/** Rückwärts: Das Ergebnis wird gedreht oder getippt, die gewählte Zahl folgt. `typed` ist gerade getippter Text. */
const goal = signal<{ value: number; place: number; typed: string } | null>(null);
const DOT = (n: number | string) => String(n).replace('.', '{,}');
const plain = (n: number) => n.toFixed(12).replace(/\.?0+$/, '');
const valueOf = (latex: string) => { const r = parse(readLatex(latex)); return r.ok ? evalFast(r.value, env.value, angle.value) : NaN; };
function toggleGoal(): void {
  if (goal.value) { goal.value = null; return; }
  const v = valueOf(draft.value);
  if (!Number.isFinite(v)) return say(t('Rückwärts geht hier nicht'));
  goal.value = { value: Number(v.toPrecision(10)), place: Math.abs(v) >= 10 ? 0 : -1, typed: '' };
}
function aim(value: number, more: Partial<{ place: number; typed: string }> = {}): void {
  const d = dial.value;
  const g = goal.value;
  if (!d || !g) return;
  const now = numbers(draft.value)[d.index];
  if (!now) return;
  const f = (n: number) => valueOf(replaceNumber(draft.value, d.index, DOT(plain(n))));
  const start = Number(now.text.replace('{,}', '.'));
  const n = solveFor(f, start, value);
  if (n === null) { if (more.typed === undefined) say(t('Weiter geht es nicht')); else goal.value = { ...g, ...more, value }; return; }
  draft.value = replaceNumber(draft.value, d.index, DOT(plain(shortest(f, n, value, 0.005 * 10 ** Math.min(0, more.place ?? g.place)))));
  goal.value = { ...g, typed: '', ...more, value };
}
/** Ziffern beim Drehen des Ergebnisses sind das Ziel. */
function typeGoal(c: string): boolean {
  const g = goal.value;
  if (!g) return false;
  const typed = c === 'back' ? g.typed.slice(0, -1) : c === '-' ? (g.typed.startsWith('-') ? g.typed.slice(1) : `-${g.typed}`) : /[.,]/.test(c) ? (g.typed.includes('.') ? g.typed : `${g.typed || '0'}.`) : /^\d$/.test(c) ? g.typed + c : null;
  if (typed === null || typed.length > 14) return typed !== null;
  const value = Number(typed);
  if (typed === '' || typed === '-' || !Number.isFinite(value)) goal.value = { ...g, typed };
  else aim(value, { typed, place: 0 - (typed.split('.')[1]?.length ?? 0) });
  return true;
}

export function setDraft(latex: string): void {
  draft.value = latex;
  resetTyping();
  error.value = null;
  picked.value = null;
  dial.value = null;
  goal.value = null;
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

/** Rechnungen laufen nacheinander, damit Ans in der nächsten Zeile immer das Ergebnis der Zeile davor ist. */
let queue: Promise<unknown> = Promise.resolve();
/** Zählt Abbrüche; was davor eingereiht wurde, wird nicht mehr gerechnet. */
let round = 0;
const enqueue = (input: string, work: () => Promise<CalcError | null>) => {
  const mine = round;
  running.value = [...running.value, input];
  busy.value = true;
  // Die Zeile ist fertig: Wer sofort weitertippt, schreibt schon in die nächste.
  setDraft('');
  fresh.value = true;
  queue = queue.then(async () => {
    const failed = mine === round ? await work() : null;
    const skipped = mine !== round;
    running.value = running.value.slice(1);
    busy.value = running.value.length > 0;
    if (!failed && !skipped) return;
    fresh.value = false;
    if (failed && failed.kind !== 'aborted') round++;
    // Die Rechnung kommt zum Verbessern zurück, außer es steht schon etwas Neues da.
    if (!draft.value && !running.value.length) setDraft(input);
    if (failed && failed.kind !== 'aborted') error.value = failed;
  }).catch((e) => { console.error(e); });
  return queue;
};
export function cancel(): void { round++; engine.cancel(); }

/** Kommazahlen und Prozente bleiben Kommazahlen, Brüche bleiben Brüche. */
const asDecimal = (input: string, latex: string | null): boolean => {
  // Riesige Nenner stehen von selbst als Dezimalzahl da, dort tauscht `decimal` andersherum.
  if (latex && /^-? ?\\frac\{\d+\}\{\d{7,}\}$/.test(latex)) return form.value === 'exact';
  if (form.value !== 'auto') return form.value === 'decimal';
  return /\{,\}|\\%/.test(input) || (/Ans/.test(input) && !!entries.value.at(-1)?.decimal);
};

export async function calculate(): Promise<void> {
  // MathLive verarbeitet Tastendrücke leicht verzögert; ein sofort folgendes Enter muss das letzte Zeichen noch sehen.
  if (performance.now() - typedAt.value < 40) await settled();
  let input = canonical(getField()?.value ?? draft.value);
  // „5 → a“ meint die Variable A, wenn a keine Einheit ist.
  const loud = input.replace(/(\\to\s*)([a-z])$/, (_, to: string, l: string) => to + l.toUpperCase());
  if (loud !== input && !parse(readLatex(input)).ok) input = loud;
  // Eine Gleichung hat kein Ergebnis, aber eine Antwort: Stimmt sie, immer, nie oder nur für bestimmte Werte?
  if (isEquation(input) && toSubject(input)) return void enqueue(input, () => check(input));
  const source = readLatex(input);
  const r = parse(source);
  if (!r.ok) {
    if (r.error.kind !== 'empty') error.value = r.error;
    return;
  }
  void enqueue(input, () => evaluate(input, source, r.value));
}

/** Großbuchstaben, die nach → auch eine Einheit sein können: 1 kWh → J. */
const BOTH = /^[JNWVACFKTH]$/;
async function evaluate(input: string, source: string, expr: Expr): Promise<CalcError | null> {
  if (expr.t === 'store' && BOTH.test(expr.to) && hasUnits(expr.x, env.value)) {
    // Passt die Einheit zur linken Seite, ist Umrechnen gemeint, sonst die Variable.
    const as = (s: string) => s.replace(/(\\to\s*)([A-Z])\s*$/, '$1\\mathrm{$2}');
    const r = parse(as(source));
    if (r.ok && r.value.t === 'to' && (await engine.run<Answer>({ kind: 'calculate', expr: r.value, env: env.value, angle: angle.value }, 30_000)).ok) return evaluate(as(input), as(source), r.value);
  }
  const inner = expr.t === 'store' ? expr.x : expr;
  const mode = angle.value;
  let a: Answer | { ok: false; error: CalcError };
  const quick = fast(inner);
  const early = engineState.value === 'loading' && !!quick;
  const before = env.value;
  if (engineState.value !== 'ready' && quick) a = { ok: true, latex: null, approx: quick, plusC: false, notes: ['Näherung, der exakte Kern lädt noch'] };
  else a = await engine.run<Answer>({ kind: 'calculate', expr: inner, env: before, angle: mode }, 30_000);
  if (!a.ok) {
    // Die Näherung bleibt brauchbar, auch wenn der exakte Weg zu lange dauert.
    if (a.error.kind === 'timeout' && quick) a = { ok: true, latex: null, approx: quick, plusC: false, notes: ['Nur als Näherung'] };
    else return a.error;
  }
  const value = toExpr(a, inner);
  if (expr.t === 'store') {
    vars.value = { ...vars.value, [expr.to]: { latex: a.latex ?? approxLatex(a.approx!, NORMAL), expr: value } };
    say(t('In {n} gespeichert', { n: expr.to }));
  }
  ans.value = value;
  const id = nextId();
  if (early) rough.push({ id, expr: inner, env: before, angle: mode });
  const found = hints(expr, source, before, mode);
  entries.value = [...entries.value, { id, input, angle: mode, latex: a.latex, approx: a.approx, plusC: a.plusC, notes: a.notes, decimal: asDecimal(input, a.latex), before: before.ans, ...(found.length && { hints: found }) }];
  return null;
}
const nextId = () => Math.max(Date.now(), (entries.value.at(-1)?.id ?? 0) + 1);

/** Wer nach dem Winkelhinweis umschaltet, meint die letzte Rechnung: Sie wird neu gerechnet. */
export function againIn(now: Angle): void {
  const e = entries.value.at(-1);
  if (!e || draft.value || busy.value || !e.hints?.some((h) => h.t === 'angle' && h.angle === now)) return;
  const source = readLatex(e.input);
  const r = parse(source);
  if (!r.ok) return;
  entries.value = entries.value.slice(0, -1);
  ans.value = e.before ?? null;
  void enqueue(e.input, () => evaluate(e.input, source, r.value));
}

/** Gleichung: Die Lösungen kommen in den Verlauf wie jedes andere Ergebnis. Mehr dazu zeigt der Einblick. */
async function check(input: string): Promise<CalcError | null> {
  const s = toSubject(input)!;
  const a = await engine.run<{ ok: true; title?: string; latex?: string }>({ kind: 'insight', what: 'check', expr: s.expr, sides: s.sides, env: s.env, angle: s.angle }, 20_000);
  if (!a.ok) return a.error;
  entries.value = [...entries.value, { id: nextId(), input, angle: s.angle, latex: a.latex ?? null, approx: null, plusC: false, notes: [], decimal: false, before: s.env.ans, said: a.title ?? '' }];
  return null;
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

/** Kopiert, was groß dasteht: 15,75 oder 63/4. LaTeX gibt es auf Wunsch. */
export function copy(e: Entry | undefined, form: 'latex' | 'shown' = 'shown'): void {
  if (!e) return say(t('Es gibt noch kein Ergebnis'));
  const exact = e.latex && (form === 'latex' || !present(e, e.decimal).mainIsDecimal);
  const latex = localLatex(e.latex ?? '') + (e.plusC ? '+C' : '');
  const text = e.said && !e.latex ? t(e.said) : !exact ? plainText(e) : form === 'latex' ? latex : readable(latex);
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
/** Direkt nach = gilt eine Funktionstaste der Rechnung, die gerade noch läuft. */
const settledDo = (go: () => void) => { if (running.value.length && !draft.value) void queue.then(go); else go(); };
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
  const g = goal.value;
  if (g) return aim(nudgeGoal(g.value, g.place, by));
  if (d) draft.value = turn(draft.value, d, by);
}
const move = (d: Dial) => { dial.value = { ...dial.value!, ...d }; };
const slide = (step: 1 | -1) => {
  const g = goal.value;
  if (!g) return move(shiftPlace(draft.value, dial.value!, step));
  goal.value = { ...g, typed: '', place: Math.max(-6, Math.min(String(Math.trunc(Math.abs(g.value))).length, g.place + step)) };
};
/** Das Ziel mit hervorgehobener Stelle. */
function goalLatex(g: { value: number; place: number; typed: string }): string {
  const minus = g.value < 0 || g.typed.startsWith('-') ? '-' : '';
  if (g.typed) return `${minus}\\class{dialed}{${DOT(g.typed.replace('-', '')) || '\\,'}}`;
  return minus + shown(DOT(Math.abs(g.value).toFixed(Math.max(0, -g.place, Math.min(6, String(Math.abs(g.value)).split('.')[1]?.length ?? 0)))), { index: 0, place: g.place });
}

/** Gleichung oder Term (dann = 0) in den Bereich Lösen legen und gleich lösen. */
function solveIt(latex: string): void {
  equation.value = isEquation(latex) ? latex : `${latex}=0`;
  autoSolve.value = true;
  mode.value = 'solve';
}
/** Term mit x in den Graph legen: auf den ersten freien Platz, sonst auf den letzten. */
export function draw(latex: string): void {
  // Von einer Gleichung kommen beide Seiten in den Graph; die Schnittpunkte sind die Lösungen.
  if (isEquation(latex)) return latex.split('=').map((x) => x.trim()).filter((x) => x && x !== '0').forEach(draw);
  arrive(latex);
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
        clear: () => {
          fresh.value = false;
          if (busy.value) return cancel();
          setDraft('');
        },
        decimal: swap,
        up: () => browse(-1),
        copy: () => copy(last()),
      }),
    [],
  );
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { if (!sheet.value && !textField() && paste(e.clipboardData?.getData('text/plain') ?? '')) { e.preventDefault(); e.stopPropagation(); } };
    document.addEventListener('paste', onPaste, true);
    capture.value = typeGoal;
    return () => { document.removeEventListener('paste', onPaste, true); capture.value = null; };
  }, []);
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
      up: () => spin(1), down: () => spin(-1), left: () => slide(1), right: () => slide(-1),
      ok: () => closeDial(true), clear: () => closeDial(false), back: () => { if (!goal.value?.typed || !typeGoal('back')) closeDial(false); }, equals: () => { closeDial(true); void calculate(); },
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

  /** Worauf sich die Funktionstasten beziehen: die Eingabe, sonst die letzte Rechnung. */
  const subject = chosen?.input || draft.value || (running.value.at(-1) ?? entries.value.at(-1)?.input ?? '');
  const parsed = parse(readLatex(subject));
  // Mit Einheiten gibt es weder Lösungsweg noch Einblick; was ins Leere führt, wird nicht angeboten.
  const plainNumbers = !parsed.ok || !hasUnits(parsed.value, environment);
  const graphable = /(^|[^\\a-zA-Z])x/.test(subject.replace(/\\mathrm\{[^}]*\}/g, ''));
  const seen = useRef(turned);
  useEffect(() => { if (seen.current !== turned) { seen.current = turned; againIn(turned); } }, [turned]);
  useSoft(d ? [
    { label: t('Fertig'), act: () => closeDial(true) },
    { label: t('◂ Zahl'), act: () => move(otherNumber(draft.value, dial.value!, -1)), off: numbers(draft.value).length < 2 },
    { label: t('Zahl ▸'), act: () => move(otherNumber(draft.value, dial.value!, 1)), off: numbers(draft.value).length < 2 },
    { label: t('Ergebnis'), act: toggleGoal, on: !!goal.value },
  ] : chosen ? [
    { label: t('Einsetzen'), act: () => { picked.value = null; useResult(chosen); } },
    { label: t('Lösungsweg'), act: () => explain('steps'), off: !plainNumbers },
    { label: t('Kopieren'), act: () => copy(chosen) },
    { label: t('Einblick'), name: t('Über das Ergebnis'), act: () => explain('insight'), off: !plainNumbers, more: true },
    { label: t('Drehen'), name: t('Zahl drehen'), act: openDial, more: true },
    { label: 'LaTeX', name: t('Als LaTeX kopieren'), act: () => copy(chosen, 'latex'), more: true },
    { label: t('Entfernen'), act: () => handler('back', 1)?.(), more: true },
  ] : [
    { label: t('Lösungsweg'), act: () => settledDo(() => explain('steps')), off: !plainNumbers || !/[^\d,{}]/.test(subject) },
    graphable ? { label: t('Zeichnen'), act: () => draw(subject) } : { label: t('Drehen'), act: () => settledDo(openDial), off: !numbers(subject).length },
    graphable ? { label: t('Lösen'), act: () => solveIt(subject) } : { label: t('Kopieren'), act: () => settledDo(() => copy(last())), off: !count && !running.value.length },
    ...(graphable ? [{ label: t('Drehen'), name: t('Zahl drehen'), act: () => settledDo(openDial), more: true }, { label: t('Kopieren'), name: t('Ergebnis kopieren'), act: () => settledDo(() => copy(last())), off: !count && !running.value.length, more: true }] : []),
    { label: t('Einblick'), name: t('Über das Ergebnis'), act: () => settledDo(() => explain('insight')), off: !subject || !plainNumbers, more: true },
    { label: t('Einheit'), name: t('Einheit einfügen'), act: () => { sheet.value = 'unitpicker'; }, more: true },
    { label: t('Speicher'), act: () => { sheet.value = 'vars'; }, more: true },
  ], d ? 1 : 0);

  const view = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => fit(view.current, '.entry.last .r', '.entry:not(.last) .r, .entry .q'), [entries.value, numberFormat.value, angle.value, running.value]);
  useLayoutEffect(() => fit(view.current, '.live .a', '.dial-view'));
  useEffect(() => {
    const o = new ResizeObserver(() => fit(view.current, '.entry.last .r, .live .a', '.entry:not(.last) .r, .entry .q, .dial-view'));
    o.observe(view.current!);
    return () => o.disconnect();
  }, []);
  const near = chosen ? chosen.approx : draft.value ? preview.value?.approx : entries.value.at(-1)?.approx;
  const point = near && Number(near[1]) === 0 ? Number(near[0]) : null;
  const first = Math.max(0, count - 60);
  return (
    <div class={`view calc${chosen ? ' browsing' : ''}`} ref={view}>
      <div class="list" ref={list} onScroll={(e) => e.currentTarget.classList.toggle('under', e.currentTarget.scrollTop > 2)}>
        {entries.value.slice(first).map((e, i) => (
          <div class={`entry${i + first === count - 1 ? ' last' : ''}`} key={e.id} aria-selected={e === chosen} onClick={() => { picked.value = e === chosen ? null : e.id; }}>
            <span class="q"><Tex>{e.input}</Tex></span>
            <span class="r"><Outcome e={e} /></span>
            {e.notes.length > 0 && <small>{e.notes.map((n) => t(n)).join(' · ')}</small>}
            <Hints all={e.hints} />
            {e === chosen && <Versus e={e} />}
          </div>
        ))}
        {running.value.map((x, i) => <div class="entry last waiting" key={`w${i}`}><span class="q"><Tex>{x}</Tex></span><span class="r">{i === 0 && <i class="spin" />}</span></div>)}
      </div>
      <div class={`live${d ? ' dialing' : ''}${goal.value ? ' aiming' : ''}`} onWheel={(e) => { if (dial.value) spin(e.deltaY < 0 ? 1 : -1); }}>
        {d && <Ruler value={point} />}
        {d && <div class="dial-view"><Tex>{shown(draft.value, d)}</Tex></div>}
        <MathInput value={draft.value} label={t('Rechnung')} focus
          onInput={(v) => { draft.value = v; error.value = null; picked.value = null; dial.value = null; goal.value = null; fresh.value = false; }} />
        <Letters input={draft.value} />
        <div class={error.value ? 'a error' : 'a'} role="status">
          {error.value ? message(error.value) : goal.value ? <span class="main" onClick={toggleGoal}><Tex>{goalLatex(goal.value)}</Tex></span> : preview.value && <span class="r" onClick={() => { if (d) toggleGoal(); }}><Result value={preview.value} decimal={asDecimal(draft.value, preview.value.latex)} /></span>}
        </div>
        {!error.value && !d && preview.value && <Hints all={previewHints(draft.value)} />}
      </div>
    </div>
  );
}
function previewHints(input: string) {
  const source = readLatex(input);
  const r = parse(source);
  return r.ok ? hints(r.value, source, env.value, angle.value) : [];
}
/** Beim Blättern: Wie steht das letzte Ergebnis zu diesem? */
function Versus({ e }: { e: Entry }) {
  const now = entries.value.at(-1)!;
  if (now === e || !e.approx || !now.approx || Number(e.approx[1]) || Number(now.approx[1]) || [e, now].some((x) => /mathrm/.test(x.latex ?? ''))) return null;
  const v = compare(Number(e.approx[0]), Number(now.approx[0]));
  if (!v) return null;
  const n = approxText([String(v.value), '0']);
  return <small class="versus">{t('letztes Ergebnis')}: {v.by === 'times' ? t('{n}-mal so viel', { n }) : `${v.value > 0 ? '+' : ''}${n} %`}</small>;
}
/** Text aus der Zwischenablage. true: erledigt. */
function paste(text: string): boolean {
  const p = fromText(text, numberFormat.value.decimal);
  if (!p) return false;
  if ('fail' in p) { say(p.fail === 'long' ? t('Zu viele Zahlen, nimm die Statistik') : t('Das lässt sich nicht einfügen')); return true; }
  insert({ tex: p.latex, text: '' });
  if (p.sum) say(t('{n} Zahlen addiert', { n: p.sum }));
  return true;
}
