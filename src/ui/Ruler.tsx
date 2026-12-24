import { useEffect, useRef } from 'preact/hooks';
import { approxText, numberFormat } from '../core/format';
import { niceStep, ticks } from './scale';
import { screenTheme, theme } from './state';

const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
/**
 * Zahlenlineal: Die rote Haarlinie steht still, die Skala gleitet darunter bis zum Wert, wie bei einem Rechenschieber.
 * `reach` ist die Zahl, die von der Mitte bis zum Rand passt; ohne Angabe richtet sie sich nach dem Wert.
 */
export function Ruler({ value, reach }: { value: number | null; reach?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ x: 0, r: 1.6, on: 0 });
  const look = screenTheme.value + theme.value;
  const format = numberFormat.value;
  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const css = getComputedStyle(c);
    const [ink, soft, line, hot] = ['--ink', '--soft', '--line', '--hot'].map((n) => css.getPropertyValue(n)) as [string, string, string, string];
    const goal = value === null || !Number.isFinite(value) ? { x: now.current.x, r: now.current.r, on: 0 }
      : { x: value, r: reach ?? 1.6 * 10 ** Math.floor(Math.log10(Math.abs(value) || 1)), on: 1 };
    const draw = () => {
      const dpr = devicePixelRatio;
      const w = (c.width = Math.round(c.clientWidth * dpr));
      const h = (c.height = Math.round(c.clientHeight * dpr));
      const em = parseFloat(css.fontSize) * dpr;
      const { x, r, on } = now.current;
      const px = w / 2 / r;
      const major = niceStep((3.6 * em) / px);
      const minor = major / (/^5/.test(major.toExponential()) ? 5 : 10);
      g.font = `${Math.max(0.74 * em, 9.5 * dpr)}px ${css.fontFamily}`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      const t = Math.max(1, Math.round(dpr * 0.9));
      for (const n of ticks(x, r, minor)) {
        const at = Math.round(w / 2 + (n * minor - x) * px);
        const every = Math.round(major / minor);
        const big = n % every === 0;
        const fade = 1 - Math.abs(at - w / 2) / (w / 2);
        g.globalAlpha = Math.min(1, fade * 2.2) * (0.35 + 0.65 * on);
        g.fillStyle = big ? soft : line;
        g.fillRect(at, h - (big ? 0.62 : n % every === every / 2 ? 0.46 : 0.3) * em, t, h);
        if (big && Math.abs(at - w / 2) > 0) { g.fillStyle = soft; g.fillText(approxText([String(Number((n * minor).toPrecision(9))), '0'], { ...format, mode: 'norm' }), at, h - 0.85 * em); }
      }
      g.globalAlpha = on;
      g.fillStyle = hot;
      g.fillRect(Math.round(w / 2 - dpr * 0.75), 0, Math.max(2, Math.round(1.5 * dpr)), h);
      g.globalAlpha = 1;
      void ink;
    };
    const from = { ...now.current };
    // Größenordnungen überblenden, statt kilometerweit zu scrollen.
    const far = Math.abs(goal.x - from.x) > 6 * Math.max(goal.r, from.r);
    if (far) from.x = goal.x - Math.sign(goal.x - from.x) * goal.r;
    const began = performance.now();
    let frame = 0;
    const step = () => {
      const p = calm() ? 1 : Math.min(1, (performance.now() - began) / 260);
      const e = 1 - (1 - p) ** 3;
      now.current = { x: from.x + (goal.x - from.x) * e, r: from.r * (goal.r / from.r) ** e, on: from.on + (goal.on - from.on) * e };
      draw();
      if (p < 1) frame = requestAnimationFrame(step);
    };
    step();
    const size = new ResizeObserver(draw);
    size.observe(c);
    return () => { cancelAnimationFrame(frame); size.disconnect(); };
  }, [value, reach, look, format]);
  return <canvas class="ruler" ref={canvas} aria-hidden="true" />;
}
