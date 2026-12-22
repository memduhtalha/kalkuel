import { MathfieldElement } from 'mathlive';
import 'mathlive/fonts.css';
import 'mathlive/static.css';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { focusNow, pickPlaceholder, resetTyping, toIntegrand } from './field';
import { getField, setField } from './target';

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;
MathfieldElement.decimalSeparator = ',';
MathfieldElement.locale = 'de';

const NAMES = ['ggT', 'kgV', 'mod', 'nCr', 'nPr', 'runden', 'ganz', 'vereinfachen', 'ausmult', 'faktor', 'Re', 'Im', 'Arg', 'konj',
  'arsinh', 'arcosh', 'artanh', 'abrunden', 'aufrunden', 'sgn', 'min', 'max', 'zufall', 'istprim',
  'gcd', 'lcm', 'round', 'trunc', 'floor', 'ceil', 'random', 'isprime', 'simplify', 'expand', 'factor', 'conj', 'arg'];

/** Leere Grenzen am Integral bedeuten: Stammfunktion. */
export const readLatex = (raw: string): string =>
  raw.replace(/\\int_\{?\\placeholder\{\}\}?\^\{?\\placeholder\{\}\}?/g, '\\int ').replace(/\\int\^\{?\\placeholder\{\}\}?_\{?\\placeholder\{\}\}?/g, '\\int ');

interface Props {
  value: string;
  label: string;
  hint?: string;
  focus?: boolean;
  onInput: (latex: string) => void;
  onUp?: () => void;
}

export function MathInput({ value, label, hint, focus, onInput, onUp }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement>(undefined);
  const live = useRef({ onInput, onUp });
  live.current = { onInput, onUp };
  /** Was das Feld zuletzt selbst gemeldet hat. */
  const reported = useRef(value);

  useEffect(() => {
    const f = new MathfieldElement();
    f.mathVirtualKeyboardPolicy = 'manual';
    f.smartFence = true;
    // Sonst springt der Cursor nach einer Ziffer aus der Hochzahl und aus 2^10 wird 2¹·0.
    f.smartSuperscript = false;
    f.popoverPolicy = 'off';
    f.environmentPopoverPolicy = 'off';
    f.placeholderSymbol = '▢';
    f.ariaLabel = label;
    host.current!.append(f);
    f.menuItems = [];
    f.inlineShortcuts = {
      ...f.inlineShortcuts,
      ...Object.fromEntries(NAMES.map((n) => [n, `\\operatorname{${n}}`])),
      Ans: '\\mathrm{Ans}', ans: '\\mathrm{Ans}', wurzel: '\\sqrt{#?}', '*': '\\cdot', '->': '\\to',
      abs: '\\left|#?\\right|', betrag: '\\left|#?\\right|', asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan', int: '\\int_{#?}^{#?}#?\\,\\mathrm{d}x',
      log: '\\log', lg: '\\log', sum: '\\sum_{k=#?}^{#?}(#?)', prod: '\\prod_{k=#?}^{#?}(#?)', lim: '\\lim_{x\\to #?}(#?)',
    };
    f.value = value;
    let integrals = 0;
    f.addEventListener('input', () => {
      const count = f.value.split('\\int_{\\placeholder{}}^{\\placeholder{}}\\placeholder{}').length;
      if (count > integrals && integrals > 0) toIntegrand(f);
      integrals = count;
      if (!f.value) resetTyping();
      reported.current = f.value;
      live.current.onInput(f.value);
    });
    integrals = 1;
    f.addEventListener('click', (e) => { resetTyping(); pickPlaceholder(f, e.clientX, e.clientY); }, true);
    f.addEventListener('focusin', () => setField(f));
    f.addEventListener('move-out', (e) => {
      if (e.detail.direction === 'upward' && live.current.onUp) {
        e.preventDefault();
        live.current.onUp();
      }
    });
    field.current = f;
    if (focus || !getField()) setField(f);
    if (focus) requestAnimationFrame(() => focusNow(f));
    return () => {
      f.remove();
      setField(null);
    };
  }, []);

  // Nur Werte von außen kommen ins Feld. Was es selbst gemeldet hat, nie: beim schnellen Tippen ist es schon weiter.
  useLayoutEffect(() => {
    const f = field.current;
    if (!f || value === reported.current) return;
    reported.current = value;
    if (f.value !== value) f.setValue(value, { silenceNotifications: true });
  }, [value]);

  return (
    <div class="math-input" ref={host}>
      {hint && !value && <span class="hint">{hint}</span>}
    </div>
  );
}
