import { convertLatexToMarkup } from 'mathlive';
import type { Answer } from '../engine/client';
import { approxLatex, approxText } from '../core/format';

export function Tex({ children, block = false }: { children: string; block?: boolean }) {
  // convertLatexToMarkup erzeugt nur eigenes Markup und übernimmt kein HTML aus der Formel.
  return <span class={block ? 'tex block' : 'tex'} dangerouslySetInnerHTML={{ __html: convertLatexToMarkup(children, { defaultMode: 'math' }) }} />;
}

type Shown = Pick<Answer, 'latex' | 'approx' | 'plusC'>;

/** Ist der Dezimalwert genau und nicht nur gerundet? */
export function isExactDecimal(latex: string): boolean {
  const m = /^-? ?(?:\\frac\{(\d+)\}\{(\d+)\}|(\d+))$/.exec(latex.trim());
  if (!m) return false;
  if (m[3]) return m[3].length <= 10;
  let d = BigInt(m[2]!);
  while (d % 2n === 0n) d /= 2n;
  while (d % 5n === 0n) d /= 5n;
  return d === 1n && (Number(m[1]) / Number(m[2])).toString().replace(/\D/g, '').length <= 10;
}

/** Ergebnis als exakte Form und Dezimalwert; `decimal` tauscht, was groß steht. */
export function present(a: Shown, decimal: boolean): { main: string; side: string; mainIsDecimal: boolean } {
  const near = a.approx && approxLatex(a.approx);
  const c = a.plusC ? '+C' : '';
  if (!a.latex || (near && a.latex.length > 160)) return { main: near ? `\\approx ${near}` : '', side: '', mainIsDecimal: true };
  // Riesige Ganzzahlen stehen als Zehnerpotenz da; ½ ⇄ 0,5 zeigt alle Stellen.
  if (near && /^-?\d{16,}$/.test(a.latex)) return decimal ? { main: a.latex, side: '', mainIsDecimal: false } : { main: `\\approx ${near}`, side: `${a.latex.replace('-', '').length}\\text{ Stellen}`, mainIsDecimal: true };
  const plain = /^-? ?\d{1,10}$/.test(a.latex);
  if (!near || plain) return { main: a.latex + c, side: '', mainIsDecimal: false };
  const sign = isExactDecimal(a.latex) ? '=' : '\\approx';
  if (decimal) return { main: sign === '=' ? near : `\\approx ${near}`, side: `= ${a.latex}`, mainIsDecimal: true };
  return { main: a.latex + c, side: `${sign} ${near}`, mainIsDecimal: false };
}

export function Result({ value, decimal }: { value: Shown; decimal: boolean }) {
  const p = present(value, decimal);
  return (
    <>
      {p.side && <span class="side"><Tex>{p.side}</Tex></span>}
      <span class="main"><Tex>{p.main}</Tex></span>
    </>
  );
}

/** Text für die Zwischenablage. */
export const plainText = (a: Shown): string => (a.approx ? approxText(a.approx) : (a.latex ?? '') + (a.plusC ? '+C' : ''));
