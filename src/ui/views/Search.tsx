import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { constantLatex, CONSTANTS } from '../../core/constants';
import { t } from '../../i18n';
import { inCalc, openMode } from '../act';
import type { Mode } from '../areas';
import { find, type Item, KIND } from '../find';
import { keyFor } from '../keys';
import { focusStop } from '../nav';
import { openFormula } from '../screens/Formulas';
import { keepFocus, openGroup, openUnit, toCalc, useVisible } from '../screens/Units';
import { useSoft } from '../soft';
import { abc, glow, type Sheet, sheet } from '../state';
import { getField, insert, onCommand } from '../target';
import './search.css';

const query = signal('');
/** Zeile unter dem Cursor; der beste Treffer ist schon gewählt. */
const at = signal(0);
const close = () => { sheet.value = null; getField()?.focus(); };

/** Die Zeile in den Einstellungen, sobald sie da ist. */
function toSetting(name: string, left = 20): void {
  const rows = [...document.querySelectorAll<HTMLElement>('.sheet-settings [data-stop], .sheet-settings .line')];
  const row = rows.find((r) => r.ariaLabel === name || r.querySelector('.start')?.textContent === name);
  if (row) { focusStop(row); row.scrollIntoView({ block: 'center' }); } else if (left && sheet.value === 'settings') requestAnimationFrame(() => toSetting(name, left - 1));
}
function open(x: Item | undefined): void {
  if (!x) return;
  switch (x.kind) {
    case 'fn': { const put = () => insert(x.act!); if (!getField()) return inCalc(put); close(); requestAnimationFrame(put); return; }
    case 'area': return openMode(x.id as Mode);
    case 'formula': sheet.value = null; return openFormula(x.id);
    case 'unit': sheet.value = null; return openUnit(x.id);
    case 'group': sheet.value = null; return openGroup(x.id);
    case 'constant': sheet.value = null; return toCalc(constantLatex(CONSTANTS.find((c) => c.id === x.id)!));
    case 'sheet': sheet.value = x.id as Sheet; return;
    case 'setting':
      if (x.id === 'about') { sheet.value = 'about'; return; }
      sheet.value = 'settings';
      // Erst nach den Einstellungen selbst, die den Cursor auf ihre erste Zeile stellen.
      setTimeout(() => toSetting(t(x.name)), 80);
  }
}

/** Findet alles: Funktionen, Bereiche, Formeln, Einheiten, Konstanten und Einstellungen. */
export function Search() {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const list = find(query.value);
  const x = list[Math.min(at.value, list.length - 1)];
  const now = useRef({ list, x });
  now.current = { list, x };
  useLayoutEffect(() => {
    query.value = '';
    at.value = 0;
    // Die Tasten tragen hier gleich Buchstaben, 2nd bringt die Ziffern zurück.
    abc.value = true;
    box.current!.focus();
    const move = (d: number) => () => { at.value = Math.max(0, Math.min(now.current.list.length - 1, at.value + d)); };
    const go = () => open(now.current.x);
    const off = onCommand({ up: move(-1), down: move(1), ok: go, equals: go }, 10);
    return () => { off(); abc.value = false; glow.value = null; };
  }, []);
  // Die Taste zum Treffer leuchtet auf dem Gehäuse, damit man sie beim nächsten Mal von selbst findet.
  useEffect(() => { glow.value = query.value.trim() && x?.act ? keyFor(x.act) : null; }, [x, query.value]);
  useVisible(root, `${at.value} ${query.value}`);
  useSoft([null, null, null, { label: t('Schließen'), act: close }], 10);
  return (
    <div class="search" ref={root} onPointerDown={keepFocus}>
      <input ref={box} type="text" class="find" spellcheck={false} autocomplete="off" placeholder={t('Wurzel, Zoll, Dreisatz …')} value={query.value} aria-label={t('Alles durchsuchen')}
        onInput={(e) => { query.value = e.currentTarget.value; at.value = 0; }} />
      <div class="rows" role="listbox" aria-label={t('Suche')}>
        {list.map((y, i) => (
          <div key={`${y.kind}:${y.id}`} class="line" role="option" aria-selected={y === x} onPointerMove={(e) => { if (e.movementX || e.movementY) at.value = i; }} onClick={() => open(y)}>
            <span class="start">{t(y.name)}{y.sub && <span>{t(y.sub)}</span>}</span><span class="end">{t(KIND[y.kind])}</span>
          </div>
        ))}
        {!list.length && <p class="empty">{t('Nichts gefunden.')}</p>}
      </div>
    </div>
  );
}
