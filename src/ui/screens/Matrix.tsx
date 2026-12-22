import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect } from 'preact/hooks';
import type { Failed, MatrixFacts } from '../../engine/client';
import { message, t } from '../../i18n';
import { toCalc } from '../act';
import { Line } from '../kit';
import { focusStop } from '../nav';
import { useSoft } from '../soft';
import { engine, engineState, matrix, matrixB, type MatrixInput, say } from '../state';
import { onCommand } from '../target';
import { Tex } from '../Tex';
import { localize } from './parts';
import './areas.css';

type Op = 'mul' | 'add' | 'sub' | 'solve' | 'rref';
const facts = signal<MatrixFacts | Failed | null>(null);
const which = signal<'A' | 'B'>('A');
const op = signal<Op | null>(null);
const out = signal<{ ok: true; rows: string[][] } | Failed | null>(null);
/** Das Steuerkreuz ändert gerade die Größe statt die Zelle. */
const sizing = signal(false);

const current = () => (which.value === 'A' ? matrix : matrixB);
const cut = (m: MatrixInput) => m.cells.slice(0, m.rows).map((r) => r.slice(0, m.cols));
const clean = (m: MatrixInput) => cut(m).map((r) => r.map((c) => c.trim().replace(',', '.').replace('−', '-') || '0'));
const cellAt = () => document.activeElement instanceof HTMLElement ? document.activeElement.dataset.at?.split(',').map(Number) as [number, number] | undefined : undefined;
const focusCell = (r: number, c: number) => { const el = document.querySelector<HTMLInputElement>(`[data-at="${r},${c}"]`); if (el) focusStop(el); };

/** OK geht Zelle für Zelle weiter, nach der letzten von A zur ersten von B. */
function forward(): void {
  const at = cellAt();
  if (!at) return focusCell(0, 0);
  const { rows, cols } = current().value;
  const n = at[0] * cols + at[1] + 1;
  if (n < rows * cols) return focusCell(Math.floor(n / cols), n % cols);
  const row = document.querySelector<HTMLElement>('.matrix .line');
  if (row) focusStop(row);
}
function resize(dr: number, dc: number): void {
  const m = current();
  const fit = (n: number) => Math.max(1, Math.min(5, n));
  m.value = { ...m.value, rows: fit(m.value.rows + dr), cols: fit(m.value.cols + dc) };
}

/** Ergebnis in LaTeX wieder als Eingabe. null: es steht mehr als eine Zahl darin. */
export function toCells(rows: string[][]): string[][] | null {
  const cells = rows.map((r) => r.map((c) => c.replace(/^(-?)\s*\\frac\{(\d+)\}\{(\d+)\}$/, '$1$2/$3')));
  return cells.flat().every((c) => /^-?\d+(\/\d+)?$/.test(c)) ? cells : null;
}
function take(rows: string[][]): void {
  const cells = toCells(rows);
  if (!cells) return;
  const wide = Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c) => cells[r]?.[c] ?? ''));
  current().value = { rows: cells.length, cols: cells[0]!.length, cells: wide };
  op.value = null;
  say(t('Als {name} übernommen', { name: which.value }));
  focusCell(0, 0);
}

const show = (rows: string[][]) => `\\begin{pmatrix}${rows.map((r) => r.join('&')).join('\\\\')}\\end{pmatrix}`;
const SIGN: Record<Op, string> = { mul: 'A\\cdot B=', add: 'A+B=', sub: 'A-B=', solve: 'A^{-1}\\cdot B=', rref: '' };

