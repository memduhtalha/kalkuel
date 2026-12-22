import { useEffect, useRef } from 'preact/hooks';
import { evalFast } from '../../core/fast';
import { approxText, numberFormat } from '../../core/format';
import { t } from '../../i18n';
import { parse } from '../../core/parse';
import { type Camera, curve, gridStep, HOME, pan, type Point, readWheel, type Size, specialPoints, toPixel, toWorld, zoomAt } from '../camera';
import { ICON } from '../keys';
import { MathInput, readLatex } from '../MathInput';
import { angle, env, functions, tilt } from '../state';
import { getField, onCommand } from '../target';

const COLORS = ['#0f6b5c', '#c93f23', '#2f5fb3', '#8a4fa3'];
const LETTERS = ['f', 'g', 'h', 'k'];
const KIND = { zero: 'Nullstelle', extremum: 'Extrempunkt', cross: 'Schnittpunkt' };
const FONT = '"Segoe UI Variable Text","Segoe UI",sans-serif';

let camera: Camera | null = null;
let redraw = () => {};
const round = (v: number, digits = 6) => approxText([Number(v.toPrecision(digits)).toString(), '0'], { ...numberFormat.value, mode: 'norm' });

/** Achsenzahl; sehr große und kleine als Zehnerpotenz mit echter Hochzahl. */
function tick(v: number): string {
  const a = Math.abs(v);
  if (a < 1e6 && a >= 1e-4) return round(v);
  const e = Math.floor(Math.log10(a) + 1e-9);
  const high = [...String(e)].map((c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)])).join('');
  return `${round(v / 10 ** e, 4)}·10${high}`;
}

type F = (x: number) => number;
function compile(latex: string): F | string | null {
  if (!latex.trim()) return null;
  // „y = …“ und „f(x) = …“ sind auch erlaubt.
  const r = parse(readLatex(latex.includes('=') ? latex.slice(latex.lastIndexOf('=') + 1) : latex));
  if (!r.ok) return r.error.message;
  const free = { x: 0 };
  const e = env.value;
  const a = angle.value;
  const f = (x: number) => {
    free.x = x;
    return evalFast(r.value, e, a, free);
  };
  const values = Array.from({ length: 41 }, (_, i) => f(-10.013 + i * 0.5));
  return values.some(Number.isFinite) || [0.001, 25.3, 1000.7].some((x) => Number.isFinite(f(x))) ? f : t('Das lässt sich hier nicht zeichnen. Nutze x als Variable.');
}

