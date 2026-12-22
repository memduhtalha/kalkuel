import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { type Base, formatBase, parseBase, resizeTo, type Width, wrap } from '../../core/bits';
import { bits, say } from '../state';
import { onCommand, textField } from '../target';

/** Was gerade getippt wird; darf auch unfertig oder falsch sein. */
const typing = signal<{ base: Base; text: string; before: string } | null>(null);
const BASES: [Base, string][] = [[10, 'Dez'], [16, 'Hex'], [8, 'Okt'], [2, 'Bin']];

const set = (v: bigint) => { bits.value = { ...bits.value, value: wrap(v, bits.value.width).toString() }; typing.value = null; };

function setWidth(to: Width): void {
  const { width, signed, value } = bits.value;
  const v = BigInt(value);
  const next = resizeTo(v, width, to, signed);
  const same = signed ? BigInt.asIntN(to, next) === BigInt.asIntN(width, v) : next === v;
  if (!same) say(`Auf ${to} Bit gekürzt`);
  bits.value = { value: next.toString(), width: to, signed };
  typing.value = null;
}

export function Hex() {
  const { width: w, signed } = bits.value;
  const v = BigInt(bits.value.value);
  const t = typing.value;
  const bad = t !== null && t.text !== '' && parseBase(t.text, t.base, w) === null;
  useEffect(() => onCommand({ clear: () => { set(0n); textField()?.select(); }, equals: () => (typing.value = null), ok: () => (typing.value = null) }), []);
  useEffect(() => document.querySelector<HTMLInputElement>('.hex input')?.focus(), []);

  const range = signed ? `−${1n << BigInt(w - 1)} bis ${(1n << BigInt(w - 1)) - 1n}` : `0 bis ${(1n << BigInt(w)) - 1n}`;
  const digits = { 2: '0 und 1', 8: '0 bis 7', 10: 'ganze Zahlen', 16: '0 bis 9 und A bis F' };
  const rows = Array.from({ length: Math.ceil(w / 16) }, (_, r) => Array.from({ length: Math.min(16, w) }, (_, i) => w - 1 - r * 16 - i));
  return (
    <div class="view hex">
      <div class="bar">
        <span class="seg" role="group" aria-label="Wortbreite">
          {([8, 16, 32, 64] as Width[]).map((n) => <button key={n} aria-pressed={n === w} onClick={() => setWidth(n)}>{n} Bit</button>)}
        </span>
        <button class="chip" aria-pressed={signed} aria-label="Mit Vorzeichen" title="Mit Vorzeichen (Zweierkomplement)" onClick={() => { bits.value = { ...bits.value, signed: !signed }; typing.value = null; }}>±</button>
      </div>
      {BASES.map(([base, name]) => (
        <label class={`base${t?.base === base && bad ? ' bad' : ''}`} key={base}>
          <span>{name}</span>
          <input type="text" data-only="number" spellcheck={false} value={t?.base === base ? t.text : formatBase(v, base, w, signed)}
            onFocus={(e) => e.currentTarget.select()}
            onInput={(e) => {
              const text = e.currentTarget.value;
              const before = t?.before ?? bits.value.value;
              const n = parseBase(text, base, w);
              typing.value = { base, text, before };
              // Passt die Eingabe nicht, gilt wieder der Wert von vorher und kein halb getippter.
              bits.value = { ...bits.value, value: n === null ? before : n.toString() };
            }}
            onBlur={() => (typing.value = null)} />
        </label>
      ))}
      {bad && <p class="error" role="status">{w} Bit: {t!.base === 10 ? range : `nur ${digits[t!.base]}, höchstens ${w} Bit`}</p>}
      <div class={`bits${w > 16 ? ' many' : ''}`}>
        {rows.map((row) => (
          <div class="bitrow" key={row[0]} style={{ '--n': row.length }}>
            {w > 16 && <small>{row[0]}</small>}
            {row.map((b) => {
              const on = (v >> BigInt(b)) & 1n;
              return <button key={b} class={`${on ? 'on' : ''}${b % 8 === 7 && b !== row[0] ? ' gap' : ''}`} aria-pressed={!!on} title={`Bit ${b}, Wert 2^${b}`} aria-label={`Bit ${b}`} onClick={() => set(v ^ (1n << BigInt(b)))}>{String(on)}</button>;
            })}
          </div>
        ))}
      </div>
      <div class="bar ops">
        <button onClick={() => set(v << 1n)} title="Um ein Bit nach links schieben">« 1</button>
        <button onClick={() => set((signed ? BigInt.asIntN(w, v) : v) >> 1n)} title="Um ein Bit nach rechts schieben">1 »</button>
        <button onClick={() => set(~v)} title="Alle Bits umdrehen">NOT</button>
        <button onClick={() => set(-v)} title="Zweierkomplement bilden">−x</button>
      </div>
    </div>
  );
}
