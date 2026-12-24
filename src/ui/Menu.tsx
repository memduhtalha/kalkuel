import { signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { openMode } from './act';
import { AREAS } from './areas';
import { ICON } from './keys';
import { useSoft } from './soft';
import { lastMode, mode, sheet } from './state';
import { onCommand } from './target';
import './menu.css';

const COLS = 3;
const at = signal(0);
const TILES = [
  ...AREAS.map((a) => ({ name: a.name as string, icon: a.icon, open: () => openMode(a.id) })),
  { name: 'Einstellungen', icon: ICON.gear, open: () => { sheet.value = 'settings'; } },
];
const index = (id: string) => AREAS.findIndex((a) => a.id === id);

/** Alle Bereiche auf einen Blick. Der Cursor steht auf dem zuletzt benutzten: Menü, OK führt dorthin zurück. */
export function Menu() {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    at.value = Math.max(0, index(mode.value === 'calc' ? lastMode.value : mode.value));
    box.current!.focus();
    const n = TILES.length;
    const step = (d: number) => () => { at.value = (at.value + d + n) % n; };
    const open = () => TILES[at.value]!.open();
    return onCommand({ left: step(-1), right: step(1), up: step(-COLS), down: step(COLS), ok: open, equals: open }, 10);
  }, []);
  useSoft([
    { label: t('Verlauf'), act: () => (sheet.value = 'history') }, { label: t('Variablen'), act: () => (sheet.value = 'vars') },
    { label: t('Suche'), act: () => (sheet.value = 'search') }, { label: t('Hilfe'), act: () => (sheet.value = 'help') },
  ], 10);
  return (
    <div class="menu" ref={box} tabIndex={-1} role="listbox" aria-label={t('Alle Bereiche')}>
      {TILES.map((x, i) => (
        <button key={x.name} type="button" data-skip tabIndex={-1} role="option" aria-selected={i === at.value} style={{ '--i': i }}
          onPointerEnter={(e) => { if (e.movementX || e.movementY) at.value = i; }} onClick={x.open}>
          <span dangerouslySetInnerHTML={{ __html: x.icon }} />{t(x.name)}
        </button>
      ))}
    </div>
  );
}
