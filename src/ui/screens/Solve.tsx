import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { parseEquation } from '../../core/parse';
import type { Failed, Solved } from '../../engine/client';
import { message, t } from '../../i18n';
import { MathInput, readLatex } from '../MathInput';
import { angle, busy, engine, engineState, env, equation } from '../state';
import { getField, onCommand, settled } from '../target';
import { Result, Tex } from '../Tex';

const solved = signal<Solved | Failed | null>(null);

async function solve(): Promise<void> {
  if (busy.value) return;
  await settled();
  const r = parseEquation(readLatex(equation.value));
  if (!r.ok) {
    solved.value = r.error.kind === 'empty' ? { ok: false, error: { ...r.error, message: 'Gib zuerst eine Gleichung ein.' } } : { ok: false, error: r.error };
    return;
  }
  busy.value = true;
  solved.value = null;
  solved.value = await engine.run<Solved>({ kind: 'solve', sides: r.value, env: env.value, angle: angle.value }, 30_000);
  busy.value = false;
}

/** Setzt das = hinter alles, worin der Cursor steht: aus √(x| wird √x = . */
export function insertEquals(): void {
  const f = getField();
  if (!f) return;
  f.focus();
  for (let i = 0; i < 8; i++) {
    const at = f.position;
    f.executeCommand('moveAfterParent');
    if (f.position === at) break;
  }
  f.insert('=', { selectionMode: 'after' });
}

export function Solve() {
  useEffect(
    () => onCommand({
      equals: () => void solve(), decimalEquals: () => void solve(), ok: () => void solve(),
      clear: () => {
        if (busy.value) return engine.cancel();
        equation.value = '';
        solved.value = null;
        getField()?.focus();
      },
    }),
    [],
  );
  const s = solved.value;
  const type = (text: string) => { equation.value = text; void solve(); };
  return (
    <div class="view calc">
      <div class="live top-input">
        <MathInput value={equation.value} label={t('Gleichung')} hint={t('Gleichung, zum Beispiel x² = 5x − 6')} focus
          onInput={(v) => { equation.value = v; solved.value = null; }} />
        <button class="chip" title={t('Gleichheitszeichen einfügen')} onPointerDown={(e) => e.preventDefault()} onClick={insertEquals}>=</button>
        <button class="go" onClick={() => void solve()} disabled={engineState.value === 'loading'}>{engineState.value === 'loading' ? t('Lädt …') : t('Lösen')}</button>
      </div>
      <div class="list" role="status">
        {busy.value && <p class="empty"><i class="spin" />{t('Kalkül rechnet, AC bricht ab')}</p>}
        {!s && !busy.value && (
          <div class="empty">
            {t('Beispiele')}
            <div class="examples">
              {['x^2=5x-6', '\\cos(x)=x', 'ax+b=0', 'x^3-x=0'].map((x) => <button key={x} onClick={() => type(x)}><Tex>{x}</Tex></button>)}
            </div>
          </div>
        )}
        {s && !s.ok && s.error.kind !== 'aborted' && <p class="error">{message(s.error)}</p>}
        {s?.ok && (
          <>
            {s.text && <p class="note">{message({ message: s.text, args: s.args })}</p>}
            {s.solutions.map((a, i) => (
              <div class="solution" key={i}>
                <Tex>{s.solutions.length > 1 ? `${s.variable}_{${i + 1}}=` : `${s.variable}=`}</Tex>
                <Result value={a} decimal={false} />
              </div>
            ))}
            {s.families.map((f) => <div class="solution" key={f}><Tex>{`${s.variable}=${f}`}</Tex></div>)}
            {s.conditions.length > 0 && <div class="note">{t('Gilt für')} <Tex>{s.conditions.join(',\\; ')}</Tex></div>}
            {!equation.value.includes('=') && <p class="note">{t('Ohne Gleichheitszeichen gilt die rechte Seite als 0.')}</p>}
            {s.set && <div class="solution"><Tex>{`${s.variable}\\in ${s.set}`}</Tex></div>}
          </>
        )}
      </div>
    </div>
  );
}
