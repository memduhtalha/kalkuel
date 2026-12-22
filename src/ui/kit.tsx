import type { ComponentChildren } from 'preact';

/**
 * Auswahl in einer Zeile: links der Name, rechts die Möglichkeiten. Mit dem Steuerkreuz ist die Zeile ein einziger Halt,
 * ← und → wechseln den Wert. Mit der Maus klickt man die Möglichkeit direkt an.
 */
export function Choice<T extends string | number | boolean>({ label, value, set, options, note }: {
  label: string; value: T; set: (v: T) => void; options: [T, string][]; note?: ComponentChildren;
}) {
  const at = options.findIndex(([v]) => v === value);
  const step = (d: number) => { const o = options[at + d]; if (o) set(o[0]); };
  const nav = (e: Event) => {
    const dir = (e as CustomEvent<string>).detail;
    if (dir !== 'left' && dir !== 'right') return;
    e.preventDefault();
    step(dir === 'left' ? -1 : 1);
  };
  return (
    <div class="choice-row" data-stop tabIndex={0} role="radiogroup" aria-label={label}
      {...{ onnav: nav }} onClick={(e) => { if (e.target === e.currentTarget) set(options[(at + 1) % options.length]![0]); }}>
      <span class="name">{label}{note && <small>{note}</small>}</span>
      <span class="opts">{options.map(([v, l]) => <span key={l} role="radio" aria-checked={v === value} onClick={() => set(v)}>{l}</span>)}</span>
    </div>
  );
}

/** Zeile in einer Liste, die man auswählt: links, rechts. */
export const Line = ({ children, end, onClick, current, title }: { children: ComponentChildren; end?: ComponentChildren; onClick: () => void; current?: boolean; title?: string }) => (
  <button type="button" class="line" aria-current={current || undefined} title={title} onClick={onClick}><span class="start">{children}</span>{end !== undefined && <span class="end">{end}</span>}</button>
);
