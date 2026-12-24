import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { unitGroups, unitLatex } from '../../core/quantity';
import type { Unit } from '../../core/units';
import { t } from '../../i18n';
import { Line } from '../kit';
import { focusStop } from '../nav';
import { useSoft } from '../soft';
import { persisted, sheet } from '../state';
import { continues, getField, onCommand } from '../target';
import { Tex } from '../Tex';
import './unitpicker.css';

const recent = persisted<string[]>('unitpicker', []);
const RECENT = 'recent';
const TIME = 'time';

/** Erst die Größe, dann die Einheit; OK setzt sie ein. */
export function UnitPicker({ onPick }: { onPick: (latex: string) => void }) {
  const groups = unitGroups();
  const [used] = useState(() => recent.peek().flatMap((id) => groups.flatMap((g) => g.units).find((u) => u.id === id) ?? []));
  const all = [...(used.length ? [{ id: RECENT, name: 'Zuletzt', units: used }] : []), ...groups];
  /** null: Auswahl der Größe. */
  const [group, setGroup] = useState<string | null>(null);
  const from = useRef(all[0]!.id);
  const [row, setRow] = useState(0);
  /** Schon gewählter Anfang einer zusammengesetzten Einheit, zum Beispiel „km/“. */
  const [made, setMade] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const open = all.find((g) => g.id === group);
  const u = open?.units[Math.min(row, open.units.length - 1)];

  const start = useRef(0);
  const go = (id: string | null, at = 0) => { if (id) from.current = id; start.current = at; setGroup(id); setRow(at); };
  const remember = (x: Unit) => { recent.value = [x.id, ...recent.peek().filter((id) => id !== x.id)].slice(0, 12); };
  // Nach „km/“ braucht ein Nenner wie km/h Klammern, sonst teilt nur der erste Teil.
  const joined = (x: Unit) => { const l = unitLatex(x); return made + (made.endsWith('/') && /[/]|cdot/.test(l) ? `(${l})` : l); };
  const insert = (x: Unit) => { remember(x); onPick(`\\,${joined(x)}`); };
  const target = (x: Unit) => { remember(x); onPick(`${continues(getField()?.value ?? '') ? '\\mathrm{Ans}' : ''}\\to ${joined(x)}`); };
  const extend = (x: Unit, sign: '/' | '\\cdot ') => {
    remember(x);
    setMade(joined(x) + sign);
    if (sign !== '/') return go(null);
    // Meist kommt nach „pro“ eine Zeit, am häufigsten die Stunde: km/h.
    const units = groups.find((g) => g.id === TIME)!.units;
    go(TIME, Math.max(0, units.findIndex((x) => x.id === 'h')));
  };

  const back = useRef((): unknown => false);
  back.current = () => (group ? go(null) : made ? setMade('') : false);
  useEffect(() => { const b = () => back.current(); return onCommand({ left: b, back: b, clear: b }, 10); }, []);
  useLayoutEffect(() => {
    const first = group ? box.current!.querySelectorAll<HTMLElement>('.line')[start.current] : box.current!.querySelector<HTMLElement>(`[data-group="${from.current}"]`);
    if (first) focusStop(first);
  }, [group]);
  useSoft(u ? [
    { label: t('Einsetzen'), act: () => insert(u) },
    { label: t('Umrechnen'), act: () => target(u) },
    { label: t('Zurück'), act: () => go(null) },
    { label: t('pro'), name: t('Durch eine Einheit teilen, wie km/h'), act: () => extend(u, '/'), more: true },
    { label: t('mal'), name: t('Mit einer Einheit malnehmen, wie kWh'), act: () => extend(u, '\\cdot '), more: true },
  ] : [null, null, null, { label: t('Schließen'), act: () => { sheet.value = null; } }], 10);

  return (
    <div class="unitpicker" ref={box}>
      {made && <p class="made" role="status"><Tex>{`${made}\\placeholder{}`}</Tex></p>}
      {open ? (
        <div class="rows units" key={open.id} aria-label={t(open.name)}>
          {open.units.map((x, i) => (
            <div key={x.id} onFocusCapture={() => setRow(i)}>
              <Line onClick={() => insert(x)}><b><Tex>{unitLatex(x)}</Tex></b><span>{t(x.name)}</span></Line>
            </div>
          ))}
        </div>
      ) : (
        <div class="rows groups" aria-label={t('Größenart')}>
          {all.map((g) => <button type="button" key={g.id} data-group={g.id} onClick={() => go(g.id)}>{t(g.name)}</button>)}
        </div>
      )}
    </div>
  );
}
