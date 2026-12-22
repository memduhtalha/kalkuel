import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { type Base, formatBase, parseBase, resizeTo, type Width, wrap } from '../../core/bits';
import { t } from '../../i18n';
import { useSoft } from '../soft';
import { bits, hexKeys, say } from '../state';
import { onCommand, textField } from '../target';
import './areas.css';

/** Was gerade getippt wird; darf auch unfertig oder falsch sein. */
const typing = signal<{ base: Base; text: string; before: string } | null>(null);
const BASES: [Base, string][] = [[10, 'Dez'], [16, 'Hex'], [8, 'Okt'], [2, 'Bin']];

const set = (v: bigint) => { bits.value = { ...bits.value, value: wrap(v, bits.value.width).toString() }; typing.value = null; };

function setWidth(to: Width): void {
  const { width, signed, value } = bits.value;
  const v = BigInt(value);
  const next = resizeTo(v, width, to, signed);
  const same = signed ? BigInt.asIntN(to, next) === BigInt.asIntN(width, v) : next === v;
  if (!same) say(t('Auf {n} Bit gekürzt', { n: to }));
  bits.value = { value: next.toString(), width: to, signed };
  typing.value = null;
}

/** Zahl vor der Verknüpfung; nach der zweiten Zahl rechnet = beide zusammen. */
const pending = signal<{ sign: string; before: string } | null>(null);
const page = signal(0);
const OPS: Record<string, (a: bigint, b: bigint) => bigint> = { AND: (a, b) => a & b, OR: (a, b) => a | b, XOR: (a, b) => a ^ b, '+': (a, b) => a + b, '−': (a, b) => a - b };
function join(sign: string): void {
  finish();
  pending.value = { sign, before: bits.value.value };
  set(0n);
  requestAnimationFrame(() => textField()?.select());
}
function finish(): void {
  const p = pending.value;
  typing.value = null;
  if (p) { set(OPS[p.sign]!(BigInt(p.before), BigInt(bits.value.value))); pending.value = null; }
  requestAnimationFrame(() => textField()?.select());
}
const WIDTHS: Width[] = [8, 16, 32, 64];

export function Hex() {
  const { width: w, signed } = bits.value;
  const v = BigInt(bits.value.value);
  const now = typing.value;
  const bad = now !== null && now.text !== '' && parseBase(now.text, now.base, w) === null;
  const done = () => (textField() ? finish() : false);
  useEffect(() => onCommand({ clear: () => { if (pending.value) pending.value = null; set(0n); textField()?.select(); }, equals: done, ok: done }), []);
  useEffect(() => { document.querySelector<HTMLInputElement>('.hex input')?.focus(); return () => { hexKeys.value = false; pending.value = null; page.value = 0; }; }, []);
  const op = (sign: string) => ({ label: sign, act: () => join(sign), on: pending.value?.sign === sign });
  const flip = { label: t(['Mehr', 'Zurück'][page.value]!), act: () => { page.value = 1 - page.value; } };
  useSoft(page.value ? [
    { label: 'NOT', act: () => set(~v) }, { label: '−x', act: () => set(-v) }, { label: `${w} Bit`, act: () => setWidth(WIDTHS[(WIDTHS.indexOf(w) + 1) % 4]!) },
    { label: '±', act: () => { bits.value = { ...bits.value, signed: !signed }; typing.value = null; }, on: signed }, op('+'), flip,
  ] : [op('AND'), op('OR'), op('XOR'), { label: '« 1', act: () => set(v << 1n) }, { label: '1 »', act: () => set((signed ? BigInt.asIntN(w, v) : v) >> 1n) }, flip]);

  const range = signed ? t('{a} bis {b}', { a: `−${1n << BigInt(w - 1)}`, b: String((1n << BigInt(w - 1)) - 1n) }) : t('{a} bis {b}', { a: '0', b: String((1n << BigInt(w)) - 1n) });
  const digits = { 2: t('0 und 1'), 8: t('0 bis 7'), 10: '', 16: t('0 bis 9 und A bis F') };
  const per = Math.min(16, w);
  const rows = Array.from({ length: Math.ceil(w / 16) }, (_, r) => Array.from({ length: per }, (_, i) => w - 1 - r * 16 - i));
  const p = pending.value;
  return (
    <div class="view hex">
      {BASES.map(([base, name]) => (
        <label class={`base${now?.base === base && bad ? ' bad' : ''}`} key={base}>
          <span>{t(name)}</span>
          <input type="text" data-only={base === 16 ? 'hex' : 'number'} spellcheck={false} value={now?.base === base ? now.text : formatBase(v, base, w, signed)}
            onFocus={(e) => { e.currentTarget.select(); hexKeys.value = base === 16; }}
            onInput={(e) => {
              const text = e.currentTarget.value;
              const before = now?.before ?? bits.value.value;
              const n = parseBase(text, base, w);
              typing.value = { base, text, before };
              // Passt die Eingabe nicht, gilt wieder der Wert von vorher und kein halb getippter.
              bits.value = { ...bits.value, value: n === null ? before : n.toString() };
            }}
            onBlur={() => { typing.value = null; hexKeys.value = false; }} />
        </label>
      ))}
      <p class={bad ? 'error' : 'note'} role="status">
        {bad ? <>{w} Bit: {now!.base === 10 ? range : t('nur {digits}, höchstens {n} Bit', { digits: digits[now!.base], n: w })}</>
          : p ? <><b>{formatBase(BigInt(p.before), 10, w, signed)} {p.sign} …</b> {t('zweite Zahl, dann =')}</>
          : <>{w} Bit, {signed ? t('mit Vorzeichen') : t('ohne Vorzeichen')}</>}
      </p>
      <div class={`bits${w > 16 ? ' many' : ''}`}>
        {rows.map((row) => (
          <div class="bitrow" key={row[0]} style={{ '--n': row.length }}>
            {row.map((b) => {
              const on = (v >> BigInt(b)) & 1n;
              return <button key={b} class={`${on ? 'on' : ''}${b % 4 === 3 && b !== row[0] ? ' gap' : ''}`} aria-pressed={!!on} title={t('Bit {n}, Wert 2^{n}', { n: b })} aria-label={`Bit ${b}`} onClick={() => set(v ^ (1n << BigInt(b)))}>{String(on)}{b % 8 === 0 || b === row[0] ? <small>{b}</small> : null}</button>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
