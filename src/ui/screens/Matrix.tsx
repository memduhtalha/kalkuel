import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { Failed, MatrixFacts } from '../../engine/client';
import { engine, engineState, matrix } from '../state';
import { numberFormat } from '../../core/format';
import { message, t } from '../../i18n';
import { onCommand } from '../target';
import { Tex } from '../Tex';

const facts = signal<MatrixFacts | Failed | null>(null);

const move = (dr: number, dc: number) => {
  const a = document.activeElement as HTMLElement;
  const [r, c] = (a.dataset.at ?? '0,0').split(',').map(Number) as [number, number];
  const next = document.querySelector<HTMLInputElement>(`[data-at="${r + dr},${c + dc}"]`);
  next?.focus();
  next?.select();
};
function forward(): void {
  const all = [...document.querySelectorAll<HTMLInputElement>('[data-at]')];
  const next = all[(all.indexOf(document.activeElement as HTMLInputElement) + 1) % all.length]!;
  next.focus();
  next.select();
}

const Grid = ({ rows }: { rows: string[][] }) => (
  <div class="grid result" style={{ gridTemplateColumns: `repeat(${rows[0]!.length},auto)` }}>{rows.flatMap((r, i) => r.map((c, j) => <Tex key={`${i},${j}`}>{c}</Tex>))}</div>
);

export function Matrix() {
  const { rows, cols, cells } = matrix.value;
  const m = cells.slice(0, rows).map((r) => r.slice(0, cols));
  useEffect(() => {
    if (engineState.value !== 'ready') return;
    const clean = m.map((r) => r.map((c) => c.trim().replace(',', '.').replace('−', '-') || '0'));
    const timer = setTimeout(async () => {
      const r = await engine.run<MatrixFacts>({ kind: 'matrix', rows: clean }, 8000, 'matrix');
      if (r.ok || r.error.kind !== 'aborted') facts.value = r;
    }, 150);
    return () => clearTimeout(timer);
  }, [matrix.value, engineState.value]);
  useEffect(() => onCommand({ up: () => move(-1, 0), down: () => move(1, 0), ok: forward, equals: forward }), []);
  useEffect(() => document.querySelector<HTMLInputElement>('[data-at="0,0"]')?.focus(), []);

  const f = facts.value;
  const size = (label: string, n: number, set: (n: number) => void) => (
    <span class="size">{label}
      <button aria-label={t('{label} weniger', { label })} onClick={() => set(n - 1)} disabled={n === 1}>−</button><b>{n}</b>
      <button aria-label={t('{label} mehr', { label })} onClick={() => set(n + 1)} disabled={n === 5}>+</button>
    </span>
  );
  return (
    <div class={`view matrix${cols > 2 ? ' tall' : ''}`}>
      <div class="edit">
        <div class="grid" style={{ gridTemplateColumns: `repeat(${cols},1fr)` }}>
          {m.map((row, r) => row.map((v, c) => (
            <input key={`${r},${c}`} type="text" data-only="number" data-at={`${r},${c}`} data-decimal="," value={numberFormat.value.decimal === '.' ? v.replace(',', '.') : v.replace('.', ',')} aria-label={t('Zeile {r}, Spalte {c}', { r: r + 1, c: c + 1 })} spellcheck={false}
              onFocus={(e) => e.currentTarget.select()}
              onInput={(e) => (matrix.value = { rows, cols, cells: cells.map((q, i) => (i === r ? q.map((w, j) => (j === c ? e.currentTarget.value : w)) : q)) })} />
          )))}
        </div>
        <div class="sizes">{size(t('Zeilen'), rows, (n) => (matrix.value = { rows: n, cols, cells }))}{size(t('Spalten'), cols, (n) => (matrix.value = { rows, cols: n, cells }))}</div>
      </div>
      <div class="facts">
        {!f && <p class="empty">{engineState.value === 'ready' ? '' : t('Der exakte Rechenkern lädt …')}</p>}
        {f && !f.ok && <p class="error" role="status">{message(f.error)}</p>}
        {f?.ok && (
          <dl>
            {f.det !== null && <><dt>{t('Determinante')}</dt><dd><span role="status"><Tex>{f.det}</Tex></span></dd></>}
            {f.det !== null && <><dt>{t('Inverse')}</dt><dd>{f.inverse ? <Grid rows={f.inverse} /> : t('gibt es nicht, die Determinante ist 0')}</dd></>}
            <dt>{t('Rang')}</dt><dd>{f.rank}</dd>
            {f.eigen && <><dt>{t('Eigenwerte')}</dt><dd>{f.eigen.map((e) => <Tex key={e}>{e}</Tex>)}</dd></>}
            <dt>{t('Transponiert')}</dt><dd><Grid rows={f.transposed} /></dd>
          </dl>
        )}
      </div>
    </div>
  );
}
