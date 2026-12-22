import { signal } from '@preact/signals';
import { Fragment } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { CONSTANT_GROUPS, type Constant, constantLatex, searchConstants, shownLatex } from '../../core/constants';
import { numberFormat } from '../../core/format';
import { toLatex } from '../../core/units';
import { EN, t } from '../../i18n';
import { ICON } from '../keys';
import { persisted, sheet } from '../state';
import { onCommand } from '../target';
import { Tex } from '../Tex';
import { arrow, copyText, Icon, keepFocus, pressFocused, step, toCalc, typeInto } from './Units';
import './constants.css';

const group = persisted<string>('constants', 'all');
const query = signal('');

/** Eine Suche geht über alle Gruppen, sonst fände man die gesuchte Konstante manchmal nicht. */
const shown = (): Constant[] => {
  const all = searchConstants(query.value, EN);
  return query.value.trim() || !CONSTANT_GROUPS.some((g) => g.id === group.value) ? all : all.filter((c) => c.group === group.value);
};
const use = (c: Constant) => toCalc(constantLatex(c));
/** Alle Stellen, denn mit zehn wäre die Angabe ungenauer als die Messung. */
const plain = (c: Constant) => c.value.replace('.', numberFormat.value.decimal).replace(/e(-?)(\d+)$/, (_, s: string, e: string) => `·10^${s && '−'}${e}`).replace(/^-/, '−');

export function Constants() {
  const root = useRef<HTMLDivElement>(null);
  const box = () => root.current?.querySelector<HTMLInputElement>('input') ?? null;
  const list = shown();
  const searching = !!query.value.trim();
  const all = !searching && !CONSTANT_GROUPS.some((g) => g.id === group.value);

  useEffect(() => {
    query.value = '';
    const go = () => { if (!pressFocused() && query.value.trim() && shown()[0]) use(shown()[0]!); };
    const focused = () => shown().find((c) => c.id === (document.activeElement as HTMLElement | null)?.dataset.pick);
    return onCommand({
      equals: go, ok: go, up: () => step('up', box()), down: () => step('down', box()),
      clear: () => { query.value = ''; box()?.focus(); },
      copy: () => { const c = focused() ?? (query.value.trim() ? shown()[0] : undefined); if (c) copyText(plain(c)); },
    });
  }, []);
  useEffect(() => { if (!sheet.value) box()?.focus(); }, [sheet.value]);
  useEffect(() => { root.current!.querySelector('.rows')!.scrollTop = 0; }, [query.value, group.value]);

  const keys = (e: KeyboardEvent) => {
    const dir = arrow(e);
    if (dir === 'up' || dir === 'down') { e.preventDefault(); step(dir, box()); } else typeInto(e, box());
  };
  return (
    <div class="view constants" ref={root} onPointerDown={keepFocus} onKeyDown={keys} onClick={() => { if (document.activeElement === document.body) box()?.focus(); }}>
      <div class="bar">
        <input type="text" spellcheck={false} value={query.value} aria-label={t('Konstante suchen')} placeholder={t('Konstante suchen, zum Beispiel Planck')} onInput={(e) => (query.value = e.currentTarget.value)} />
        {searching && <Icon d={ICON.close} label={t('Suche leeren')} onClick={() => { query.value = ''; box()?.focus(); }} />}
      </div>
      <div class="rows">
        {!searching && (
          <div class="groups" role="group" aria-label={t('Gruppe')}>
            {[{ id: 'all', name: 'Alle' }, ...CONSTANT_GROUPS].map((g) => <button key={g.id} class="chip" aria-pressed={g.id === 'all' ? all : g.id === group.value} onClick={() => (group.value = g.id)}>{t(g.name)}</button>)}
          </div>
        )}
        {list.map((c, i) => (
          <Fragment key={c.id}>
            {all && c.group !== list[i - 1]?.group && <h3>{t(CONSTANT_GROUPS.find((g) => g.id === c.group)!.name)}</h3>}
            <div class="row hist">
              <button data-pick={c.id} title={t('In Rechnen einsetzen')} onClick={() => use(c)}>
                <span class="sym"><Tex>{c.symbol}</Tex></span>
                <span class="what">
                  <span class="name">{t(c.name)}</span>
                  <span class="num"><Tex>{shownLatex(c)}</Tex> <span>{c.unit}</span></span>
                  <small>{c.uncertainty === null ? t('exakt') : <Tex>{`\\pm ${toLatex(c.uncertainty)}`}</Tex>}</small>
                </span>
              </button>
              <Icon d={ICON.copy} label={t('{name} kopieren', { name: t(c.name) })} onClick={() => copyText(plain(c))} />
            </div>
          </Fragment>
        ))}
        {!list.length && <p class="empty">{t('Nichts gefunden.')}</p>}
        {!searching && <p class="empty">{t('Werte: CODATA 2022 (NIST). ± ist die Standardunsicherheit.')}</p>}
      </div>
    </div>
  );
}
