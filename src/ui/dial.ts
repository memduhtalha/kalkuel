/** Zahlen in einer Rechnung drehen: welche Zahl, welche Stelle, neuer Wert. Arbeitet auf der Speicherform. */
export interface Dial { index: number; place: number }
export interface Token { from: number; to: number; text: string }

/** Alle Zahlen der Rechnung. Ziffern in Befehlen wie \log_{10} zählen mit, Namen und Einheiten wie l/100km nicht. */
export const numbers = (latex: string): Token[] => [...latex.matchAll(/\\mathrm\{[^{}]*\}|\d+(?:\{,\}\d+)?/g)].filter((m) => m[0][0] !== '\\').map((m) => ({ from: m.index, to: m.index + m[0].length, text: m[0] }));
const places = (t: Token) => t.text.split('{,}')[1]?.length ?? 0;

/** Schreibt Kurzformen aus: aus \frac17 wird \frac{1}{7}, sonst läse man die 17 als eine Zahl. */
export function braced(latex: string): string {
  /** Ende des Arguments ab `i`. */
  const end = (i: number): number => {
    if (latex[i] !== '{') return i + 1;
    let depth = 0;
    for (let k = i; k < latex.length; k++) if (latex[k] === '{') depth++; else if (latex[k] === '}' && --depth === 0) return k + 1;
    return latex.length;
  };
  const bare = new Set<number>();
  for (const m of latex.matchAll(/\\frac|\\sqrt(?:\[[^\]]*\])?|[_^]/g)) {
    let i = m.index + m[0].length;
    for (let k = m[0] === '\\frac' ? 2 : 1; k > 0; k--) { if (/\d/.test(latex[i] ?? '')) bare.add(i); i = end(i); }
  }
  return latex.split('').map((c, i) => (bare.has(i) ? `{${c}}` : c)).join('');
}

/** Beginnt bei der letzten Stelle der letzten Zahl. */
export function startDial(latex: string): Dial | null {
  const all = numbers(latex);
  const last = all.at(-1);
  return last ? { index: all.length - 1, place: 0 - places(last) } : null;
}

/** Dreht die Stelle 10^place um `by` weiter. Unter null geht es nicht, ein Minus gehört zur Rechnung und nicht zur Zahl. */
export function turn(latex: string, d: Dial, by: number): string {
  const t = numbers(latex)[d.index];
  if (!t) return latex;
  const digits = Math.max(places(t), -d.place);
  const [whole, rest = ''] = t.text.split('{,}');
  const value = BigInt(whole + rest.padEnd(digits, '0')) + BigInt(by) * 10n ** BigInt(d.place + digits);
  const text = (value < 0n ? 0n : value).toString().padStart(digits + 1, '0');
  const next = digits ? `${text.slice(0, -digits)}{,}${text.slice(-digits)}` : text;
  return latex.slice(0, t.from) + next + latex.slice(t.to);
}

/** Setzt für eine Zahl der Rechnung eine andere ein. */
export function replaceNumber(latex: string, index: number, text: string): string {
  const t = numbers(latex)[index];
  return t ? latex.slice(0, t.from) + text + latex.slice(t.to) : latex;
}

/** Eine Stelle nach links (gröber) oder rechts (feiner), höchstens sechs Nachkommastellen. */
export function shiftPlace(latex: string, d: Dial, step: 1 | -1): Dial {
  const t = numbers(latex)[d.index];
  if (!t) return d;
  const whole = t.text.split('{,}')[0]!.length;
  return { ...d, place: Math.max(-6, Math.min(whole, d.place + step)) };
}

export function otherNumber(latex: string, d: Dial, step: 1 | -1): Dial {
  const all = numbers(latex);
  const index = (d.index + step + all.length) % all.length;
  return { index, place: 0 - places(all[index]!) };
}

/** Die Rechnung mit hervorgehobener Stelle. */
export function shown(latex: string, d: Dial): string {
  const t = numbers(latex)[d.index];
  if (!t) return latex;
  let { text } = t;
  const have = places(t);
  if (d.place < 0 && -d.place > have) text = `${have ? text : `${text}{,}`}${'0'.repeat(-d.place - have)}`;
  const [whole, rest] = text.split('{,}') as [string, string | undefined];
  const padded = whole.padStart(d.place + 1, '0');
  const mark = (s: string, i: number) => `${s.slice(0, i)}\\class{dial}{${s[i]}}${s.slice(i + 1)}`;
  const out = d.place >= 0 ? mark(padded, padded.length - 1 - d.place) + (rest ? `{,}${rest}` : '') : `${whole}{,}${mark(rest!, -d.place - 1)}`;
  return `${latex.slice(0, t.from)}\\class{dialed}{${out}}${latex.slice(t.to)}`;
}
