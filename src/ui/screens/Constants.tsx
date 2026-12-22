import { signal } from '@preact/signals';
import { Fragment } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { CONSTANT_GROUPS, type Constant, constantLatex, searchConstants, shownLatex } from '../../core/constants';
import { numberFormat } from '../../core/format';
import { toLatex } from '../../core/units';
import { EN, t } from '../../i18n';
import { useSoft } from '../soft';
import { persisted } from '../state';
import { onCommand } from '../target';
import { Tex } from '../Tex';
import { copyText, keepFocus, toCalc, useLanding, useLetters, useVisible } from './Units';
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
const SHORT: Record<string, string> = { universal: 'Univers.', electric: 'Elektr.', particles: 'Teilchen', atom: 'Atom', heat: 'Wärme', space: 'Weltall' };

export function Constants() {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const list = shown();
  const searching = !!query.value.trim();
  const all = !searching && !CONSTANT_GROUPS.some((g) => g.id === group.value);
  const c = list[Math.min(at.value, list.length - 1)];

  useEffect(() => {
    query.value = '';
    const now = () => shown()[at.value];
    const move = (by: number) => () => { at.value = Math.max(0, Math.min(shown().length - 1, at.value + by)); };
    const use = () => { const x = now(); if (x) toCalc(constantLatex(x)); };
    return onCommand({
      equals: use, ok: use, up: move(-1), down: move(1), right: () => { const x = now(); if (x) copyText(plain(x)); },
      clear: () => { if (!query.value) group.value = 'all'; query.value = ''; at.value = 0; },
    });
  }, []);
  useLetters();
  useLanding(() => box.current?.focus());
  useVisible(root, c?.id);
  useSoft(CONSTANT_GROUPS.map((g) => ({
    label: t(SHORT[g.id]!), on: !searching && group.value === g.id,
    act: () => { group.value = group.value === g.id && !query.value ? 'all' : g.id; query.value = ''; at.value = 0; },
  })));

  return (
    <div class="view constants" ref={root} onPointerDown={keepFocus}>
      <div class="ask-line">
        <input ref={box} type="text" spellcheck={false} value={query.value} aria-label={t('Konstante suchen')} placeholder={t('Tippen zum Suchen')} onInput={(e) => { query.value = e.currentTarget.value; at.value = 0; }} />
        <span>{t('OK setzt ein, → kopiert')}</span>
      </div>
      {c && (
        <div class="chosen" role="status">
          <div class="value"><Tex>{`${c.symbol}=${shownLatex(c)}`}</Tex> <span>{c.unit}</span></div>
          <div class="about"><span>{t(c.name)}</span><span class={c.uncertainty === null ? 'exact' : ''}>{c.uncertainty === null ? t('exakt') : <Tex>{`\\pm ${toLatex(c.uncertainty)}`}</Tex>}</span></div>
        </div>
      )}
      <div class="rows" role="listbox" aria-label={t('Konstanten')}>
        {list.map((x, i) => (
          <Fragment key={x.id}>
            {all && x.group !== list[i - 1]?.group && <h3 class="head">{t(CONSTANT_GROUPS.find((g) => g.id === x.group)!.name)}</h3>}
            <div class="line" role="option" aria-selected={x === c} onClick={() => { if (x === c) toCalc(constantLatex(x)); else at.value = i; }}>
              <span class="start"><b><Tex>{x.symbol}</Tex></b><span>{t(x.name)}</span></span>
              <span class="end"><Tex>{shownLatex(x)}</Tex> {x.unit}</span>
            </div>
          </Fragment>
        ))}
        {!list.length && <p class="empty">{t('Nichts gefunden.')}</p>}
        {!searching && <p class="note">{t('Werte: CODATA 2022 (NIST). ± ist die Standardunsicherheit.')}</p>}
      </div>
    </div>
  );
}
