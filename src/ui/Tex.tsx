import { convertLatexToMarkup } from 'mathlive';
import { localLatex } from '../core/format';
import { t } from '../i18n';
import { present, type Shown } from './result';

export { plainText } from './result';

/** SymPy schreibt Fallunterscheidungen auf Englisch. */
const cases = (tex: string) => tex.replaceAll('\\text{for}\\:', `\\text{${t('für')} }`).replaceAll('\\text{otherwise}', `\\text{${t('sonst')}}`);

export function Tex({ children, block = false }: { children: string; block?: boolean }) {
  // convertLatexToMarkup erzeugt nur eigenes Markup und übernimmt kein HTML aus der Formel.
  return <span class={block ? 'tex block' : 'tex'} dangerouslySetInnerHTML={{ __html: convertLatexToMarkup(cases(localLatex(children)), { defaultMode: 'math' }) }} />;
}

export function Result({ value, decimal }: { value: Shown; decimal: boolean }) {
  const p = present(value, decimal);
  return (
    <>
      {p.side && <span class="side"><Tex>{p.side}</Tex></span>}
      <span class="main"><Tex>{p.main}</Tex></span>
    </>
  );
}
