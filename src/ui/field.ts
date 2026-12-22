import type { MathfieldElement } from 'mathlive';

/** Eigene Eingaberegeln für das Formelfeld. MathLive allein lässt )-Tasten, Tab und Klicks oft an der falschen Stelle landen. */
const EMPTY = '\\placeholder{}';

/** Fokus sofort setzen. MathLive selbst tut es erst nach etwa 60 ms, bis dahin gingen getippte Zeichen verloren. */
export function focusNow(f: MathfieldElement): void {
  f.focus();
  f.shadowRoot?.querySelector<HTMLElement>('[part=keyboard-sink]')?.focus();
}

/** Positionen der leeren Kästchen. */
export function placeholders(f: MathfieldElement): number[] {
  if (!f.value.includes('\\placeholder')) return [];
  const out: number[] = [];
  for (let i = 0; i < f.lastOffset; i++) if (f.getValue(i, i + 1) === EMPTY) out.push(i);
  return out;
}
const select = (f: MathfieldElement, i: number) => (f.selection = { ranges: [[i, i + 1]], direction: 'forward' });

/** Zum nächsten leeren Kästchen, am Ende wieder von vorn. false: es gibt keins. */
export function nextPlaceholder(f: MathfieldElement, step: 1 | -1 = 1): boolean {
  const all = placeholders(f);
  if (!all.length) return false;
  const next = step === 1 ? (all.find((i) => i >= f.position) ?? all[0]!) : (all.findLast((i) => i + 1 < f.position) ?? all.at(-1)!);
  f.focus();
  select(f, next);
  return true;
}

/** Nach dem Einfügen eines Integrals in den Integranden; die Grenzen erreicht man mit OK oder Tab. */
export function toIntegrand(f: MathfieldElement): void {
  const all = placeholders(f);
  const here = all.findIndex((i) => i + 1 === f.position);
  const target = all[here + 2];
  if (here >= 0 && target !== undefined) select(f, target);
}

/** Ein Klick auf oder knapp neben ein leeres Kästchen wählt es aus. */
export function pickPlaceholder(f: MathfieldElement, x: number, y: number): void {
  let best = -1;
  let least = 9;
  for (const i of placeholders(f)) {
    const b = f.getElementInfo(i + 1)?.bounds;
    if (!b) continue;
    const d = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
    if (d < least) [best, least] = [i, d];
  }
  if (best >= 0) select(f, best);
}

/** Eins nach rechts; der unsichtbare Abstand der gemischten Zahl wird übersprungen. */
export function moveRight(f: MathfieldElement): void {
  const mixed = f.getValue(f.position, f.position + 1) === '\\!';
  f.executeCommand('moveToNextChar');
  if (!mixed) return;
  const next = placeholders(f).find((i) => i >= f.position);
  if (next !== undefined) select(f, next);
}

/** Offene Klammern dieser Eingabe. 'box': gehört zu √ oder |…|, die selbst schon Klammer sind. */
let open: ('box' | 'paren')[] = [];
let boxAt = -1;
let mixed = false;
export const resetTyping = () => { open = []; boxAt = -1; mixed = false; };
const digitBefore = (f: MathfieldElement) => /^\d$/.test(f.getValue(f.position - 1, f.position));

/** Behandelt eine getippte Taste selbst. true: MathLive soll sie nicht mehr bekommen. */
export function typeKey(f: MathfieldElement, key: string): boolean {
  if (key.length > 1) {
    if (key.startsWith('Arrow') || key === 'Home' || key === 'End') resetTyping();
    if (key === 'ArrowRight' && f.getValue(f.position, f.position + 1) === '\\!') { moveRight(f); return true; }
    return false;
  }
  if (key === ' ') {
    mixed = digitBefore(f);
    return true;
  }
  if (mixed && /\d/.test(key)) {
    // „2 1/3“ ist die gemischte Zahl 2⅓ und nicht 21/3.
    mixed = false;
    f.insert('\\!\\frac{#?}{#?}', { format: 'latex', selectionMode: 'placeholder' });
    f.insert(key, { selectionMode: 'after' });
    numerator = f.position;
    return true;
  }
  mixed = false;
  if (key === '/' && numerator >= 0 && f.position >= numerator) {
    numerator = -1;
    return nextPlaceholder(f);
  }
  if (!/\d/.test(key)) numerator = -1;
  if (key === '(') {
    // Direkt nach der ersten Klammer ist das Kästchen noch leer: die zweite ist dann eine echte.
    const again = open.at(-1) === 'box' && f.position === boxAt;
    const inBox = !again && f.getValue(f.selection) === EMPTY && /(\\sqrt(\[[^\]]*\])?\{|\\left\||\\vert)\s*$/.test(before(f));
    open.push(inBox ? 'box' : 'paren');
    if (inBox) boxAt = f.position;
    return inBox;
  }
  if (key === ')') {
    if (open.pop() !== 'box') return false;
    f.executeCommand('moveAfterParent');
    return true;
  }
  return false;
}
let numerator = -1;

/** Steht das ausgewählte Kästchen direkt in einer Wurzel oder einem Betrag? */
function before(f: MathfieldElement): string {
  const at = f.position - 1;
  const index = placeholders(f).indexOf(at);
  let from = -1;
  for (let i = 0; i <= index; i++) from = f.value.indexOf(EMPTY, from + 1);
  return from < 0 ? '' : f.value.slice(0, from);
}
