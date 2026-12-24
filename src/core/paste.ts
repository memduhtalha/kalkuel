import { canonical, isEquation, parse, parseEquation } from './parse';
import { findUnit } from './quantity';

export type Pasted = { latex: string; /** So viele Zahlen einer kopierten Spalte sind addiert. */ sum?: number } | { fail: 'long' | 'unclear' };
const MOST = 200;

/** Zahl aus einem fremden Programm in Speicherform: 1.234,56 und 1,234.56 meinen dasselbe. */
function number(text: string, decimal: string): string {
  const last = Math.max(text.lastIndexOf(','), text.lastIndexOf('.'));
  if (last < 0) return text;
  const mark = text[last]!;
  const both = text.includes(',') && text.includes('.');
  const many = text.split(mark).length > 2;
  // Ein einzelnes fremdes Zeichen vor genau drei Ziffern trennt Tausender, sonst Nachkommastellen.
  const thousands = !both && (many || (mark !== decimal && /^[1-9]\d{0,2}[.,]\d{3}$/.test(text)));
  if (thousands || (both && many)) return text.replace(/[.,]/g, '');
  return `${text.slice(0, last).replace(/[.,]/g, '')}{,}${text.slice(last + 1)}`;
}
const DIGITS = /\d{1,3}(?:[   ']\d{3})+(?![\d])(?:[.,]\d+)?|\d[\d.,]*\d|\d/gu;
const CURRENCY = /[€$£¥]|\b(?:EUR|USD|CHF|GBP)\b/g;
const FN = /^(sin|cos|tan|sinh|cosh|tanh|ln|log|lg|arcsin|arccos|arctan)$/;

const cell = (text: string, decimal: string): string | null => {
  const s = text.replace(CURRENCY, '').replace(/[−–]/g, '-').trim();
  const m = /^([-+]?)\s*(\d[\d.,'   ]*)$/u.exec(s);
  return m ? (m[1] === '-' ? '-' : '') + number(m[2]!.replace(/['   ]/gu, ''), decimal) : null;
};

/** Text aus der Zwischenablage in Speicherform. null: LaTeX oder leer, darum kümmert sich das Feld selbst. */
export function fromText(raw: string, decimal: string): Pasted | null {
  const text = raw.trim();
  if (!text || text.includes('\\')) return null;
  const cells = text.split(/[\n\r\t]+/).map((c) => c.trim()).filter(Boolean);
  if (cells.length > 1) {
    const all = cells.map((c) => cell(c, decimal)).filter((c) => c !== null);
    if (all.length < 2 || all.length * 2 < cells.length) return { fail: 'unclear' };
    if (all.length > MOST) return { fail: 'long' };
    return { latex: all.reduce((sum, c) => sum + (c.startsWith('-') ? c : `+${c}`)), sum: all.length };
  }
  const latex = term(text, decimal);
  const fine = (s: string) => (isEquation(s) ? parseEquation(s).ok : parse(s).ok);
  // Auch ein Stück wie „+ 5“ darf an die Rechnung.
  return latex && (fine(latex) || fine(`1${latex}`)) ? { latex: canonical(latex) } : { fail: 'unclear' };
}

function term(text: string, decimal: string): string | null {
  let s = text.replace(CURRENCY, '').replace(/^=|=$/g, '').replace(/[−–]/g, '-').replace(/\*\*/g, '^').replace(/[²³]/g, (c) => `^${c === '²' ? 2 : 3}`);
  if (/\b[A-Z]{1,3}\d+\b/.test(s)) return null; // Zellbezug wie A1
  s = s.replace(/(\d|\))\s*[x×]\s*(?=[\d(])/g, '$1*');
  let out = '';
  /** Direkt hinter einer Zahl oder Einheit kann eine Einheit stehen. */
  let after: 'number' | 'unit' | null = null;
  for (let i = 0; i < s.length;) {
    const rest = s.slice(i);
    DIGITS.lastIndex = 0;
    const digits = /^\d/.test(rest) ? DIGITS.exec(rest)! : null;
    if (digits) { out += number(digits[0].replace(/['   ]/gu, ''), decimal); i += digits[0].length; after = 'number'; continue; }
    const word = /^(\s*)([\p{L}°]+)/u.exec(rest);
    if (word) {
      const [all, gap, name] = word as unknown as [string, string, string];
      if (after && findUnit(name) && (after === 'unit' || gap || name.length > 1 || name === '°')) { out += `${after === 'number' ? '\\,' : ''}\\mathrm{${name}}`; after = 'unit'; }
      else {
        const next = s[i + all.length];
        if (/^(sqrt|wurzel|√)$/i.test(name) && next === '(') {
          const end = closing(s, i + all.length);
          const inner = end && term(s.slice(i + all.length + 1, end), decimal);
          if (!inner) return null;
          out += `\\sqrt{${inner}}`; i = end + 1; after = null; continue;
        }
        out += /^pi$|^π$/i.test(name) ? '\\pi ' : FN.test(name) ? `\\${name}` : name.length > 1 ? `\\operatorname{${name}}` : name;
        after = null;
      }
      i += all.length; continue;
    }
    const c = s[i]!;
    if (c === '^') {
      const m = /^\^\s*(-?\d+)/.exec(rest);
      if (m) { out += `^{${m[1]}}`; i += m[0].length; continue; }
      const open = /^\^\s*\(/.exec(rest);
      const end = open && closing(s, i + open[0].length - 1);
      const inner = end && term(s.slice(i + open![0].length, end), decimal);
      if (inner) { out += `^{${inner}}`; i = end + 1; after = null; continue; }
    }
    // km/h bleibt eine Einheit, alles andere beginnt neu.
    if (!((c === '/' || c === '*' || c === '·') && after === 'unit' && findUnit(/^.\s*([\p{L}°]+)/u.exec(rest)?.[1] ?? ''))) after = /\s/.test(c) ? after : null;
    out += c === '*' || c === '·' ? '\\cdot ' : c === ':' || c === '÷' ? '\\div ' : c === '%' ? '\\%' : /\s/.test(c) ? '' : c;
    i++;
  }
  return out;
}
function closing(s: string, open: number): number {
  for (let k = open, depth = 0; k < s.length; k++) if (s[k] === '(') depth++; else if (s[k] === ')' && --depth === 0) return k;
  return 0;
}
