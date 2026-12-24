import type { Expr } from './ast';
import { type Angle, type Env, evalFast } from './fast';
import type { Approx } from './format';
import { tight } from './parse';
import { hasUnits } from './quantity';

/** Was man an einer Rechnung leicht übersieht: anderes Winkelmaß gemeint, oder ÷ anders gelesen als gedacht. */
export type Hint = { t: 'angle'; angle: Angle; approx: Approx } | { t: 'reading'; latex: string };

const kids = (e: Expr): Expr[] => Object.values(e).flat().filter((x): x is Expr => !!x && typeof x === 'object' && 't' in x);
export const some = (e: Expr, test: (x: Expr) => boolean): boolean => test(e) || kids(e).some((x) => some(x, test));
const TRIG = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc']);
const bare = (e: Expr): number => (e.t === 'num' ? Number(e.v) : e.t === 'neg' ? bare(e.x) : NaN);

function slip(e: Expr, angle: Angle): Angle | null {
  const inTrig = (test: (arg: Expr) => boolean) => some(e, (x) => x.t === 'fn' && TRIG.has(x.n) && test(x.a[0]!));
  // sin(30) in Rad meint meistens Grad, sin(π/2) in Grad fast immer Rad.
  if (angle === 'rad') return inTrig((a) => Number.isInteger(bare(a)) && bare(a) >= 10) ? 'deg' : null;
  return inTrig((a) => some(a, (x) => x.t === 'const' && x.n === 'pi') && !some(a, (x) => x.t === 'deg' || x.t === 'unit')) ? 'rad' : null;
}

/** `latex` ist genau der Text, aus dem `e` gelesen wurde. */
export function hints(e: Expr, latex: string, env: Env, angle: Angle): Hint[] {
  const out: Hint[] = [];
  const other = slip(e, angle);
  if (other) {
    const [a, b] = [evalFast(e, env, angle), evalFast(e, env, other)];
    if (Number.isFinite(b) && Math.abs(a - b) > 1e-9) out.push({ t: 'angle', angle: other, approx: [String(b), '0'] });
  }
  const spans: [number, number][] = [];
  some(e, (x) => { const at = tight.get(x); if (at && x.t === 'div' && !hasUnits(x.d)) spans.push(at); return false; });
  if (spans.length) {
    const text = spans.sort((a, b) => b[0] - a[0]).reduce((s, [from, to]) => `${s.slice(0, from)}\\left(${s.slice(from, to).trim()}\\right)${s.slice(to)}`, latex);
    out.push({ t: 'reading', latex: text });
  }
  return out;
}

/** Wie das spätere Ergebnis zum früheren steht. null: Der Vergleich sagt nichts. */
export function compare(before: number, now: number): { by: 'percent' | 'times'; value: number } | null {
  if (!before || !Number.isFinite(before) || !Number.isFinite(now) || before === now || now / before <= 0) return null;
  const ratio = now / before;
  return ratio >= 2.5 ? { by: 'times', value: Number(ratio.toPrecision(3)) } : { by: 'percent', value: Number(((ratio - 1) * 100).toPrecision(3)) };
}
