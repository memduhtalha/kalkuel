import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

/** Zeigt eine Formel immer ganz: Reicht der Platz nicht, rückt der Nebenwert darunter, dann wird die Schrift kleiner. Erst danach lässt sie sich schieben, mit blassem Rand als Hinweis. */
export function Whole({ children, least = 0.55 }: { children: ComponentChildren; least?: number }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const inner = el.firstElementChild as HTMLElement;
    const fit = () => {
      const room = el.clientWidth;
      if (!room) return;
      el.classList.remove('stack', 'cut');
      inner.style.fontSize = '';
      if (inner.offsetWidth > room && inner.querySelector('.side')) el.classList.add('stack');
      const k = room / inner.offsetWidth;
      if (k < 1) inner.style.fontSize = `${Math.max(least, k * 0.98)}em`;
      el.classList.toggle('cut', inner.offsetWidth > room + 1);
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  });
  return <span class="whole" ref={box}><span>{children}</span></span>;
}
