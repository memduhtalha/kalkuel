import { MathfieldElement } from 'mathlive';
import 'mathlive/fonts.css';
import 'mathlive/static.css';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { focusNow, pickPlaceholder, resetTyping, toIntegrand } from './field';
import { localLatex, numberFormat } from '../core/format';
import { canonical } from '../core/parse';
import { findUnit, type Place, typedUnit } from '../core/quantity';
import { lang } from '../i18n';
import { sheet, vars } from './state';
import { leave } from './act';
import { getField, native, setField, textField } from './target';

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

const NAMES = ['ggT', 'kgV', 'mod', 'nCr', 'nPr', 'runden', 'ganz', 'vereinfachen', 'ausmult', 'faktor', 'Re', 'Im', 'Arg', 'konj',
  'arsinh', 'arcosh', 'artanh', 'abrunden', 'aufrunden', 'sgn', 'min', 'max', 'zufall', 'istprim',
  'gcd', 'lcm', 'round', 'trunc', 'floor', 'ceil', 'random', 'isprime', 'simplify', 'expand', 'factor', 'conj', 'arg'];

/** Leere Grenzen am Integral bedeuten: Stammfunktion. */
export const readLatex = (raw: string): string =>
  raw.replace(/\\int_\{?\\placeholder\{\}\}?\^\{?\\placeholder\{\}\}?/g, '\\int ').replace(/\\int\^\{?\\placeholder\{\}\}?_\{?\\placeholder\{\}\}?/g, '\\int ');

/* Einheiten tippen. Welche Buchstaben wann eine Einheit sind, legt `typedUnit` fest. */

const char = (f: MathfieldElement, i: number) => (i > 0 ? f.getValue(i - 1, i) : '');
/** Endet das, was vor `p` steht, auf dieses Muster? Geht auch in Brüchen und Klammern. */
const endsWith = (f: MathfieldElement, p: number, pattern: RegExp) => Array.from({ length: Math.min(p, 12) }, (_, k) => pattern.exec(f.getValue(p - k - 1, p))).some((m) => m && (!m[1] || !!findUnit(m[1])));
const UNIT_END = /^\\mathrm\{([^{}]+)\}(?:\^(?:\d|\{-?\d+\}))?$/;
const inPower = (f: MathfieldElement, p = f.position) => (f as unknown as { _mathfield?: { model?: { at(i: number): { parentBranch?: unknown } | undefined } } })._mathfield?.model?.at(p)?.parentBranch === 'superscript';

/** Das Wort, das gerade entsteht. `ours`: MathLive kennt seine Buchstaben nicht mehr, wir schreiben es zu Ende. */
let word: { from: number; text: string; place: Place; ours: boolean } | null = null;
let spacedAt = -1;

function placeAt(f: MathfieldElement, p: number): Place | null {
  const spaced = spacedAt === p;
  if (/^\d$/.test(char(f, p))) return spaced ? 'space' : 'tight';
  if (spaced && endsWith(f, p, /^(?:\(.*\)|\\left\(.*\\right\)|\\frac.+|.*\^(?:\d|\{\d+\}))$/)) return 'space';
  if (char(f, p) === '\\to' && !f.value.includes('\\lim')) return 'target';
  return (char(f, p) === '/' || (char(f, p) === '\\cdot' && !spaced)) && endsWith(f, p - 1, UNIT_END) ? 'unit' : null;
}

/** Ersetzt alles ab `from` durch die Einheit; nach 10^3 gehört sie hinter die Hochzahl. */
function rewrite(f: MathfieldElement, from: number, latex: string, leaves = false): void {
  if (f.position > from) {
    f.selection = { ranges: [[from, f.position]], direction: 'forward' };
    f.executeCommand('deleteBackward');
  }
  if (leaves && inPower(f)) {
    f.executeCommand('moveAfterParent');
    resetTyping();
  }
  if (word) word.from = f.position;
  f.insert(latex, { format: 'latex', selectionMode: latex.includes('#') ? 'placeholder' : 'after' });
}