export function Graph() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hover = useRef<{ px: number; py: number } | null>(null);
  const compiled = functions.value.map(compile);

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext('2d', { alpha: false })!;
    const fs = compiled.map((f) => (typeof f === 'function' ? f : null));
    let size: Size = { w: 1, h: 1 };
    let points: Point[] = [];
    let frame = 0;

    const draw = () => {
      frame = 0;
      const cam = camera!;
      const dpr = c.width / size.w;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#f7f9f5';
      ctx.fillRect(0, 0, size.w, size.h);
      const crisp = (v: number) => (Math.round(v * dpr) + (lineDots % 2) / 2) / dpr;
      let lineDots = 1;
      const font = Math.min(15, Math.max(11, size.w / 32));
      ctx.font = `${font}px ${FONT}`;
      const from = toWorld(cam, size, 0, size.h);
      const to = toWorld(cam, size, size.w, 0);
      let step = gridStep(cam.scale, 48);
      // Lange Zahlen brauchen einen weiteren Abstand.
      for (let i = 0; i < 6; i++) {
        const widest = Math.max(...[from.x, to.x].map((v) => ctx.measureText(tick((Math.round(v / step) || 1) * step)).width));
        if (widest + 14 <= step / cam.scale) break;
        step = gridStep(step * 1.01, 1);
      }
      const zero = toPixel(cam, size, 0, 0);
      ctx.lineWidth = 1 / dpr;
      ctx.strokeStyle = '#d9e1dd';
      ctx.beginPath();
      const xs: number[] = [];
      const ys: number[] = [];
      for (let k = Math.ceil(from.x / step); k * step <= to.x; k++) xs.push(k);
      for (let k = Math.ceil(from.y / step); k * step <= to.y; k++) ys.push(k);
      for (const k of xs) { const x = crisp(toPixel(cam, size, k * step, 0).px); ctx.moveTo(x, 0); ctx.lineTo(x, size.h); }
      for (const k of ys) { const y = crisp(toPixel(cam, size, 0, k * step).py); ctx.moveTo(0, y); ctx.lineTo(size.w, y); }
      ctx.stroke();
      ctx.strokeStyle = '#5d6d69';
      lineDots = Math.max(1, Math.round(dpr));
      ctx.lineWidth = lineDots / dpr;
      ctx.beginPath();
      ctx.moveTo(0, crisp(zero.py)); ctx.lineTo(size.w, crisp(zero.py));
      ctx.moveTo(crisp(zero.px), 0); ctx.lineTo(crisp(zero.px), size.h);
      ctx.stroke();
      ctx.fillStyle = '#4d5c59';
      // Achsenzahlen bleiben am Rand stehen, wenn die Achse aus dem Bild wandert.
      const ly = Math.min(size.h - 5, Math.max(font + 2, zero.py + font + 2));
      ctx.textAlign = 'center';
      for (const k of xs) {
        const { px } = toPixel(cam, size, k * step, 0);
        const half = ctx.measureText(tick(k * step)).width / 2 + 2;
        if (k && px > half && px < size.w - half) ctx.fillText(tick(k * step), px, ly);
      }
      const right = zero.px > size.w - 34;
      ctx.textAlign = right ? 'right' : 'left';
      const lx = right ? Math.min(size.w - 4, zero.px - 5) : Math.max(4, zero.px + 5);
      for (const k of ys) if (k) ctx.fillText(tick(k * step), lx, toPixel(cam, size, 0, k * step).py + font / 3);

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.min(3, Math.max(2, size.w / 170));
      fs.forEach((f, i) => {
        if (!f) return;
        ctx.strokeStyle = COLORS[i]!;
        ctx.beginPath();
        const clamp = (v: number) => Math.max(-1e4, Math.min(1e4, v));
        for (const part of curve(f, from.x, to.x, Math.round(size.w * Math.min(2, dpr)), cam.scale * 3)) {
          part.forEach(([x, y], n) => {
            const p = toPixel(cam, size, x, y);
            if (n) ctx.lineTo(p.px, clamp(p.py));
            else ctx.moveTo(p.px, clamp(p.py));
          });
        }
        ctx.stroke();
      });
      ctx.restore();

      const seen = points.map((p) => ({ p, ...toPixel(cam, size, p.x, p.y) }));
      const dot = (x: number, y: number, r: number, fill: string) => {
        ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, r - 1.4, 0, 7); ctx.fillStyle = fill; ctx.fill();
      };
      for (const s of seen) dot(s.px, s.py, 4.4, '#16211f');

      const at = hover.current;
      if (!at) return;
      const near = seen.map((s) => ({ ...s, d: Math.hypot(s.px - at.px, s.py - at.py) })).sort((a, b) => a.d - b.d)[0];
      let label = '';
      let x = 0;
      let y = 0;
      let color = '#16211f';
      if (near && near.d < 16) {
        [x, y] = [near.px, near.py];
        label = `${KIND[near.p.kind]} (${round(near.p.x)} ; ${round(near.p.y)})`;
      } else {
        const wx = toWorld(cam, size, at.px, 0).x;
        const best = fs.flatMap((f, i) => {
          const v = f ? f(wx) : NaN;
          return Number.isFinite(v) ? [{ v, i, py: toPixel(cam, size, wx, v).py }] : [];
        }).sort((a, b) => Math.abs(a.py - at.py) - Math.abs(b.py - at.py))[0];
        if (!best || best.py < 0 || best.py > size.h) return;
        [x, y] = [at.px, best.py];
        color = COLORS[best.i]!;
        label = `${LETTERS[best.i]}(${round(wx, 4)}) = ${round(best.v, 5)}`;
      }
      dot(x, y, 5.6, color);
      const w = ctx.measureText(label).width + 14;
      const h = font + 9;
      const bx = Math.max(3, Math.min(size.w - w - 3, x - w / 2));
      const by = y - h - 11 < 2 ? y + 13 : y - h - 11;
      ctx.beginPath(); ctx.roundRect(bx, by, w, h, 5); ctx.fillStyle = '#16211f'; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(label, bx + 7, by + font + 2);
    };

    let idle = 0;
    const search = () => {
      const cam = camera!;
      points = specialPoints(fs.filter((f): f is F => !!f), toWorld(cam, size, 0, 0).x, toWorld(cam, size, size.w, 0).x);
      schedule();
    };
    const schedule = () => { frame ||= requestAnimationFrame(draw); };
    redraw = () => { schedule(); clearTimeout(idle); idle = window.setTimeout(search, 90); };

    const observer = new ResizeObserver(([e]) => {
      const box = e!.devicePixelContentBoxSize?.[0];
      size = { w: c.clientWidth, h: c.clientHeight };
      if (!size.w || !size.h) return;
      const css = c.getBoundingClientRect();
      // Genau ein Bildpunkt je Gerätepixel, sonst wird der Graph unscharf.
      const exact = (measured: number | undefined, want: number) => (measured && Math.abs(measured - want) <= 1 ? measured : Math.round(want));
      c.width = exact(box?.inlineSize, (tilt.value ? size.w : css.width) * devicePixelRatio);
      c.height = exact(box?.blockSize, (tilt.value ? size.h : css.height) * devicePixelRatio);
      camera ??= { x: HOME.x, y: HOME.y, scale: HOME.width / size.w };
      draw();
      search();
    });
    try { observer.observe(c, { box: 'device-pixel-content-box' }); } catch { observer.observe(c); }

    // Zwei Finger auf dem Touchscreen: alle aktiven Zeiger merken.
    const fingers = new Map<number, { x: number; y: number }>();
    const local = (e: MouseEvent) => {
      if (tilt.value) return { px: e.offsetX, py: e.offsetY };
      const r = c.getBoundingClientRect();
      return { px: e.clientX - r.left, py: e.clientY - r.top };
    };
    const down = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId);
      const { px, py } = local(e);
      fingers.set(e.pointerId, { x: px, y: py });
      c.classList.add('drag');
      if (e.pointerType === 'touch') hover.current = { px, py };
    };
    const move = (e: PointerEvent) => {
      const { px, py } = local(e);
      const old = fingers.get(e.pointerId);
      if (!old) {
        hover.current = { px, py };
        return schedule();
      }
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(old.x - other.x, old.y - other.y);
        const after = Math.hypot(px - other.x, py - other.y);
        camera = zoomAt(pan(camera!, (px - old.x) / 2, (py - old.y) / 2), size, (px + other.x) / 2, (py + other.y) / 2, before / Math.max(1, after));
      } else camera = pan(camera!, px - old.x, py - old.y);
      if (Math.hypot(px - old.x, py - old.y) > 0) hover.current = null;
      fingers.set(e.pointerId, { x: px, y: py });
      redraw();
    };
    const up = (e: PointerEvent) => { fingers.delete(e.pointerId); if (!fingers.size) c.classList.remove('drag'); };
    const leave = () => { hover.current = null; schedule(); };
    let padUntil = 0;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const m = readWheel(e as WheelEvent & { wheelDeltaY: number }, e.timeStamp < padUntil);
      if (m.kind === 'pan' || e.ctrlKey) padUntil = e.timeStamp + 350;
      const { px, py } = local(e);
      camera = m.kind === 'pan' ? pan(camera!, m.dx, m.dy) : zoomAt(camera!, size, px, py, m.factor);
      redraw();
    };
    const dbl = (e: MouseEvent) => { const { px, py } = local(e); camera = zoomAt(camera!, size, px, py, 0.5); redraw(); };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move); c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', leave); c.addEventListener('dblclick', dbl);
    c.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect(); cancelAnimationFrame(frame); clearTimeout(idle);
      c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up); c.removeEventListener('pointerleave', leave); c.removeEventListener('dblclick', dbl);
      c.removeEventListener('wheel', wheel);
    };
  }, [functions.value, env.value, angle.value, numberFormat.value]);

  const zoom = (factor: number) => {
    const s = { w: canvas.current!.clientWidth, h: canvas.current!.clientHeight };
    camera = factor ? zoomAt(camera!, s, s.w / 2, s.h / 2, factor) : { x: HOME.x, y: HOME.y, scale: HOME.width / s.w };
    redraw();
  };
  const set = (i: number, v: string) => (functions.value = functions.value.map((f, k) => (k === i ? v : f)));

  useEffect(() => onCommand({
    equals: () => redraw(),
    clear: () => {
      const f = getField();
      const i = [...document.querySelectorAll('.fn')].findIndex((el) => el.contains(f));
      if (i >= 0) set(i, '');
      f?.focus();
    },
  }), []);

  return (
    <div class="view graph">
      <div class="plot">
        <canvas ref={canvas} aria-label={t('Graph: ziehen verschiebt, Mausrad zoomt')} />
        <div class="zoom">
          {functions.value.length < 4 && <button class="add" title={t('Weitere Funktion zeichnen')} onClick={() => (functions.value = [...functions.value, ''])}>+ f(x)</button>}
          <button title={t('Vergrößern')} onClick={() => zoom(1 / 1.5)}>+</button>
          <button title={t('Verkleinern')} onClick={() => zoom(1.5)}>−</button>
          <button title={t('Ausschnitt zurücksetzen')} onClick={() => zoom(0)}>1:1</button>
        </div>
      </div>
      <div class="fns">
        {functions.value.map((f, i) => (
          <div class="fn" key={i} style={{ '--fn': COLORS[i] }} title={typeof compiled[i] === 'string' ? compiled[i] : undefined}>
            <b>{LETTERS[i]}(x) =</b>
            <MathInput value={f} label={t('Funktion {n}', { n: LETTERS[i]! })} hint={t('Term mit x')} focus={i === 0} onInput={(v) => set(i, v)} />
            {typeof compiled[i] === 'string' && <span class="warn" role="status">{compiled[i]}</span>}
            {functions.value.length > 1 && (
              <button title={t('Funktion entfernen')} aria-label={t('Funktion {n} entfernen', { n: LETTERS[i]! })} onClick={() => (functions.value = functions.value.filter((_, k) => k !== i))}
                dangerouslySetInnerHTML={{ __html: ICON.close }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
