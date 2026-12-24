import { useEffect, useRef } from 'preact/hooks';
import type { Expr } from '../core/ast';
import { evalFast } from '../core/fast';
import { frameFor } from './frame';
import { angle, env, screenTheme, theme } from './state';
import { short } from './screens/parts';

/** Beide Seiten einer Gleichung als Kurven, die Lösungen als rote Haarlinien an ihren Schnittpunkten. */
export function Crossing({ sides, name, at }: { sides: [Expr, Expr]; name: string; at: number[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!;
    const draw = () => {
      const g = c.getContext('2d')!;
      const dpr = devicePixelRatio;
      const w = (c.width = Math.round(c.clientWidth * dpr));
      const h = (c.height = Math.round(c.clientHeight * dpr));
      if (w < 40 || h < 30 * dpr) return;
      const css = getComputedStyle(c);
      const color = (v: string) => css.getPropertyValue(v);
      const f = (e: Expr) => (x: number) => evalFast(e, env.value, angle.value, { [name]: x });
      const [left, right] = [f(sides[0]), f(sides[1])];
      const { x0, x1, y0, y1 } = frameFor(at, left, right);
      const px = (x: number) => ((x - x0) / (x1 - x0)) * w;
      const foot = Math.round(parseFloat(css.fontSize) * 1.35 * dpr);
      const py = (y: number) => (h - foot) * (1 - (y - y0) / (y1 - y0));
      const hair = Math.max(1, Math.round(dpr));
      g.fillStyle = color('--line');
      if (y0 < 0 && y1 > 0) g.fillRect(0, Math.round(py(0)), w, hair);
      if (x0 < 0 && x1 > 0) g.fillRect(Math.round(px(0)), 0, hair, h - foot);
      g.lineWidth = 2 * dpr;
      g.lineJoin = 'round';
      ([[right, '--plot2'], [left, '--plot1']] as const).forEach(([fn, tone]) => {
        g.strokeStyle = color(tone);
        g.beginPath();
        let on = false;
        for (let i = 0; i <= w; i += dpr) {
          const y = fn(x0 + (i / w) * (x1 - x0));
          const ok = Number.isFinite(y) && Math.abs(y - (y0 + y1) / 2) < (y1 - y0) * 3;
          if (ok) { if (on) g.lineTo(i, py(y)); else g.moveTo(i, py(y)); }
          on = ok;
        }
        g.stroke();
      });
      g.clearRect(0, h - foot, w, foot);
      g.font = `${parseFloat(css.fontSize) * 0.9 * dpr}px Bahnschrift, sans-serif`;
      g.textBaseline = 'bottom';
      let free = -Infinity;
      for (const x of at) {
        g.fillStyle = color('--hot');
        g.fillRect(Math.round(px(x)), Math.round(py(left(x))) || 0, hair, h - foot - (py(left(x)) || 0) + 3 * dpr);
        g.beginPath(); g.arc(px(x), py(left(x)), 3.5 * dpr, 0, 7); g.fill();
        const text = short(x, 4);
        const wide = g.measureText(text).width;
        const l = Math.max(2 * dpr, Math.min(w - wide - 2 * dpr, px(x) - wide / 2));
        if (l < free + 6 * dpr) continue;
        g.fillStyle = color('--ink');
        g.fillText(text, l, h);
        free = l + wide;
      }
    };
    draw();
    const o = new ResizeObserver(draw);
    o.observe(c);
    return () => o.disconnect();
  }, [sides, name, at.join(), screenTheme.value, theme.value]);
  return <canvas class="crossing" ref={canvas} />;
}
