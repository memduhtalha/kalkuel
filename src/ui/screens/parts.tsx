import { useEffect, useRef, useState } from 'preact/hooks';
import { approxText, numberFormat } from '../../core/format';
import { t } from '../../i18n';

const LOCAL = /^([+\-−]?\d*)[.,](\d*(?:e[+-]?\d+)?)$/i;
/** Gespeicherte Eingabe mit dem eingestellten Dezimalzeichen, egal womit sie getippt wurde. */
export const localize = (text: string) => text.replace(LOCAL, `$1${numberFormat.value.decimal}$2`);
/** Zahl für Tabellenprogramme: gerundet, ohne Tausenderzeichen und mit einfachem Minus. */
export const plain = (v: number) => localize(String(Number(v.toPrecision(12))));
const norm = () => ({ ...numberFormat.value, mode: 'norm' as const });
/** Kurze Zahl für Achsen und Beschriftungen, unabhängig von festen Nachkommastellen. */
export const short = (v: number, digits = 6) => approxText([String(Number(v.toPrecision(digits))), '0'], norm());

/** Zahl im eingestellten Format, Zehnerpotenzen mit echter Hochzahl. */
export function Num({ v, count = false }: { v: number; count?: boolean }) {
  if (Number.isNaN(v)) return <span aria-label={t('nicht definiert')} title={t('nicht definiert')}>–</span>;
  if (!Number.isFinite(v)) return <>{v < 0 ? '−∞' : '∞'}</>;
  const [mantissa, exponent] = approxText([String(v), '0'], count ? norm() : numberFormat.value).split('^');
  return <>{mantissa}{exponent && <sup>{exponent}</sup>}</>;
}

interface FieldProps {
  value: string;
  onInput: (text: string) => void;
  label: string;
  bad?: boolean;
  /** Nur Zahlen; sonst schreiben auch π und die Funktionstasten hinein. */
  number?: boolean;
  placeholder?: string;
  id?: string;
}
/** Zahlenfeld, in das auch die Tasten am Gehäuse schreiben. */
export function Field({ value, onInput, label, bad, number = true, placeholder, id }: FieldProps) {
  const [active, setActive] = useState(false);
  return (
    <input type="text" data-only={number ? 'number' : undefined} data-decimal={numberFormat.value.decimal} data-field={id} spellcheck={false} autocomplete="off"
      value={active ? value : localize(value)} placeholder={placeholder} aria-label={label} title={label} aria-invalid={bad || undefined}
      onFocus={(e) => { setActive(true); e.currentTarget.select(); }} onBlur={() => setActive(false)} onInput={(e) => onInput(e.currentTarget.value)} />
  );
}

/** Breite eines Elements in CSS-Pixeln, damit Schrift in Diagrammen überall gleich groß ist. */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(() => ref.current && setWidth(ref.current.clientWidth));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Zum nächsten Eingabefeld in `root`. false: es war schon das letzte. */
export function nextInput(root: ParentNode, focus: (el: HTMLElement) => void): boolean {
  const all = [...root.querySelectorAll<HTMLElement>('math-field, input[type=text]')];
  const next = all.indexOf(document.activeElement as HTMLElement) + 1;
  const el = all[next % all.length];
  if (el) focus(el);
  return next < all.length;
}
