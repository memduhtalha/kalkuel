import type { Answer } from '../engine/client';
import { type Approx, approxLatex, approxText, numberFormat } from '../core/format';
import { t } from '../i18n';

export type Shown = Pick<Answer, 'latex' | 'approx' | 'plusC'>;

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

/** Zahl ohne Verzierung, die auch Tabellenprogramme verstehen. */
const plainNumber = (a: Approx, decimal = numberFormat.value.decimal) =>
  approxText(a, { ...numberFormat.value, decimal, group: false }).replaceAll('−', '-').replaceAll('·10^', 'E');
/** Verliert das eingestellte Zahlenformat bei diesem Wert Stellen? */
const kept = (a: Approx) => Number(plainNumber(a, '.')) === Number(a[0]);

/** Ergebnis als exakte Form und Dezimalwert; `decimal` tauscht, was groß steht. */
export function present(a: Shown, decimal: boolean): { main: string; side: string; mainIsDecimal: boolean } {
  const near = a.approx && approxLatex(a.approx);
  const c = a.plusC ? '+C' : '';
  if (!a.latex || (near && a.latex.length > 160)) return { main: near ? `\\approx ${near}` : '', side: '', mainIsDecimal: true };
  // Riesige Ganzzahlen stehen als Zehnerpotenz da; ½ ⇄ 0,5 zeigt alle Stellen.
  if (near && /^-?\d{16,}$/.test(a.latex)) {
    const count = t('{n} Stellen', { n: a.latex.replace('-', '').length });
    return decimal ? { main: a.latex, side: '', mainIsDecimal: false } : { main: `\\approx ${near}`, side: `\\text{${count}}`, mainIsDecimal: true };
  }
  const exact = isExactDecimal(a.latex) && !!a.approx && kept(a.approx);
  if (!near) return { main: a.latex + c, side: '', mainIsDecimal: false };
  if (/^-? ?\d{1,10}$/.test(a.latex)) return { main: (exact ? near : `\\approx ${near}`) + c, side: '', mainIsDecimal: false };
  if (decimal) return { main: exact ? near : `\\approx ${near}`, side: `= ${a.latex}`, mainIsDecimal: true };
  return { main: a.latex + c, side: `${exact ? '=' : '\\approx'} ${near}`, mainIsDecimal: false };
}

/** Text für die Zwischenablage. */
export const plainText = (a: Shown): string => (a.approx ? plainNumber(a.approx) : (a.latex ?? '') + (a.plusC ? '+C' : ''));
