import { signal } from '@preact/signals';

export interface NumberFormat {
  decimal: ',' | '.';
  /** Tausender mit schmalem Leerzeichen trennen. */
  group: boolean;
  /** norm: bis zehn Stellen; fix: feste Nachkommastellen; sci: Zehnerpotenz; eng: Zehnerpotenz in Dreierschritten. */
  mode: 'norm' | 'fix' | 'sci' | 'eng';
  digits: number;
}
export const NORMAL: NumberFormat = { decimal: ',', group: false, mode: 'norm', digits: 2 };
export const numberFormat = signal<NumberFormat>(NORMAL);

const THIN = '\u202f';

/** Kaufmännisch auf n Ziffern runden; exp ist die Zehnerpotenz der ersten Ziffer. */
function cut(digits: string, exp: number, n: number): { digits: string; exp: number } {
  if (n < 0) return { digits: '', exp };
  if (digits.length <= n) return { digits: digits.padEnd(n, '0'), exp };
  const up = digits[n]! >= '5';
  if (n === 0) return up ? { digits: '1', exp: exp + 1 } : { digits: '', exp };
  const r = (BigInt(digits.slice(0, n)) + (up ? 1n : 0n)).toString();
  return r.length > n ? { digits: r, exp: exp + 1 } : { digits: r.padStart(n, '0'), exp };
}

/** Zerlegt eine Zahl nach dem eingestellten Format in Vorzeichen, Mantisse und Exponent. */
function parts(v: string, f: NumberFormat): { sign: string; mantissa: string; exponent: number | null } {
  const m = /^(-?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(v.trim());
  if (!m) return { sign: '', mantissa: v, exponent: null };
  const zeros = f.mode === 'norm' || f.digits === 0 ? '0' : `0${f.decimal}${'0'.repeat(f.digits)}`;
  const all = m[2]! + m[3]!;
  const lead = all.search(/[1-9]/);
  if (lead < 0) return { sign: '', mantissa: zeros, exponent: null };
  const sign = m[1]!;
  const exp0 = Number(m[4] ?? 0) + m[2]!.length - 1 - lead;
  const raw = all.slice(lead);
  /** Setzt das Dezimalzeichen nach der Stelle 10^0, wenn die erste Ziffer bei 10^e steht. */
  const place = (digits: string, e: number, trim: boolean): string => {
    const whole = e < 0 ? '0' : digits.slice(0, e + 1).padEnd(e + 1, '0');
    let rest = e < 0 ? '0'.repeat(-e - 1) + digits : digits.slice(e + 1);
    if (trim) rest = rest.replace(/0+$/, '');
    const grouped = f.group && whole.length > 4 ? whole.replace(/\B(?=(\d{3})+$)/g, THIN) : whole;
    return rest ? `${grouped}${f.decimal}${rest}` : grouped;
  };
  if (f.mode === 'norm') {
    const { digits, exp } = cut(raw, exp0, 10);
    if (exp >= 10 || exp < -4) return { sign, mantissa: place(digits, 0, true), exponent: exp };
    return { sign, mantissa: place(digits, exp, true), exponent: null };
  }
  if (f.mode === 'fix' && exp0 < 12) {
    const { digits, exp } = cut(raw, exp0, exp0 + 1 + f.digits);
    if (!digits) return { sign: '', mantissa: zeros, exponent: null };
    const mantissa = place(digits, exp, false);
    // Beim Aufrunden von 0,005 auf 0,01 ist eine Null zu viel oder zu wenig möglich.
    const want = f.digits ? mantissa.indexOf(f.decimal) + 1 + f.digits : mantissa.length;
    return { sign, mantissa: mantissa.padEnd(want, '0').slice(0, want), exponent: null };
  }
  const shift = (e: number) => (f.mode === 'eng' ? ((e % 3) + 3) % 3 : 0);
  const r = cut(raw, exp0, shift(exp0) + 1 + f.digits);
  const s = shift(r.exp);
  const mantissa = place(r.digits.padEnd(s + 1 + f.digits, '0').slice(0, s + 1 + f.digits), s, false);
  return { sign, mantissa, exponent: r.exp - s || null };
}

export type Approx = [re: string, im: string];
const isZero = (mantissa: string) => /^[0.,]*$/.test(mantissa);

function render([re, im]: Approx, f: NumberFormat, one: (v: string) => string): string {
  if (isZero(parts(im, f).mantissa)) return one(re);
  const size = one(im.replace(/^-/, ''));
  const unit = `${size === '1' ? '' : size}i`;
  const minus = im.startsWith('-');
  if (isZero(parts(re, f).mantissa)) return (minus ? '−' : '') + unit;
  return one(re) + (minus ? '−' : '+') + unit;
}

/** Näherungswert als Text im eingestellten Zahlenformat. */
export const approxText = (a: Approx, f = numberFormat.value): string =>
  render(a, f, (v) => {
    const { sign, mantissa, exponent } = parts(v, f);
    return `${sign ? '−' : ''}${mantissa}${exponent === null ? '' : `·10^${String(exponent).replace('-', '−')}`}`;
  });

export const approxLatex = (a: Approx, f = numberFormat.value): string =>
  render(a, f, (v) => {
    const { sign, mantissa, exponent } = parts(v, f);
    return `${sign}${mantissa.replace(',', '{,}').replaceAll(THIN, '\\,')}${exponent === null ? '' : `\\cdot10^{${exponent}}`}`;
  }).replaceAll('−', '-');

/** Gespeichertes LaTeX so zeigen, wie es eingestellt ist: mit Punkt trennt das Komma die Werte, mit Komma das Semikolon. */
export const localLatex = (latex: string): string =>
  numberFormat.value.decimal === '.' ? latex.replaceAll('{,}', '.').replace(/(?<!\\);/g, ',') : latex.replace(/(\d)\.(?=\d)/g, '$1{,}');
