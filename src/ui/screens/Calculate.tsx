import { effect, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { CalcError, Expr } from '../../core/ast';
import { type Angle, type Env, evalFast } from '../../core/fast';
import { approxLatex, type Approx, localLatex, NORMAL } from '../../core/format';
import { canonical, parse } from '../../core/parse';
import type { Answer } from '../../engine/client';
import { message, t } from '../../i18n';
import { ICON } from '../keys';
import { resetTyping } from '../field';
import { MathInput, readLatex } from '../MathInput';
import { angle, ans, busy, engine, engineState, entries, env, say, vars, type Entry } from '../state';
import { getField, onCommand, settled } from '../target';
import { plainText, Result, Tex } from '../Tex';

const draft = signal('');
const preview = signal<Answer | null>(null);
const error = signal<CalcError | null>(null);
/** Beim Zurückblättern mit ↑: Index in der Verlaufsliste. */
let recall = -1;

export function setDraft(latex: string): void {
  draft.value = latex;
  resetTyping();
  error.value = null;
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
  const entry: Entry = { id, input, angle: mode, latex: a.latex, approx: a.approx, plusC: a.plusC, notes: a.notes, decimal };
  entries.value = [...entries.value, entry];
  recall = -1;
  preview.value = null;
  if (draft.value === input) setDraft('');
}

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
  const text = form === 'text' || !e.latex ? plainText(e) : localLatex(e.latex) + (e.plusC ? '+C' : '');
  void navigator.clipboard.writeText(text).then(() => say(t('Kopiert: {text}', { text: text.length > 34 ? `${text.slice(0, 32)}…` : text })), () => say(t('Kopieren ging nicht')));
}

export const useResult = (e: Entry) => insertLatex(e.id === entries.value.at(-1)?.id && (e.latex?.length ?? 99) > 14 ? '\\mathrm{Ans}' : e.latex ?? (e.approx ? approxLatex(e.approx, NORMAL) : ''));
function insertLatex(latex: string): void {
  const f = getField();
  if (!f || !latex) return;
  f.focus();
  const wrap = f.value !== '' && /[+-]/.test(latex.slice(1));
  const shown = localLatex(latex);
  f.insert(wrap ? `\\left(${shown}\\right)` : shown, { format: 'latex', selectionMode: 'after' });
}

/** ↑ holt nur dann eine alte Rechnung, wenn nichts Neues im Feld steht. */
async function backUp(): Promise<void> {
  await settled();
  if (draft.value === '' || recall >= 0) back(-1);
}

function back(step: number): void {
  const list = entries.value;
  if (!list.length) return;
  recall = recall < 0 ? list.length - 1 : Math.max(0, Math.min(list.length, recall + step));
  setDraft(list[recall]?.input ?? '');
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
  useEffect(() => {
    list.current!.scrollTop = list.current!.scrollHeight;
  }, [count, error.value]);
  // Wächst das Eingabefeld, bleibt das letzte Ergebnis trotzdem zu sehen.
  useEffect(() => {
    const el = list.current!;
    const o = new ResizeObserver(() => (el.scrollTop = el.scrollHeight));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  useEffect(
    () =>
      onCommand({
        equals: () => void calculate(),
        decimalEquals: () => void calculate(true),
        clear: () => {
          if (busy.value) return engine.cancel();
          recall = -1;
          setDraft('');
        },
        decimal: () => {
          const last = entries.value.at(-1);
          if (last) entries.value = [...entries.value.slice(0, -1), { ...last, decimal: !last.decimal }];
        },
        up: () => {
          const f = getField();
          if (!f) return;
          const before = f.position;
          f.focus();
          f.executeCommand('moveUp');
          if (f.position === before) void backUp();
        },
        down: () => {
          const f = getField();
          if (!f) return;
          const before = f.position;
          f.executeCommand('moveDown');
          if (f.position === before && recall >= 0) back(1);
        },
        copy: () => copy(entries.value.at(-1)),
      }),
    [],
  );

  // Vorschau: erst der schnelle Näherungswert, dann das exakte Ergebnis.
  const input = draft.value;
  const ready = engineState.value;
  const environment = env.value;
  const turn = angle.value;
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
      const a = await engine.run<Answer>({ kind: 'calculate', expr: inner, env: environment, angle: turn }, 1500, 'preview');
      if (a.ok && draft.value === input) preview.value = a;
    }, 140);
    return () => clearTimeout(timer);
  }, [input, ready, environment, turn]);

  return (
    <div class="view calc">
      <div class="list" ref={list}>
        {count === 0 && <p class="empty">{t('Tippe eine Rechnung, zum Beispiel 3/8 + 5/12.')}<br />{t('Das Ergebnis siehst du schon beim Tippen.')}</p>}
        {entries.value.slice(-60).map((e) => (
          <div class="entry" key={e.id}>
            <button class="q" title={t('Rechnung übernehmen')} onClick={() => setDraft(e.input)}><Tex>{e.input}</Tex></button>
            <div class="a">
              <span class="tools">
                <button title={t('LaTeX kopieren')} aria-label={t('LaTeX kopieren')} onClick={() => copy(e)} dangerouslySetInnerHTML={{ __html: ICON.copy }} />
                <button title={t('Als Zahl kopieren')} onClick={() => copy(e, 'text')}>123</button>
              </span>
              <button class="r" title={t('Ergebnis einsetzen')} onClick={() => useResult(e)}><Result value={e} decimal={e.decimal} /></button>
            </div>
            {e.notes.length > 0 && <small>{e.notes.map((n) => t(n)).join(' · ')}</small>}
          </div>
        ))}
      </div>
      <div class="live">
        <MathInput value={draft.value} label={t('Rechnung')} hint={t('Rechnung eingeben')} focus onUp={() => void backUp()}
          onInput={(v) => { draft.value = v; error.value = null; recall = -1; }} />
        <Letters input={draft.value} />
        <div class={error.value ? 'a error' : 'a'} role="status">
          {error.value ? message(error.value) : busy.value ? <><i class="spin" />{t('Kalkül rechnet, AC bricht ab')}</> : preview.value && <Result value={preview.value} decimal={false} />}
        </div>
      </div>
    </div>
  );
}
