import type { MathfieldElement } from 'mathlive';

/** Eigene Eingaberegeln für das Formelfeld. MathLive allein lässt )-Tasten, Tab und Klicks oft an der falschen Stelle landen. */
const EMPTY = '\\placeholder{}';

/** Fokus sofort setzen. MathLive selbst tut es erst nach etwa 60 ms, bis dahin gingen getippte Zeichen verloren. */
export function focusNow(f: MathfieldElement): void {
  f.focus();
  f.shadowRoot?.querySelector<HTMLElement>('[part=keyboard-sink]')?.focus();
}

/**
 * Eine Taste, die noch neben dem Feld ankam, dem Feld nachreichen, damit schon der erste Buchstabe für Kürzel wie sin und abs zählt.
 * true: das Feld hat sie ganz verarbeitet. Sonst schreibt der Browser das Zeichen wie immer selbst hinein.
 */
export function relayKey(f: MathfieldElement, e: KeyboardEvent): boolean {
  const copy = new KeyboardEvent('keydown', { key: e.key, code: e.code, shiftKey: e.shiftKey, cancelable: true });
  f.shadowRoot?.querySelector('[part=keyboard-sink]')?.dispatchEvent(copy);
  return copy.defaultPrevented;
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

/**
 * Was beim Tippen gerade offen ist, von außen nach innen. 'box': Klammer von √( oder abs(, die selbst schon Klammer sind.
 * 'pow' und 'frac': Hochzahl und Nenner nach ^ und /. Wie auf Papier enden sie beim nächsten Rechenzeichen:
 * 1/2+1/3 ist ½ + ⅓. Mit den Tasten am Gehäuse bleibt der Cursor dagegen im Kästchen, bis man → drückt.
 */
let open: ('box' | 'paren' | 'pow' | 'frac')[] = [];
let boxAt = -1;
let mixed = false;
export const resetTyping = () => { open = []; boxAt = -1; mixed = false; };
/** Nach einer Tottaste wie ^ schreibt die App selbst; die Hochzahl ist trotzdem getippt. */
export const typedPower = () => void open.push('pow');
/** Verlässt alle Hochzahlen und Nenner bis zur letzten offenen Klammer. */
function leave(f: MathfieldElement): void {
  while (open.at(-1) === 'pow' || open.at(-1) === 'frac') {
    open.pop();
    f.executeCommand('moveAfterParent');
  }
}
/** Steht der Cursor in einem Kästchen, in dem noch nichts steht? Die leere Hochzahl zeigt MathLive ohne Platzhalter. */
const inEmptyBox = (f: MathfieldElement) => f.getValue(f.selection) === EMPTY || (f.value.includes('^{}') && f.getValue(f.position - 1, f.position) === '');

/** 3/4/2: der Bruch vor dem Cursor wird Zähler. MathLive nähme ihn von selbst nicht. */
function divideFraction(f: MathfieldElement): boolean {
  const end = f.position;
  for (let i = end - 1; i >= 0; i--) {
    if (!f.getValue(i, end).startsWith('\\frac')) continue;
    f.selection = { ranges: [[i, end]], direction: 'forward' };
    f.insert('\\frac{#@}{#?}', { format: 'latex', selectionMode: 'placeholder' });
    open.push('frac');
    return true;
  }
  return false;
}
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
  // Ein Zähler beginnt nie mit 0: „1 000“ ist tausend.
  if (mixed && /[1-9]/.test(key)) {
    // „2 1/3“ ist die gemischte Zahl 2⅓ und nicht 21/3.
    mixed = false;
    f.insert('\\!\\frac{#?}{#?}', { format: 'latex', selectionMode: 'placeholder' });
    f.insert(key, { selectionMode: 'after' });
    numerator = f.position;
    return true;
  }
  mixed = false;
  if (/\d/.test(key)) {
    // 1e5 und 2,5e-3 wie überall in der Technik: aus dem e wird sichtbar ·10^
    const p = f.position;
    const sign = f.getValue(p - 1, p) === '-' ? 1 : 0;
    if (/^(e|E|\\exponentialE|\\mathrm\{e\})$/.test(f.getValue(p - 1 - sign, p - sign).trim()) && p - 2 - sign >= 0 && /^\d$/.test(f.getValue(p - 2 - sign, p - 1 - sign))) {
      f.selection = { ranges: [[p - 1 - sign, p]], direction: 'forward' };
      f.insert(`\\cdot10^{${sign ? '-' : ''}#?}`, { format: 'latex', selectionMode: 'placeholder' });
      f.insert(key, { format: 'latex', selectionMode: 'after' });
      open.push('pow');
      return true;
    }
  }
  if (key === '/' && numerator >= 0 && f.position >= numerator) {
    numerator = -1;
    open.push('frac');
    return nextPlaceholder(f);
  }
  if (!/\d/.test(key)) numerator = -1;
  // Ein Minus am Anfang des Kästchens ist ein Vorzeichen: 2^-3.
  if (/^[-+*/·×:;=<>]$/.test(key) && !inEmptyBox(f)) {
    const fraction = key === '/' && open.at(-1) === 'frac';
    leave(f);
    if (fraction && divideFraction(f)) return true;
  }
  if (key === '^') open.push('pow');
  if (key === '/') open.push('frac');
  if (key === '(') {
    // Direkt nach der ersten Klammer ist das Kästchen noch leer: die zweite ist dann eine echte.
    const again = open.at(-1) === 'box' && f.position === boxAt;
    const inBox = !again && f.getValue(f.selection) === EMPTY && /(\\sqrt(\[[^\]]*\])?\{|\\left\||\\vert)\s*$/.test(before(f));
    open.push(inBox ? 'box' : 'paren');
    if (inBox) boxAt = f.position;
    return inBox;
  }
  if (key === ')') {
    leave(f);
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
