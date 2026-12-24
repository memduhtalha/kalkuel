import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { CONSTANT_GROUPS, type Constant, constantLatex, searchConstants, shownLatex } from '../../core/constants';
import { numberFormat } from '../../core/format';
import { toLatex } from '../../core/units';
import { EN, t } from '../../i18n';
import { useSoft } from '../soft';
import { persisted } from '../state';
import { onCommand } from '../target';
import { Tex } from '../Tex';
import { copyText, keepFocus, Tiles, toCalc, useLanding, useLetters, useVisible } from './Units';
import './constants.css';

const group = persisted<string>('constants', 'all');
const query = signal('');
/** Welche Konstante der Cursor hat */
const at = signal(0);

/** Eine Suche geht über alle Gruppen, sonst fände man die gesuchte Konstante manchmal nicht. */
const shown = (): Constant[] => {
  const all = searchConstants(query.value, EN);
  return query.value.trim() || !CONSTANT_GROUPS.some((g) => g.id === group.value) ? all : all.filter((c) => c.group === group.value);
};
/** Alle Stellen, denn mit zehn wäre die Angabe ungenauer als die Messung. */
const plain = (c: Constant) => c.value.replace('.', numberFormat.value.decimal).replace(/e(-?)(\d+)$/, (_, s: string, e: string) => `·10^${s && '−'}${e}`).replace(/^-/, '−');
/** Unsicherheit und Quelle zeigen */
const precise = persisted('constants.precise', false);
/** Auswahl der Gruppe statt der Liste */
const grouping = signal(false);
const toggleGroups = () => { grouping.value = !grouping.value; };
const now = () => { const list = shown(); return list[Math.min(at.value, list.length - 1)]; };
const use = () => { const c = now(); if (c) toCalc(constantLatex(c)); };
const groupKey = () => ({ label: t('Gruppe'), act: toggleGroups, on: grouping.value });

function Groups() {
  useSoft([null, null, groupKey()], 1);
  return (
    <div class="view">
      <Tiles label={t('Gruppe')} items={[{ id: 'all', name: 'Alle' }, ...CONSTANT_GROUPS]} value={group.value} back={toggleGroups} pick={(id) => { group.value = id; query.value = ''; at.value = 0; toggleGroups(); }} />
    </div>
  );
}

function List() {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const list = shown();
  const c = now();
  const name = !query.value.trim() && CONSTANT_GROUPS.find((g) => g.id === group.value)?.name;

  useEffect(() => {
    const move = (by: number) => () => { at.value = Math.max(0, Math.min(shown().length - 1, at.value + by)); };
    return onCommand({
      equals: use, ok: use, up: move(-1), down: move(1), copy: () => { const x = now(); if (x) copyText(plain(x)); },
      clear: () => { if (!query.value) group.value = 'all'; query.value = ''; at.value = 0; },
    });
  }, []);
  useLetters();
  useLanding(() => box.current?.focus());
  useVisible(root, c?.id);
  useSoft([
    { label: t('Ins Rechnen'), act: use, off: !c }, { label: t('Kopieren'), act: () => { if (c) copyText(plain(c)); }, off: !c },
    groupKey(), { label: t('Genauigkeit'), act: () => { precise.value = !precise.value; }, on: precise.value },
  ]);

  return (
    <div class="view constants" ref={root} onPointerDown={keepFocus}>
      <label class="seek">
        <input ref={box} type="text" class="find" spellcheck={false} value={query.value} aria-label={t('Konstante suchen')} placeholder={t('Suchen')} onInput={(e) => { query.value = e.currentTarget.value; at.value = 0; }} />
        {name && <span>{t(name)}</span>}
      </label>
      <div class="rows" role="listbox" aria-label={t('Konstanten')}>
        {list.map((x, i) => (
          <div key={x.id} class="line" role="option" aria-selected={x === c} onClick={() => { if (x === c) use(); else at.value = i; }}>
            <span class="name">{t(x.name)}</span>
            <span class="value"><Tex>{`${x.symbol}=${shownLatex(x)}`}</Tex> {x.unit}</span>
            {precise.value && <small>{x.uncertainty === null ? t('exakt') : <Tex>{`\\pm ${toLatex(x.uncertainty)}`}</Tex>}</small>}
          </div>
        ))}
        {!list.length && <p class="empty">{t('Nichts gefunden.')}</p>}
        {precise.value && <p class="note">CODATA 2022 (NIST)</p>}
      </div>
    </div>
  );
}

export function Constants() {
  useEffect(() => { query.value = ''; return () => { grouping.value = false; }; }, []);
  return grouping.value ? <Groups key="groups" /> : <List key="list" />;
}
