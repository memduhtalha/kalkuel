import type { Answer } from '../engine/client';
import { type Approx, approxLatex, approxText, numberFormat } from '../core/format';
import { splitUnit } from '../core/quantity';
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

/** Ganze Zahl mit Tausendertrennung wie im eingestellten Format. */
const grouped = (n: string) => (numberFormat.value.group && n.replace('-', '').length > 4 ? n.replace(/\B(?=(\d{3})+$)/g, '\\,') : n);
/** 3+4i steht schon genau da, ein Näherungswert daneben wäre dasselbe noch einmal. */
const wholeComplex = (latex: string) => /^[-+\d\s]*i$/.test(latex.replace('\\imaginaryI', 'i').trim());
/** Zahl ohne Verzierung, die auch Tabellenprogramme verstehen. */
const plainNumber = (a: Approx, decimal = numberFormat.value.decimal) =>
  approxText(a, { ...numberFormat.value, decimal, group: false }).replaceAll('−', '-').replaceAll('·10^', 'E');
/** Verliert das eingestellte Zahlenformat bei diesem Wert Stellen? */
const kept = (a: Approx) => Number(plainNumber(a, '.')) === Number(a[0]);

/**
 * Mit Einheit steht immer die Dezimalzahl groß da; `decimal` zeigt daneben den genauen Wert.
 * Gerundetes schreibt der Kern mit 15 Ziffern, alles Kürzere ist genau.
 */
function withUnit({ number, unit }: { number: string; unit: string }, approx: Approx, decimal: boolean): { main: string; side: string; mainIsDecimal: boolean } {
  const near = approxLatex(approx);
  const add = (n: string) => `${/[+]|(?<!^|\{)-/.test(n) ? `\\left(${n}\\right)` : n}\\,${unit}`;
  const plain = /^(-?)(\d+)(?:\{,\}(\d+))?(?:\\cdot10\^\{-?\d+\})?$/.exec(number);
  if (plain) {
    const [, sign, whole, rest = ''] = plain;
    const exact = (whole! + rest).replace(/^0+/, '').length <= (rest ? 14 : 15) && kept(approx);
    const pow = 10n ** BigInt(rest.length);
    const top = BigInt(whole! + rest);
    let [g, b] = [top, pow];
    while (b) [g, b] = [b, g % b];
    const side = decimal && exact && rest && !number.includes('cdot') ? `= ${sign}\\frac{${top / g}}{${pow / g}}` : '';
    return { main: `${exact ? '' : '\\approx '}${add(near)}`, side, mainIsDecimal: true };
  }
  // Bruch und Näherung samt Einheit passen nicht nebeneinander in die schmale Anzeige.
  const long = number.replace(/\\[a-z]+|\D/g, '').length > 12;
  return { main: `\\approx ${add(near)}`, side: decimal && !long ? `= ${number}` : '', mainIsDecimal: true };
}

/** Ergebnis als exakte Form und Dezimalwert; `decimal` tauscht, was groß steht. */
export function present(a: Shown, decimal: boolean): { main: string; side: string; mainIsDecimal: boolean } {
  const parts = a.latex && a.approx && splitUnit(a.latex);
  if (parts) return withUnit(parts, a.approx!, decimal);
  const near = a.approx && approxLatex(a.approx);
  const c = a.plusC ? '+C' : '';
  if (!a.latex || (near && a.latex.length > 160)) return { main: near ? `\\approx ${near}` : '', side: '', mainIsDecimal: true };
  if (near && /^-?\d{11,15}$/.test(a.latex)) return { main: grouped(a.latex) + c, side: '', mainIsDecimal: false };
  if (near && wholeComplex(a.latex)) return { main: a.latex + c, side: '', mainIsDecimal: false };
  // Riesige Ganzzahlen stehen als Zehnerpotenz da; ½ ⇄ 0,5 zeigt alle Stellen.
  if (near && /^-?\d{16,}$/.test(a.latex)) {
    const count = t('{n} Stellen', { n: a.latex.replace('-', '').length });
    return decimal ? { main: grouped(a.latex), side: '', mainIsDecimal: false } : { main: `\\approx ${near}`, side: `\\text{${count}}`, mainIsDecimal: true };
  }
  // Ein Bruch mit Millionen im Nenner sagt niemandem etwas; ½ ⇄ 0,5 zeigt ihn trotzdem.
  const huge = /^-? ?\\frac\{\d+\}\{\d{7,}\}$/.test(a.latex);
  const exact = isExactDecimal(a.latex) && !!a.approx && kept(a.approx);
  if (!near) return { main: a.latex + c, side: '', mainIsDecimal: false };
  if (/^-? ?\d{1,10}$/.test(a.latex)) return { main: (exact ? near : `\\approx ${near}`) + c, side: '', mainIsDecimal: false };
  if (huge && !decimal) return { main: (exact ? near : `\\approx ${near}`) + c, side: '', mainIsDecimal: true };
  if (decimal && !huge) return { main: exact ? near : `\\approx ${near}`, side: exact ? '' : `= ${a.latex}`, mainIsDecimal: true };
  return { main: a.latex + c, side: `${exact ? '=' : '\\approx'} ${near}`, mainIsDecimal: false };
}

/** Formel als gewöhnlicher Text: 63/4, 2√(2), 5·x^2. Was sich so nicht schreiben lässt, bleibt LaTeX. */
export function readable(latex: string): string {
  let s = latex.replace(/\{,\}/g, ',').replace(/\\(?:left|right|[,;:! ])/g, '').replace(/\\mathrm\{([^{}]*)\}/g, ' $1').replace(/\\exponentialE\s*/g, 'e').replace(/\\imaginaryI\s*/g, 'i');
  const simple = (x: string) => (/^(?:[\p{L}\d.,√π]+|√\([^()]*\))$/u.test(x) ? x : `(${x})`);
  for (let old = ''; old !== s;) {
    old = s;
    s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a: string, b: string) => `${simple(a)}/${simple(b)}`)
      .replace(/\\sqrt\{([^{}]*)\}/g, (_, a: string) => (/^\d+$/.test(a) ? `√${a}` : `√(${a})`)).replace(/\^\{([^{}]*)\}/g, (_, a: string) => `^${simple(a)}`);
  }
  s = s.replace(/\\cdot\s*/g, '·').replace(/\\pi\s*/g, 'π').replace(/\\(sin|cos|tan|ln|log)\s*/g, '$1').replace(/\s+/g, ' ').trim();
  return /[\\{}]/.test(s) ? latex : s;
}
/** Text für die Zwischenablage. */
export const plainText = (a: Shown): string => (a.approx ? plainNumber(a.approx) : (a.latex ?? '') + (a.plusC ? '+C' : ''));
