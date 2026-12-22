import type { MathfieldElement } from 'mathlive';
import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { CalcError } from '../../core/ast';
import { evalFast } from '../../core/fast';
import { numberFormat } from '../../core/format';
import { parse } from '../../core/parse';
import { MAX_ROWS, readValue, sample, steps } from '../../core/values';
import { t } from '../../i18n';
import { focusNow, nextPlaceholder } from '../field';
import { ICON } from '../keys';
import { MathInput, readLatex } from '../MathInput';
import { angle, env, functions, persisted, say } from '../state';
import { editCommand, getField, onCommand, textField } from '../target';
import { Field, nextInput, Num, plain, short } from './parts';
import './table.css';

const LETTERS = ['f', 'g'];
const COLORS = ['#0f6b5c', '#c93f23'];
type Range = 'start' | 'end' | 'step';
const setup = persisted('table', { start: '-5', end: '5', step: '1', x: '' });
/** Nummer der markierten Zeile */
const marked = signal(0);
const copying = signal(false);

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

export function Table() {
  const root = useRef<HTMLDivElement>(null);
  const { start, end, step, x } = setup.value;
  const compiled = useMemo(() => LETTERS.map((_, i) => compile(functions.value[i] ?? '')), [functions.value, env.value, angle.value]);
  const columns = compiled.flatMap((f, i) => (typeof f === 'function' ? [{ f, i }] : []));
  const read = (s: string) => readValue(s, env.value, angle.value);
  const range = { start: read(start), end: read(end), step: read(step) };

  const { rows, total } = useMemo(() => {
    if (!range.start.ok || !range.end.ok || !range.step.ok) return { rows: [], total: 0 };
    const s = steps(range.start.value, range.end.value, range.step.value);
    return { total: s.total, rows: s.xs.map((v) => [v, ...columns.map((c) => sample(c.f, v))]) };
  }, [compiled, start, end, step]);
  const row = Math.min(marked.value, rows.length - 1);

  const move = (by: number) => { marked.value = Math.max(0, Math.min(rows.length - 1, row + by)); };
  const live = useRef(move);
  live.current = move;
  useEffect(() => {
    root.current?.querySelector('tr[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [row, rows]);

  useEffect(() => {
    const focus = (el: HTMLElement) => {
      if (el instanceof HTMLInputElement) { el.focus(); el.select(); } else focusNow(el as MathfieldElement);
    };
    const inFormula = () => { const f = getField(); return f && document.activeElement === f ? f : null; };
    /** In Brüchen und Hochzahlen bewegen ↑ und ↓ den Cursor; geht das nicht, die markierte Zeile. */
    const vertical = (by: 1 | -1) => () => {
      const f = inFormula();
      const before = f?.position;
      f?.executeCommand(by < 0 ? 'moveUp' : 'moveDown');
      if (f?.position === before) live.current(by);
    };
    const ok = () => { const f = inFormula(); if (!f || !nextPlaceholder(f)) nextInput(root.current!, focus); };
    return onCommand({
      up: vertical(-1), down: vertical(1), ok,
      // Im x-Feld bleibt der Cursor stehen, damit man gleich den nächsten Wert tippen kann.
      equals: () => { const el = textField(); if (el?.dataset.field === 'x') el.select(); else ok(); },
      clear: () => {
        if (copying.value) { copying.value = false; return; }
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

  const keys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || !(e.target instanceof HTMLInputElement || (e.target as Element).classList.contains('values'))) return;
    const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[e.key] ?? (e.target instanceof HTMLInputElement ? 0 : ({ Home: -MAX_ROWS, End: MAX_ROWS }[e.key] ?? 0));
    if (!by) return;
    e.preventDefault();
    move(by);
  };

  const copy = (tab: boolean) => {
    copying.value = false;
    const separator = tab ? '\t' : numberFormat.value.decimal === ',' ? ';' : ',';
    const lines = [['x', ...columns.map((c) => `${LETTERS[c.i]}(x)`)], ...rows.map((r) => r.map((v) => (Number.isNaN(v) ? '' : plain(v))))];
    void navigator.clipboard.writeText(lines.map((l) => l.join(separator)).join('\r\n')).then(() => say(t('{n} Zeilen kopiert', { n: rows.length })), () => say(t('Kopieren ging nicht')));
  };

  const field = (name: Range, label: string) => (
    <label><span>{label}</span><Field value={setup.value[name]} label={label} number={false} bad={!range[name].ok} onInput={(v) => (setup.value = { ...setup.value, [name]: v })} /></label>
  );
  const at = x.trim() ? read(x) : null;
  const wrong = ([['start', t('Start')], ['end', t('Ende')], ['step', t('Schritt')]] as [Range, string][]).find(([name]) => !range[name].ok);
  const problem = wrong ? range[wrong[0]] : null;
  const zero = range.step.ok && range.step.value === 0;

  return (
    <div class="view table" ref={root} onKeyDown={keys}>
      <div class="fns">
        {LETTERS.map((l, i) => (
          <div class="fn" key={l} style={{ '--fn': COLORS[i] }}>
            <b>{l}(x) =</b>
            <MathInput value={functions.value[i] ?? ''} label={t('Funktion {name}', { name: l })} hint={t('Term mit x')} focus={i === 0} onInput={(v) => setFunction(i, v)} />
          </div>
        ))}
      </div>
      <div class="bar range">
        {field('start', t('Start'))}{field('end', t('Ende'))}{field('step', t('Schritt'))}
        <div class="copy" onFocusOut={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) copying.value = false; }}>
          <button class="icon" aria-expanded={copying.value} aria-label={t('Tabelle kopieren')} title={t('Tabelle kopieren')} disabled={!rows.length || !columns.length}
            onClick={(e) => { e.currentTarget.focus(); copying.value = !copying.value; }} dangerouslySetInnerHTML={{ __html: ICON.copy }} />
          {copying.value && (
            <div class="choices">
              <button onClick={() => copy(true)}>{t('Für Excel kopieren')}</button>
              <button onClick={() => copy(false)}>{t('Als CSV kopieren')}</button>
            </div>
          )}
        </div>
      </div>
      <div role="status">
        {compiled.map((f, i) => f && typeof f !== 'function' && <p class="error" key={i}>{LETTERS[i]}(x): {tell(f)}</p>)}
        {problem && !problem.ok && <p class="error">{wrong![1]}: {problem.error.kind === 'empty' ? t('Hier fehlt eine Zahl.') : tell(problem.error)}</p>}
        {zero && <p class="error">{t('Der Schritt darf nicht 0 sein.')}</p>}
        {total > MAX_ROWS && <p class="note">{t('Das wären {n} Zeilen. Du siehst die ersten {max}. Wähle einen größeren Schritt.', { n: short(total), max: short(MAX_ROWS) })}</p>}
      </div>
      {columns.length > 0 ? (
        <div class="list values" tabIndex={0} role="grid" aria-label={t('Wertetabelle')} aria-rowcount={rows.length} aria-activedescendant={rows.length ? `row-${row}` : undefined}>
          <table role="presentation">
            <thead><tr role="row"><th role="columnheader">x</th>{columns.map((c) => <th role="columnheader" key={c.i} style={{ color: COLORS[c.i] }}>{LETTERS[c.i]}(x)</th>)}</tr></thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={n} id={`row-${n}`} role="row" aria-selected={n === row} onClick={() => (marked.value = n)}>
                  {r.map((v, c) => <td role="gridcell" key={c}><Num v={v} /></td>)}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr role="row">
                <td role="gridcell"><Field id="x" value={x} number={false} placeholder="x = ?" label={t('Eigener x-Wert')} bad={!!at && !at.ok} onInput={(v) => (setup.value = { ...setup.value, x: v })} /></td>
                {at && !at.ok ? <td role="gridcell" class="error" colSpan={columns.length}>{tell(at.error)}</td>
                  : columns.map((c) => <td role="gridcell" key={c.i} aria-live="polite">{at?.ok ? <Num v={sample(c.f, at.value)} /> : ''}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
      ) : !compiled.some(Boolean) && (
        <div class="list">
          <div class="empty">
            {t('Gib oben eine Funktion ein, dann stehen hier ihre Werte.')}
            <div class="examples"><button onClick={() => setFunction(0, 'x^2-2x')}>{t('Beispiel')}: f(x) = x² − 2x</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
