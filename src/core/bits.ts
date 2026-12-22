export type Width = 8 | 16 | 32 | 64;
export type Base = 2 | 8 | 10 | 16;

/** Schneidet auf die Wortbreite zu; das Ergebnis ist das Bitmuster ohne Vorzeichen. */
export const wrap = (v: bigint, width: Width): bigint => BigInt.asUintN(width, v);

/** Andere Wortbreite; mit Vorzeichen bleibt der Zahlenwert beim Verbreitern erhalten. */
export const resizeTo = (v: bigint, from: Width, to: Width, signed: boolean): bigint => wrap(signed ? BigInt.asIntN(from, v) : v, to);

/** Liest eine Zahl in einer Basis. null: ungültig oder passt nicht in die Wortbreite. */
export function parseBase(text: string, base: Base, width: Width): bigint | null {
  const s = text.replace(/[\s_]/g, '').replace('−', '-').toLowerCase().replace(/^0[xbo]/, '');
  const digits = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^-?\d+$/, 16: /^[0-9a-f]+$/ }[base];
  if (!digits.test(s)) return null;
  const v = base === 10 ? BigInt(s) : BigInt({ 2: '0b', 8: '0o', 16: '0x' }[base] + s);
  if (v >= 1n << BigInt(width) || v < -(1n << BigInt(width - 1))) return null;
  return wrap(v, width);
}

export function formatBase(v: bigint, base: Base, width: Width, signed: boolean): string {
  if (base === 10) return (signed ? BigInt.asIntN(width, v) : v).toString().replace('-', '−');
  const s = v.toString(base).toUpperCase();
  if (base === 8) return s;
  return (base === 2 ? s.padStart(width, '0') : s).replace(/\B(?=(.{4})+$)/g, ' ');
}
