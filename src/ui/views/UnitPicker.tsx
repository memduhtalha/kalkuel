import { useEffect, useRef, useState } from 'preact/hooks';
import { unitGroups, unitLatex } from '../../core/quantity';
import type { Unit } from '../../core/units';
import { t } from '../../i18n';
import { Line } from '../kit';
import { focusStop, stops } from '../nav';
import { useSoft } from '../soft';
import { persisted, sheet } from '../state';
import { continues, getField, onCommand } from '../target';
import { Tex } from '../Tex';
import './unitpicker.css';

const recent = persisted<string[]>('unitpicker', []);
const RECENT = 'recent';
const TIME = 'time';

/** Einheiten zum Einsetzen: oben die Größenart als Skala (←/→), darunter die Einheiten. */
export function UnitPicker({ onPick }: { onPick: (latex: string) => void }) {
  const groups = unitGroups();
  const [used] = useState(() => recent.peek().flatMap((id) => groups.flatMap((g) => g.units).find((u) => u.id === id) ?? []));
  const tabs = [...(used.length ? [{ id: RECENT, name: 'Zuletzt', units: used }] : []), ...groups];
  const [tab, setTab] = useState(tabs[0]!.id);
  const [row, setRow] = useState(0);
  /** Schon gewählter Anfang einer zusammengesetzten Einheit, zum Beispiel „km/“. */
  const [made, setMade] = useState('');
  const strip = useRef<HTMLDivElement>(null);
  const index = Math.max(0, tabs.findIndex((g) => g.id === tab));
  const { units } = tabs[index]!;
  const u = units[Math.min(row, units.length - 1)]!;

  const go = (id: string) => { setTab(id); setRow(0); };
  const remember = (x: Unit) => { recent.value = [x.id, ...recent.peek().filter((id) => id !== x.id)].slice(0, 12); };
  // Nach „km/“ braucht ein Nenner wie km/h Klammern, sonst teilt nur der erste Teil.
  const joined = (x: Unit) => { const l = unitLatex(x); return made + (made.endsWith('/') && /[/]|cdot/.test(l) ? `(${l})` : l); };
  const insert = (x: Unit) => { remember(x); onPick(`\\,${joined(x)}`); };
  const target = () => {
    remember(u);
    onPick(`${continues(getField()?.value ?? '') ? '\\mathrm{Ans}' : ''}\\to ${joined(u)}`);
  };
  const extend = (sign: '/' | '\\cdot ') => {
    remember(u);
    setMade(joined(u) + sign);
    // Meist kommt nach „pro“ eine Zeit: km/h, l/min, Mbit/s.
    if (sign === '/') go(TIME);
  };

  const live = useRef({ step: (_: number) => {}, back: (): unknown => false });
  live.current = {
    step: (by) => { const next = tabs[index + by]; if (next) go(next.id); },
    back: () => (made ? setMade('') : false),
  };
  useEffect(() => onCommand({ left: () => live.current.step(-1), right: () => live.current.step(1), back: () => live.current.back(), clear: () => live.current.back() }, 10), []);
  useEffect(() => {
    const first = stops()[0];
    if (first) focusStop(first);
    strip.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [tab]);
  useSoft([
    { label: t('Einsetzen'), act: () => insert(u) },
    { label: t('→ Ziel'), act: target },
    { label: t('pro'), act: () => extend('/') },
    { label: t('mal'), act: () => extend('\\cdot ') },
    null,
    { label: t('Schließen'), act: () => { sheet.value = null; } },
  ], 10);

  return (
    <div class="unitpicker">
      <div class="kinds">
        <div class="strip" ref={strip} role="tablist" aria-label={t('Größenart')}>
          {tabs.map((g) => <button type="button" key={g.id} data-skip tabIndex={-1} role="tab" aria-selected={g.id === tab} onClick={() => go(g.id)}>{t(g.name)}</button>)}
        </div>
      </div>
      {made && <p class="made" role="status"><Tex>{`${made}\\placeholder{}`}</Tex><span>{t('Wähle den nächsten Teil')}</span></p>}
      <div class="rows" key={tab}>
        {units.map((x, i) => (
          <div key={x.id} onFocusCapture={() => setRow(i)}>
            <Line onClick={() => insert(x)}><b><Tex>{unitLatex(x)}</Tex></b><span>{t(x.name)}</span></Line>
          </div>
        ))}
      </div>
    </div>
  );
}
