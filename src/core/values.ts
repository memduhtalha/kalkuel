import type { CalcError, Result } from './ast';
import { type Angle, type Env, evalFast } from './fast';
import { parse } from './parse';

const PLAIN = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)(e[+-]?\d+)?$/i;
const FUNCTIONS: Record<string, string> = {
  sin: '\\sin', cos: '\\cos', tan: '\\tan', asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan', arcsin: '\\arcsin', arccos: '\\arccos', arctan: '\\arctan',
  sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', ln: '\\ln', log10: '\\log', abs: '\\operatorname{abs}', pi: '\\pi ', π: '\\pi ', Ans: '\\mathrm{Ans}',
};
const fail = (message: string): { ok: false; error: CalcError } => ({ ok: false, error: { kind: 'math', message } });

/** Getippter Text wie pi/6, 2^10 oder sqrt(2) als LaTeX. */
function toLatex(text: string): string {
  let s = text.replaceAll('−', '-').replaceAll('**', '^').replace(/(\d)[eE]([+-]?\d+)/g, '$1\\cdot10^{$2}').replace(/√\s*(\d+)/g, '√($1)');
  // Wurzeln von innen nach außen
  for (let m; (m = /^(.*)(?:sqrt|√)\s*\(/s.exec(s)); ) {
    const start = m[0].length;
    let depth = 1;
    let end = start;
    while (end < s.length && depth) depth += { '(': 1, ')': -1 }[s[end++]!] ?? 0;
    s = `${m[1]}\\sqrt{${s.slice(start, depth ? end : end - 1)}}${s.slice(end)}`;
  }
  return s.replace(/\^\s*(-?\d+(?:[.,]\d+)?)/g, '^{$1}').replace(/\\?(?:[a-zA-Z]+(?:10(?=\())?|π)/g, (name) => FUNCTIONS[name] ?? name);
}

/** Liest eine Zahl oder einen kurzen Ausdruck aus einem Textfeld. Meldungen sind Schlüssel für t(). */
export function readValue(text: string, env: Env = { vars: {}, ans: null }, angle: Angle = 'rad'): Result<number> {
  const s = text.trim().replaceAll('−', '-');
  if (PLAIN.test(s)) return { ok: true, value: Number(s.replace(',', '.')) };
  if (/(^|[^a-z])log\(/.test(s)) return fail('Schreibe ln(…) oder log10(…).');
  const r = parse(toLatex(s));
  if (!r.ok) return r;
  const value = evalFast(r.value, env, angle);
  return Number.isFinite(value) ? { ok: true, value } : fail('Das ergibt keine Zahl.');
}

export const MAX_ROWS = 1000;
/** x-Werte von Start bis Ende. `total` ist die volle Zahl der Zeilen, geliefert werden höchstens `max`. */
export function steps(start: number, end: number, step: number, max = MAX_ROWS): { xs: number[]; total: number } {
  const h = Math.abs(step) * (end < start ? -1 : 1);
  if (!h || !Number.isFinite(h)) return { xs: [], total: 0 };
  const total = Math.floor((end - start) / h + 1e-9) + 1;
  const xs = Array.from({ length: Math.min(total, max) }, (_, n) => {
    // Nie aufaddieren. Liegt eine kurze Dezimalzahl im Rahmen der Rundung, ist sie gemeint: −0,3 + 3·0,1 ist genau 0.
    const raw = start + n * h;
    const size = Math.max(Math.abs(start), Math.abs(n * h));
    if (!size) return 0;
    const near = Number(raw.toFixed(Math.max(0, Math.min(100, 11 - Math.floor(Math.log10(size))))));
    return (Math.abs(near - raw) <= size * 1e-15 ? near : raw) || 0;
  });
  return { xs, total };
}

/** Funktionswert, bei dem reines Rundungsrauschen um 0 herum als 0 gilt: √2² − 2 ist 0. */
export function sample(f: (x: number) => number, x: number): number {
  const y = f(x);
  if (!Number.isFinite(y)) return NaN;
  if (y === 0 || Math.abs(y) > 1e-9) return y || 0;
  const wobble = Math.abs(f(x * (1 + 2.3e-16)) - f(x * (1 - 2.3e-16)));
  return wobble >= Math.abs(y) / 2 ? 0 : y;
}

type Sign = ',' | '.';
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const GROUPS = { ',': /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/, '.': /^[+-]?[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/ };
const other = (s: Sign): Sign => (s === ',' ? '.' : ',');

/** Welches Zeichen im eingefügten Text das Dezimalzeichen ist. */
function decimalOf(cells: string[], local: Sign): Sign {
  for (const c of cells) {
    const comma = c.lastIndexOf(',');
    const dot = c.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) return comma > dot ? ',' : '.';
  }
  for (const s of [local, other(local)]) {
    if (cells.some((c) => c.split(s).length === 2 && !GROUPS[s].test(c))) return s;
    if (cells.some((c) => c.split(s).length > 2 && GROUPS[s].test(c))) return other(s);
  }
  return local;
}
function toNumber(cell: string, decimal: Sign): string | null {
  const thousands = other(decimal);
  let s = cell;
  if (GROUPS[thousands].test(s)) s = s.replaceAll(thousands, '');
  s = s.replace(',', '.');
  return NUMBER.test(s) ? s : null;
}

export interface Pasted {
  /** Zellen mit Punkt als Dezimalzeichen; '' ist eine Lücke. */
  rows: string[][];
  /** Zeilen ohne Zahl, zum Beispiel die Kopfzeile */
  skipped: number;
  /** Weggelassenes Tausenderzeichen, wenn es auch das Dezimalzeichen sein könnte */
  thousands: Sign | null;
}
/** Liest eine Spalte oder Tabelle aus der Zwischenablage. `local` ist das Dezimalzeichen der Oberfläche. */
export function parseTable(text: string, local: Sign): Pasted {
  const lines = text.replace(/\r\n?/g, '\n').replaceAll('−', '-').replace(/[\u00a0\u202f\u2009]/g, '').replace(/(\d)['’](?=\d{3})/g, '$1')
    .split('\n').map((l) => l.replace(/^ +| +$/g, '')).filter((l) => /[^\s;]/.test(l));
  const digits = lines.filter((l) => /^[\d\s.,;e+-]+$/i.test(l));
  let separator: string | RegExp = '\n';
  if (lines.some((l) => l.includes('\t'))) separator = '\t';
  else if (lines.some((l) => l.includes(';'))) separator = ';';
  else if (digits.some((l) => /,\s/.test(l))) separator = /,\s+/;
  else if (digits.some((l) => /\s/.test(l))) separator = /\s+/;
  // Ein Komma trennt Spalten, wenn es weder Dezimal- noch Tausenderzeichen sein kann.
  else if (digits.some((l) => l.includes(',') && !GROUPS[','].test(l) && !GROUPS['.'].test(l) && (local === '.' || !NUMBER.test(l.replace(',', '.'))))) separator = ',';
  let table = lines.map((l) => l.split(separator).map((c) => c.trim()));
  if (table.length === 1 && table[0]!.length > 2) table = table[0]!.filter(Boolean).map((c) => [c]);
  const cells = table.flat().filter((c) => /^[\d.,e+-]+$/i.test(c));
  const decimal = separator === ',' ? '.' : decimalOf(cells, local);
  const rows = table.map((r) => r.map((c) => (c ? toNumber(c, decimal) : ''))).filter((r): r is string[] => r.every((c) => c !== null) && r.some(Boolean));
  const unclear = cells.some((c) => c.split(other(decimal)).length === 2 && GROUPS[other(decimal)].test(c)) && !cells.some((c) => c.includes(decimal));
  return { rows, skipped: table.length - rows.length, thousands: unclear ? other(decimal) : null };
}
