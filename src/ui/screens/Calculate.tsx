import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { CalcError, Expr } from '../../core/ast';
import { evalFast } from '../../core/fast';
import { approxLatex, type Approx } from '../../core/format';
import { parse } from '../../core/parse';
import type { Answer } from '../../engine/client';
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
    f.setValue(latex, { silenceNotifications: true });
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

export async function calculate(decimal = false): Promise<void> {
  if (busy.value) return;
  // MathLive verarbeitet Tastendrücke leicht verzögert; ein sofort folgendes Enter muss das letzte Zeichen noch sehen.
  await settled();
  const input = getField()?.value ?? draft.value;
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
    vars.value = { ...vars.value, [expr.to]: { latex: a.latex ?? approxLatex(a.approx!), expr: value } };
    say(`In ${expr.to} gespeichert`);
  }
  ans.value = value;
  const entry: Entry = { id: Date.now(), input, angle: mode, latex: a.latex, approx: a.approx, plusC: a.plusC, notes: a.notes, decimal };
  entries.value = [...entries.value, entry];
  recall = -1;
  preview.value = null;
  if (draft.value === input) setDraft('');
}

export function copy(e: Entry | undefined, form: 'latex' | 'text' = 'latex'): void {
  if (!e) return say('Es gibt noch kein Ergebnis');
  const text = form === 'text' || !e.latex ? plainText(e) : e.latex + (e.plusC ? '+C' : '');
  void navigator.clipboard.writeText(text).then(() => say(`Kopiert: ${text.length > 34 ? `${text.slice(0, 32)}…` : text}`), () => say('Kopieren ging nicht'));
}

export const useResult = (e: Entry) => insertLatex(e.id === entries.value.at(-1)?.id && (e.latex?.length ?? 99) > 14 ? '\\mathrm{Ans}' : e.latex ?? (e.approx ? approxLatex(e.approx) : ''));
function insertLatex(latex: string): void {
  const f = getField();
  if (!f || !latex) return;
  f.focus();
  const wrap = f.value !== '' && /[+-]/.test(latex.slice(1));
  f.insert(wrap ? `\\left(${latex}\\right)` : latex, { format: 'latex', selectionMode: 'after' });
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
    <div class="letters">{store ? 'Speichern in' : 'Einfügen'}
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
        {count === 0 && <p class="empty">Tippe eine Rechnung, zum Beispiel 3/8 + 5/12.<br />Das Ergebnis siehst du schon beim Tippen.</p>}
        {entries.value.slice(-60).map((e) => (
          <div class="entry" key={e.id}>
            <button class="q" title="Rechnung übernehmen" onClick={() => setDraft(e.input)}><Tex>{e.input}</Tex></button>
            <div class="a">
              <span class="tools">
                <button title="LaTeX kopieren" aria-label="LaTeX kopieren" onClick={() => copy(e)} dangerouslySetInnerHTML={{ __html: ICON.copy }} />
                <button title="Als Zahl kopieren" onClick={() => copy(e, 'text')}>123</button>
              </span>
              <button class="r" title="Ergebnis einsetzen" onClick={() => useResult(e)}><Result value={e} decimal={e.decimal} /></button>
            </div>
            {e.notes.length > 0 && <small>{e.notes.join(' · ')}</small>}
          </div>
        ))}
      </div>
      <div class="live">
        <MathInput value={draft.value} label="Rechnung" hint="Rechnung eingeben" focus onUp={() => void backUp()}
          onInput={(v) => { draft.value = v; error.value = null; recall = -1; }} />
        <Letters input={draft.value} />
        <div class={error.value ? 'a error' : 'a'} role="status">
          {error.value ? error.value.message : busy.value ? <><i class="spin" />Kalkül rechnet, AC bricht ab</> : preview.value && <Result value={preview.value} decimal={false} />}
        </div>
      </div>
    </div>
  );
}