/** Buchstabe im Feld. true: erledigt, MathLive soll ihn nicht mehr bekommen. */
function typeLetter(f: MathfieldElement, key: string): boolean {
  const p = f.position;
  if ((key === 'C' || key === 'F') && char(f, p) === '\\degree') {
    word = null;
    rewrite(f, p - 1, `\\,\\mathrm{°${key}}`);
    return true;
  }
  if (!word || p !== (word.ours ? lastEnd : word.from + word.text.length)) {
    const place = f.selectionIsCollapsed ? placeAt(f, p) : null;
    spacedAt = -1;
    word = place && { from: p, text: '', place, ours: false };
  }
  if (!word) return false;
  word.text += key;
  const unit = typedUnit(word.text, word.place, Object.keys(vars.value));
  if (unit) rewrite(f, word.from, (word.place === 'tight' || word.place === 'space' ? '\\,' : '') + unit, true);
  else if (word.ours) {
    // „5 s“ war schon die Sekunde, nun wird es sin.
    const s = f.inlineShortcuts[word.text];
    rewrite(f, word.from, typeof s === 'string' ? s : (s?.value ?? word.text));
  } else return false;
  word.ours = true;
  lastEnd = f.position;
  return true;
}
let lastEnd = -1;

/** Nach einer Einheit bleibt der Schrägstrich in der Zeile: km/h. Für Klang und offene Kästchen zählt er als ÷. */
let slash = false;
// Beim Laden angemeldet, damit diese Regeln vor denen der App dran sind.
addEventListener('keydown', (e) => {
  const f = getField();
  if (!f || e.target !== f || sheet.value || textField() || !e.isTrusted) return;
  // Die Leertaste gilt nur für das Zeichen direkt danach.
  if (e.key === ' ') spacedAt = f.position;
  else if (!/^(\p{L}|Shift|Control|Alt|AltGraph)$/u.test(e.key)) spacedAt = -1;
  if (e.key.length === 1 && !/^\p{L}$/u.test(e.key)) word = null;
  if (e.key !== '/') return;
  let p = f.position;
  while (inPower(f, p)) p--;
  if (!endsWith(f, p, UNIT_END)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  slash = true;
  f.dispatchEvent(new KeyboardEvent('keydown', { key: ':', code: e.code, bubbles: true, composed: true, cancelable: true }));
  slash = false;
}, true);
function unitKeys(f: MathfieldElement, e: KeyboardEvent): void {
  // 1 h 30 min: Lücke zwischen Einheit und nächster Zahl
  if (/^\d$/.test(e.key) && endsWith(f, f.position, UNIT_END) && !inPower(f)) f.insert('\\,', { format: 'latex', selectionMode: 'after' });
  if (slash) f.insert('/', { format: 'latex', selectionMode: 'after' });
  else if (e.ctrlKey !== e.altKey || e.metaKey || !/^\p{L}$/u.test(e.key) || !typeLetter(f, e.key)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}

/** ⌫ nimmt eine Einheit und Ans als Ganzes weg, sonst bliebe von km ein k übrig. */
function deleteUnit(f: MathfieldElement, e: InputEvent): void {
  if (!e.inputType?.startsWith('delete') || !f.selectionIsCollapsed) return;
  let [from, text] = [f.position, ''];
  for (let m; (m = /^\\mathrm\{(.+)\}$/.exec(char(f, from))); from--) text = m[1] + text;
  if (!findUnit(text) && text !== 'Ans') return;
  if (char(f, from) === '\\,') from--;
  if (f.position - from < 2) return;
  e.preventDefault();
  f.selection = { ranges: [[from, f.position]], direction: 'forward' };
  f.executeCommand('deleteBackward');
}

/** `value` und `onInput` nutzen die Speicherform (siehe `canonical`), das Feld zeigt das eingestellte Dezimalzeichen. */
interface Props {
  value: string;
  label: string;
  hint?: string;
  focus?: boolean;
  onInput: (latex: string) => void;
}

export function MathInput({ value, label, hint, focus, onInput }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement>(undefined);
  const live = useRef({ onInput });
  live.current = { onInput };
  /** Was das Feld zuletzt selbst gemeldet hat. */
  const reported = useRef(value);
  const { decimal } = numberFormat.value;
  const shownWith = useRef(decimal);
  MathfieldElement.decimalSeparator = decimal;
  MathfieldElement.locale = lang.value;

  // Vor dem ersten Bild, damit beim Wechsel in den Bereich kein Tastendruck ins Leere fällt.
  useLayoutEffect(() => {
    const f = new MathfieldElement();
    f.mathVirtualKeyboardPolicy = 'manual';
    f.smartFence = true;
    // Sonst springt der Cursor nach einer Ziffer aus der Hochzahl und aus 2^10 wird 2¹·0.
    f.smartSuperscript = false;
    f.popoverPolicy = 'off';
    f.environmentPopoverPolicy = 'off';
    f.placeholderSymbol = '▢';
    host.current!.append(f);
    f.menuItems = [];
    f.inlineShortcuts = {
      ...f.inlineShortcuts,
      ...Object.fromEntries(NAMES.map((n) => [n, `\\operatorname{${n}}`])),
      Ans: '\\mathrm{Ans}', ans: '\\mathrm{Ans}', wurzel: '\\sqrt{#?}', '*': '\\cdot', '->': '\\to',
      abs: '\\left|#?\\right|', betrag: '\\left|#?\\right|', asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan', int: '\\int_{#?}^{#?}#?\\,\\mathrm{d}x',
      log: '\\log', lg: '\\log', sum: '\\sum_{k=#?}^{#?}(#?)', prod: '\\prod_{k=#?}^{#?}(#?)', lim: '\\lim_{x\\to #?}(#?)',
    };
    // Sonst übernähme alles, was man nach km tippt, dessen aufrechte Schrift und würde Teil des Namens.
    f.onInsertStyle = () => ({});
    f.addEventListener('keydown', (e) => unitKeys(f, e), true);
    f.addEventListener('beforeinput', (e) => deleteUnit(f, e as InputEvent));
    f.value = localLatex(value);
    let integrals = 0;
    f.addEventListener('input', () => {
      const count = f.value.split('\\int_{\\placeholder{}}^{\\placeholder{}}\\placeholder{}').length;
      if (count > integrals && integrals > 0) toIntegrand(f);
      integrals = count;
      if (!f.value) resetTyping();
      reported.current = canonical(f.value);
      live.current.onInput(reported.current);
    });
    integrals = 1;
    f.addEventListener('click', (e) => { resetTyping(); pickPlaceholder(f, e.clientX, e.clientY); }, true);
    f.addEventListener('focusin', () => setField(f));
    // Am Rand geht es ins nächste Feld oder in den Verlauf. Kommt der Schritt vom Steuerkreuz, kümmert sich `arrow`.
    f.addEventListener('move-out', (e) => {
      e.preventDefault();
      const dir = ({ upward: 'up', downward: 'down', forward: 'right', backward: 'left' } as const)[e.detail.direction];
      if (native.value) leave(dir);
    });
    field.current = f;
    if (focus || !getField()) setField(f);
    // Liegt ein Blatt darüber, zum Beispiel die Begrüßung, behält es den Fokus.
    if (focus) requestAnimationFrame(() => { if (!sheet.value) focusNow(f); });
    return () => {
      // Nur das eigene Feld abmelden, ein anderes kann längst aktiv sein.
      if (getField() === f) setField(null);
      f.remove();
    };
  }, []);

  useEffect(() => { field.current!.ariaLabel = label; }, [label]);

  // Nur Werte von außen kommen ins Feld. Was es selbst gemeldet hat, nie: beim schnellen Tippen ist es schon weiter.
  useLayoutEffect(() => {
    const f = field.current;
    if (!f || (value === reported.current && decimal === shownWith.current)) return;
    reported.current = value;
    shownWith.current = decimal;
    const shown = localLatex(value);
    if (f.value !== shown) f.setValue(shown, { silenceNotifications: true });
  }, [value, decimal]);

  return (
    <div class="math-input" ref={host}>
      {hint && !value && <span class="hint"><span>{hint}</span></span>}
    </div>
  );
}
