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
const BASES: [Base, string][] = [[16, 'Hex'], [10, 'Dez'], [8, 'Okt'], [2, 'Bin']];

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
/** Schriftgröße in em: Kurzes steht groß da, lange Binärzahlen werden kleiner, solange man sie noch lesen kann. */
export const fitText = (n: number) => Math.max(0.9, Math.min(1.6, 27 / n));

export function Hex() {
  const { width: w, signed } = bits.value;
  const v = BigInt(bits.value.value);
  const now = typing.value;
  const bad = now !== null && now.text !== '' && parseBase(now.text, now.base, w) === null;
  const done = () => (textField() ? finish() : false);
  useEffect(() => onCommand({ clear: () => { if (pending.value) pending.value = null; set(0n); textField()?.select(); }, equals: done, ok: done }), []);
  useEffect(() => { document.querySelector<HTMLInputElement>('.hex [data-base="10"]')?.focus(); return () => { hexKeys.value = false; pending.value = null; }; }, []);
  const op = (sign: string) => ({ label: sign, act: () => join(sign), on: pending.value?.sign === sign });
  const next = WIDTHS[(WIDTHS.indexOf(w) + 1) % 4]!;
  const rare = (name: string, act: () => void, on = false) => ({ label: name, act, on, more: true });
  useSoft([
    op('AND'), op('OR'), op('XOR'),
    rare(t('Alle Bits umdrehen (NOT)'), () => set(~v)), rare(t('Auf {n} Bit umstellen', { n: next }), () => setWidth(next)),
    rare(t('Mit Vorzeichen'), () => { bits.value = { ...bits.value, signed: !signed }; typing.value = null; }, signed),
    rare(t('Nach links schieben'), () => set(v << 1n)), rare(t('Nach rechts schieben'), () => set((signed ? BigInt.asIntN(w, v) : v) >> 1n)),
    rare(t('Zahl dazuzählen'), () => join('+')), rare(t('Zahl abziehen'), () => join('−')), rare(t('Plus und minus tauschen'), () => set(-v)),
  ]);

  const range = signed ? t('{a} bis {b}', { a: `−${1n << BigInt(w - 1)}`, b: String((1n << BigInt(w - 1)) - 1n) }) : t('{a} bis {b}', { a: '0', b: String((1n << BigInt(w)) - 1n) });
  const digits = { 2: t('0 und 1'), 8: t('0 bis 7'), 10: '', 16: t('0 bis 9 und A bis F') };
  const per = Math.min(16, w);
  const rows = Array.from({ length: Math.ceil(w / 16) }, (_, r) => Array.from({ length: per }, (_, i) => w - 1 - r * 16 - i));
  const p = pending.value;
  return (
    <div class={`view hex${w > 32 ? ' long' : ''}`}>
      {BASES.map(([base, name]) => {
        const text = now?.base === base ? now.text : formatBase(v, base, w, signed);
        // 64 Binärziffern passen in keine Zeile: Solange man nicht hineinschreibt, stehen sie in zweien.
        const halves = base === 2 && w === 64 && now?.base !== 2 ? [text.slice(0, 39), text.slice(40)] : null;
        return (
          <label class={`base${now?.base === base && bad ? ' bad' : ''}${halves ? ' two' : ''}`} key={base}>
            <span>{t(name)}</span>
            <input type="text" data-base={base} data-only={base === 16 ? 'hex' : 'number'} spellcheck={false} value={text} style={{ fontSize: `${fitText(text.length)}em` }}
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
            {halves && <span class="halves" aria-hidden="true">{halves.map((h, i) => <span key={i}>{h}</span>)}</span>}
          </label>
        );
      })}
      <p class={bad ? 'error' : 'note'} role="status">
        {bad ? <>{w} Bit: {now!.base === 10 ? range : t('nur {digits}, höchstens {n} Bit', { digits: digits[now!.base], n: w })}</>
          : p ? <b>{formatBase(BigInt(p.before), 10, w, signed)} {p.sign} …</b>
          : <>{w} Bit{signed && `, ${t('mit Vorzeichen')}`}</>}
      </p>
      <div class={`bits${w > 16 ? ' many' : ''}`}>
        {rows.map((row) => (
          <div class="bitrow" key={row[0]} style={{ '--n': row.length }}>
            {row.map((b) => {
              const on = (v >> BigInt(b)) & 1n;
              return <button key={b} class={`${on ? 'on' : ''}${b % 4 === 3 && b !== row[0] ? ' gap' : ''}`} aria-pressed={!!on} aria-label={`Bit ${b}`} onClick={() => set(v ^ (1n << BigInt(b)))}>{String(on)}<small>{b}</small></button>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
