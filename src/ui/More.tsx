import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { more, softKeys } from './soft';
import { onCommand } from './target';

const run = (i: number) => { const s = softKeys.peek().rest[i]; more.value = null; s?.act(); };

/** Die Liste hinter der vierten Taste. Der Fokus bleibt, wo er war: Die Aktionen beziehen sich oft auf ihn. */
export function More() {
  const { rest } = softKeys.value;
  const at = Math.min(more.value ?? 0, rest.length - 1);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  useEffect(() => {
    const step = (d: number) => () => { const n = softKeys.peek().rest.length; more.value = ((more.peek() ?? 0) + d + n) % n; };
    const go = () => run(more.peek() ?? 0);
    const close = () => { more.value = null; };
    return onCommand({ up: step(-1), down: step(1), left: close, right: go, ok: go, equals: go, clear: close, back: close }, 20);
  }, []);
  return (
    <div class="more" role="menu" aria-label={t('Mehr')}>
      <div class="shade" onPointerDown={(e) => { e.preventDefault(); more.value = null; }} />
      <div class="more-list" ref={list}>
        {rest.map((s, i) => (
          <button type="button" key={s.label} role="menuitem" data-skip tabIndex={-1} class="line" aria-selected={i === at} aria-checked={s.on}
            onPointerDown={(e) => e.preventDefault()} onPointerEnter={(e) => { if (e.movementX || e.movementY) more.value = i; }} onClick={() => run(i)}>
            <span class="start">{s.name ?? s.label}</span>{s.on && <span class="end"><i class="dot" /></span>}
          </button>
        ))}
      </div>
    </div>
  );
}
