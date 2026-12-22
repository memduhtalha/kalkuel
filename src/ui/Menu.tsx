import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { CONSTANTS, shownLatex } from '../core/constants';
import { evalFast } from '../core/fast';
import { parse } from '../core/parse';
import { t } from '../i18n';
import { AREAS, type Mode } from './areas';
import { openMode } from './act';
import { useSoft } from './soft';
import { angle, bits, code, entries, env, equation, functions, matrix, mode, screenTheme, sheet } from './state';
import { onCommand } from './target';
import { Result, Tex } from './Tex';
import { short } from './screens/parts';
import './menu.css';

const at = signal(0);
const digit = (i: number) => '1234567890,'[i] ?? '';

/** Kleine Kurve der ersten Funktion, wie sie im Graph zuletzt stand. */
function Spark({ latex }: { latex: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const dpr = devicePixelRatio;
    const w = (c.width = Math.round(c.clientWidth * dpr));
    const h = (c.height = Math.round(c.clientHeight * dpr));
    const css = getComputedStyle(c);
    const r = parse(latex);
    if (!r.ok) return;
    const ys = Array.from({ length: w }, (_, i) => evalFast(r.value, env.value, angle.value, { x: ((i / w) * 2 - 1) * 4 }));
    const sizes = ys.filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b);
    const top = (sizes[Math.floor(sizes.length * 0.7)] || 1) * 1.15;
    const y = (v: number) => h / 2 - (v / top) * (h / 2);
    g.fillStyle = css.getPropertyValue('--line');
    g.fillRect(0, Math.round(h / 2), w, Math.max(1, Math.round(dpr)));
    g.fillRect(Math.round(w / 2), 0, Math.max(1, Math.round(dpr)), h);
    g.strokeStyle = css.getPropertyValue('--plot1');
    g.lineWidth = 2 * dpr;
    g.beginPath();
    ys.forEach((v, i) => (Number.isFinite(v) && Math.abs(v) < top * 6 && i > 0 && Number.isFinite(ys[i - 1]!) ? g.lineTo(i, y(v)) : g.moveTo(i, y(Number.isFinite(v) ? v : 0))));
    g.stroke();
  }, [latex, screenTheme.value]);
  return <canvas class="spark" ref={canvas} />;
}

/** Was in einem Bereich gerade liegt: Das Menü zeigt es, bevor man ihn öffnet. */
function preview(id: Mode): ComponentChildren {
  const last = entries.value.at(-1);
  const f = functions.value.find((x) => x.trim());
  const c = CONSTANTS[0]!;
  switch (id) {
    case 'calc': return last && <span class="now"><Result value={last} decimal={last.decimal} /></span>;
    case 'graph': return f && <><Spark latex={f} /><span class="now small"><Tex>{`f(x)=${f}`}</Tex></span></>;
    case 'solve': return equation.value && <span class="now small"><Tex>{equation.value}</Tex></span>;
    case 'table': {
      const r = f ? parse(f) : null;
      return r?.ok && <table>{[-1, 0, 1, 2].map((x) => <tr key={x}><td>{short(x)}</td><td>{short(evalFast(r.value, env.value, angle.value, { x }), 5)}</td></tr>)}</table>;
    }
    case 'constants': return <span class="now small"><Tex>{`${c.symbol}=${shownLatex(c)}`}</Tex></span>;
    case 'matrix': return <span class="now small"><Tex>{`\\begin{pmatrix}${matrix.value.cells.slice(0, matrix.value.rows).map((r) => r.slice(0, matrix.value.cols).join('&')).join('\\\\')}\\end{pmatrix}`}</Tex></span>;
    case 'base': return <span class="now mono">0x{BigInt(bits.value.value).toString(16).toUpperCase()}</span>;
    case 'python': return <pre>{code.value.split('\n').slice(0, 5).join('\n')}</pre>;
    default: return null;
  }
}

/**
 * Das Menü ist eine Skala: ein Teilstrich je Bereich, die rote Haarlinie gleitet zum gewählten. Unten steht groß,
 * wohin es geht und was dort zuletzt lag. Die Ziffer am Teilstrich öffnet den Bereich direkt.
 */
export function Menu() {
  const box = useRef<HTMLDivElement>(null);
  const i = at.value;
  const a = AREAS[i]!;
  useEffect(() => { at.value = Math.max(0, AREAS.findIndex((x) => x.id === mode.value)); box.current!.focus(); }, []);
  const step = (d: number) => () => { at.value = (at.value + d + AREAS.length) % AREAS.length; };
  const open = () => openMode(AREAS[at.value]!.id);
  useEffect(() => onCommand({ left: step(-1), right: step(1), up: step(-1), down: step(1), ok: open, equals: open }, 10), []);
  useSoft([
    { label: t('Öffnen'), act: open }, { label: t('Verlauf'), act: () => (sheet.value = 'history') }, { label: t('Variablen'), act: () => (sheet.value = 'vars') },
    { label: t('Funktion'), act: () => (sheet.value = 'search') }, { label: t('Einstell.'), act: () => (sheet.value = 'settings') }, { label: t('Hilfe'), act: () => (sheet.value = 'help') },
  ], 10);
  return (
    <div class="menu" ref={box} tabIndex={-1} style={{ '--at': i, '--n': AREAS.length }} onWheel={(e) => step(e.deltaY > 0 ? 1 : -1)()}>
      <div class="drum" role="listbox" aria-label={t('Alle Bereiche')}>
        {AREAS.map((x, n) => (
          <button key={x.id} data-skip tabIndex={-1} role="option" aria-selected={n === i} aria-label={t(x.name)} onPointerEnter={(e) => { if (e.movementX || e.movementY) at.value = n; }} onClick={() => openMode(x.id)}>
            <span dangerouslySetInnerHTML={{ __html: x.icon }} /><b>{digit(n)}</b>
          </button>
        ))}
        <i class="hair" />
      </div>
      <div class="goal" key={a.id}>
        <div class="title"><h2>{t(a.name)}</h2><p>{t(a.hint)}</p></div>
        <div class="peek">{preview(a.id)}</div>
      </div>
    </div>
  );
}
