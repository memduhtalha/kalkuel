/** Näherungswert mit zehn Stellen, als Text oder LaTeX. */
function parts(v: string): { sign: string; mantissa: string; exponent: number | null } {
  const m = /^(-?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(v.trim());
  if (!m) return { sign: '', mantissa: v, exponent: null };
  const all = m[2]! + m[3]!;
  const lead = all.search(/[1-9]/);
  if (lead < 0) return { sign: '', mantissa: '0', exponent: null };
  let exp = Number(m[4] ?? 0) + m[2]!.length - 1 - lead;
  let digits = all.slice(lead);
  if (digits.length > 10) {
    const up = digits[10]! >= '5';
    const cut = BigInt(digits.slice(0, 10)) + (up ? 1n : 0n);
    digits = cut.toString();
    if (digits.length > 10) exp++;
  }
  digits = digits.replace(/0+$/, '');
  const join = (a: string, b: string) => (b ? `${a},${b}` : a);
  if (exp >= 10 || exp < -4) return { sign: m[1]!, mantissa: join(digits[0]!, digits.slice(1)), exponent: exp };
  if (exp < 0) return { sign: m[1]!, mantissa: `0,${'0'.repeat(-exp - 1)}${digits}`, exponent: null };
  return { sign: m[1]!, mantissa: join(digits.slice(0, exp + 1).padEnd(exp + 1, '0'), digits.slice(exp + 1)), exponent: null };
}

export type Approx = [re: string, im: string];

function render([re, im]: Approx, one: (v: string) => string): string {
  if (parts(im).mantissa === '0') return one(re);
  const size = one(im.replace(/^-/, ''));
  const unit = `${size === '1' ? '' : size}i`;
  const minus = im.startsWith('-');
  if (parts(re).mantissa === '0') return (minus ? '−' : '') + unit;
  return one(re) + (minus ? '−' : '+') + unit;
}

export const approxText = (a: Approx): string =>
  render(a, (v) => {
    const { sign, mantissa, exponent } = parts(v);
    return `${sign ? '−' : ''}${mantissa}${exponent === null ? '' : `·10^${String(exponent).replace('-', '−')}`}`;
  });

export const approxLatex = (a: Approx): string =>
  render(a, (v) => {
    const { sign, mantissa, exponent } = parts(v);
    return `${sign}${mantissa.replace(',', '{,}')}${exponent === null ? '' : `\\cdot10^{${exponent}}`}`;
  }).replaceAll('−', '-');