export function Matrix() {
  const m = current().value;
  const other = which.value === 'A' ? 'B' : 'A';
  const both = [matrix.value, matrixB.value];
  useEffect(() => {
    if (engineState.value !== 'ready') return;
    const timer = setTimeout(async () => {
      const r = await engine.run<MatrixFacts>({ kind: 'matrix', rows: clean(current().value) }, 8000, 'matrix');
      if (r.ok || r.error.kind !== 'aborted') facts.value = r;
      const want = op.value;
      if (!want) return;
      const a = want === 'rref' ? current().value : matrix.value;
      const s = await engine.run<{ ok: true; rows: string[][] }>({ kind: 'matrices', op: want, a: clean(a), b: clean(matrixB.value) }, 8000, 'matrix');
      if (op.value === want && (s.ok || s.error.kind !== 'aborted')) out.value = s;
    }, 120);
    return () => clearTimeout(timer);
  }, [...both, which.value, op.value, engineState.value]);
  useEffect(() => onCommand({ ok: () => (cellAt() ? forward() : false), equals: () => (cellAt() ? forward() : false) }), []);
  useLayoutEffect(() => {
    if (!sizing.value) return;
    const done = () => { sizing.value = false; };
    return onCommand({ up: () => resize(-1, 0), down: () => resize(1, 0), left: () => resize(0, -1), right: () => resize(0, 1), ok: done, equals: done, clear: done, back: done }, 1);
  }, [sizing.value]);
  useEffect(() => { focusCell(0, 0); return () => { sizing.value = false; }; }, [which.value]);

  const toggle = (o: Op) => () => { op.value = op.value === o ? null : o; out.value = null; sizing.value = false; };
  useSoft([
    { label: `→ ${other}`, act: () => { which.value = other; facts.value = null; } }, { label: t('Größe'), act: () => { sizing.value = !sizing.value; }, on: sizing.value },
    { label: 'A·B', act: toggle('mul'), on: op.value === 'mul' }, { label: 'A+B', act: toggle('add'), on: op.value === 'add' }, { label: 'A−B', act: toggle('sub'), on: op.value === 'sub' },
    { label: 'A⁻¹·B', act: toggle('solve'), on: op.value === 'solve' },
  ]);

  const f = facts.value;
  const o = op.value;
  const r = out.value;
  const value = (name: string, tex: string) => <Line key={name} title={t('Ins Rechenfeld übernehmen')} onClick={() => toCalc(tex)} end={<Tex>{tex}</Tex>}><span>{name}</span></Line>;
  const grid = (name: string, rows: string[][], tex = '') => <Line key={name} title={t('Als Matrix übernehmen')} onClick={() => take(rows)} end={<Tex>{`${tex}${show(rows)}`}</Tex>}><span>{name}</span></Line>;
  return (
    <div class="view matrix">
      <div class={`edit${sizing.value ? ' sizing' : ''}`}>
        <span class="name"><b>{which.value}</b><small>{m.rows} × {m.cols}</small></span>
        <div class="brackets" style={{ gridTemplateColumns: `repeat(${m.cols},minmax(0,1fr))` }}>
          {cut(m).map((row, y) => row.map((v, x) => (
            <input key={`${which.value}${y},${x}`} type="text" data-only="number" data-at={`${y},${x}`} data-decimal="," value={localize(v)} aria-label={t('Zeile {r}, Spalte {c}', { r: y + 1, c: x + 1 })} spellcheck={false}
              onFocus={(e) => e.currentTarget.select()}
              onInput={(e) => { const text = e.currentTarget.value; current().value = { ...m, cells: m.cells.map((q, i) => (i === y ? q.map((w, j) => (j === x ? text : w)) : q)) }; }} />
          )))}
        </div>
      </div>
      {sizing.value && <p class="note">{t('↑ ↓ ändert die Zeilen, ← → die Spalten, OK ist fertig.')}</p>}
      <div class="rows">
        {!f && engineState.value !== 'ready' && <p class="empty">{t('Der exakte Rechenkern lädt …')}</p>}
        {o && r && (r.ok ? grid(t('Ergebnis'), r.rows, SIGN[o]) : <p class="error" role="status">{message(r.error)}</p>)}
        {f && !f.ok && <p class="error" role="status">{message(f.error)}</p>}
        {f?.ok && (
          <>
            {f.det !== null && value(t('Determinante'), f.det)}
            {f.det !== null && (f.inverse ? grid(t('Inverse'), f.inverse) : <p class="note">{t('Inverse')}: {t('gibt es nicht, die Determinante ist 0')}</p>)}
            {value(t('Rang'), String(f.rank))}
            {f.eigen?.map((e, i) => value(f.eigen!.length > 1 ? `${t('Eigenwert')} ${i + 1}` : t('Eigenwert'), e))}
            {grid(t('Transponiert'), f.transposed)}
            <Line onClick={toggle('rref')} current={o === 'rref'}><span>{t('Stufenform berechnen')}</span></Line>
          </>
        )}
      </div>
    </div>
  );
}
