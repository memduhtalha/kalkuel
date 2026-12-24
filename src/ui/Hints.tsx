import { type Hint } from '../core/hints';
import { approxText } from '../core/format';
import { t } from '../i18n';
import { angle } from './state';
import { Tex } from './Tex';

const NAME = { rad: 'Rad', deg: 'Grad', gon: 'Gon' } as const;
/** Kleine Zeile unter einem Ergebnis: was man leicht übersieht. Der Winkelhinweis schaltet beim Anklicken um. */
export const Hints = ({ all }: { all: Hint[] | undefined }) => (all?.length ? (
  <div class="hints">{all.map((h) => (h.t === 'angle'
    ? <button key="a" type="button" data-skip tabIndex={-1} onPointerDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); angle.value = h.angle; }}>{t('in {angle}: {value}', { angle: t(NAME[h.angle]), value: approxText(h.approx) })}</button>
    : <span key="r">{t('gelesen als')} <Tex>{h.latex}</Tex></span>))}</div>
) : null);
