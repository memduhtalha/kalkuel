import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Expr } from '../../core/ast';
import { evalFast } from '../../core/fast';
import { type Approx, approxLatex, approxText, localLatex, numberFormat } from '../../core/format';
import { canonical } from '../../core/parse';
import type { Answer } from '../../engine/client';
import { message, t } from '../../i18n';
import { type Mark, marks } from '../../core/analysis';
import { curve } from '../camera';
import { focusStop } from '../nav';
import { present } from '../result';
import { Ruler } from '../Ruler';
import { niceStep } from '../scale';
import { useWidth } from '../screens/parts';
import { useSoft } from '../soft';
import { engine, mode, say, screenTheme, theme, sheet } from '../state';
import { subject, type Subject } from '../subject';
import { getField, insert, onCommand } from '../target';
import { Tex } from '../Tex';
import './insight.css';

type Args = Record<string, string | Approx>;
interface Fact { id: string; name: string; args?: Args; latex?: string; approx?: Approx; text?: string; note?: string; unit?: string; guess?: true; use?: string }
interface Facts {
  kind: 'integer' | 'rational' | 'real' | 'complex' | 'term' | 'infinite' | 'check'; facts: Fact[];
  value?: Answer; decimal?: boolean; variable?: string; verdict?: 'true' | 'always' | 'likely' | 'false' | 'some' | 'never'; title?: string; latex?: string;
}
interface Part { sign: string; whole: string; digits: string; ends: boolean }

/** So viele Zeilen stehen zuerst da. */
const GLANCE = 4;
/** Das Wichtigste zuerst; lohnt sich das Kürzen nicht, steht gleich alles da. */
export const glance = <T,>(facts: T[], all: boolean): T[] => (all || facts.length <= GLANCE + 1 ? facts : facts.slice(0, GLANCE));
const COUNTS = [50, 100, 500, 1000, 5000];
const LANDMARKS: [string, number][] = [['π', Math.PI], ['e', Math.E], ['√2', Math.SQRT2]];
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const size = (v: number) => Math.floor(Math.log10(Math.abs(v) || 1));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const axis = (v: number) => approxText([String(Number(v.toPrecision(6))), '0'], { ...numberFormat.value, mode: 'norm' });
const colors = (c: Element) => { const css = getComputedStyle(c); return (name: string) => css.getPropertyValue(name); };

/** Hochzahlen im Text: 3·10^−6 wird 3·10⁻⁶. */
const raised = (s: string) => s.replace(/\^(−?)(\d+)/g, (_, m: string, d: string) => (m && '⁻') + [...d].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]).join(''));
/** Werte in Texten kommen als Näherung aus dem Kern und bekommen erst hier ihr Format; Abweichungen reichen auf drei Stellen. */
const say3 = (args: Args = {}) => Object.fromEntries(Object.entries(args).map(([k, v]) =>
  [k, typeof v === 'string' ? v : raised(k === 'e' ? approxText([Number(Number(v[0]).toPrecision(3)).toString(), '0'], { ...numberFormat.value, mode: 'norm' }) : approxText(v))]));

/** Freie Buchstaben einer Formel. */
function letters(e: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(e)) e.forEach((x) => letters(x, out));
  else if (e && typeof e === 'object') {
    const x = e as { t?: string; n?: unknown };
    if (x.t === 'sym' && typeof x.n === 'string') out.add(x.n);
    else Object.values(x).forEach((v) => letters(v, out));
  }
  return out;
}

function copyText(text: string): void {
  void navigator.clipboard.writeText(text).then(() => say(t('Kopiert: {text}', { text: text.length > 34 ? `${text.slice(0, 32)}…` : text })), () => say(t('Kopieren ging nicht')));
}

/** Steht im Feld noch die betrachtete Eingabe, ersetzt der Wert sie; sonst kommt er an den Cursor. */
function use(tex: string, seen: string): void {
  sheet.value = null;
  mode.value = 'calc';
  requestAnimationFrame(() => {
    const f = getField();
    f?.focus();
    const same = !!f && canonical(f.value) === canonical(seen);
    if (same) f.executeCommand('selectAll');
    insert({ tex: !same && f?.value && /[+-]/.test(tex.slice(1)) ? `\\left(${tex}\\right)` : tex, text: '' });
  });
}

/** Zeichenfläche in Gerätepixeln, die bei Größe, Farben und Zahlenformat neu gezeichnet wird. */
function Drawing({ paint, deps, label }: { paint: (g: CanvasRenderingContext2D, w: number, h: number, dpr: number, em: number) => void; deps: unknown[]; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!;
    const draw = () => {
      const dpr = devicePixelRatio;
      const em = parseFloat(getComputedStyle(c).fontSize) * dpr;
      c.width = Math.round(c.clientWidth * dpr);
      c.height = Math.round(c.clientHeight * dpr);
      const g = c.getContext('2d')!;
      g.font = `${Math.max(0.74 * em, 9.5 * dpr)}px ${getComputedStyle(c).fontFamily}`;
      paint(g, c.width, c.height, dpr, em);
    };
    draw();
    const o = new ResizeObserver(draw);
    o.observe(c);
    return () => o.disconnect();
  }, [...deps, screenTheme.value, theme.value, numberFormat.value]);
  return <canvas class="drawing" ref={canvas} role="img" aria-label={label} />;
}

/** Läuft weich zum neuen Wert, in gleichen Verhältnissen statt gleichen Schritten. */
function useGlide(goal: number): number {
  const [now, set] = useState(goal);
  const at = useRef(goal);
  useEffect(() => {
    const from = at.current;
    if (from === goal) return;
    const began = performance.now();
    let frame = 0;
    const step = () => {
      const p = calm() ? 1 : Math.min(1, (performance.now() - began) / 240);
      at.current = p === 1 ? goal : from * (goal / from) ** (1 - (1 - p) ** 3);
      set(at.current);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [goal]);
  return now;
}

const curves = (s: Subject, variable: string) => (s.sides ?? [s.expr]).map((e: Expr) => (x: number) => evalFast(e, s.env, s.angle, { [variable]: x }));

/** Der erste Ausschnitt zeigt, was passiert: Nullstellen, Extrempunkte und Schnittpunkte in der Nähe von 0. */
function frame(s: Subject, variable: string): { reach: number; points: Mark[] } {
  const turn = s.angle !== 'rad' && /\\(sin|cos|tan|cot|sec|csc)/.test(s.latex) ? 60 : 1;
  const fs = curves(s, variable);
  const points = marks(fs, -20 * turn, 20 * turn).filter((p) => (fs.length < 2 ? ['zero', 'max', 'min'].includes(p.kind) : p.kind === 'cross')).sort((a, b) => Math.abs(a.x) - Math.abs(b.x)).slice(0, 5);
  return { reach: points.length ? clamp(Math.abs(points.at(-1)!.x) * 1.7, turn, 30 * turn) : 5 * turn, points };
}

/** Kleine Kurve; bei einer Gleichung beide Seiten. `at`: rote Haarlinie an der gewählten Lösung. */
function Curves({ s, variable, reach, points, at }: { s: Subject; variable: string; reach: number; points: Mark[]; at: number | null }) {
  const r = useGlide(reach);
  const fs = curves(s, variable);
  return <Drawing label={t('Kurve, ← und → ändern den Ausschnitt')} deps={[s, variable, r, at]} paint={(g, w, h, dpr, em) => {
    const color = colors(g.canvas);
    const ys = fs.flatMap((f) => Array.from({ length: 121 }, (_, i) => f(-r + (i * r) / 60))).filter(Number.isFinite).sort((a, b) => a - b);
    // Ohne die äußersten Werte, sonst drückt eine Polstelle alles andere platt.
    const seen = points.filter((p) => Math.abs(p.x) <= r).map((p) => p.y);
    const lo = Math.min(0, ys[Math.floor(ys.length * 0.12)] ?? -1, ...seen);
    const hi = Math.max(0, ys[Math.ceil(ys.length * 0.88) - 1] ?? 1, ...seen);
    const pad = (hi - lo || 2) * 0.16;
    const [y0, y1] = [lo - pad, hi + pad];
    const px = (x: number) => ((x + r) / (2 * r)) * w;
    const py = (y: number) => h - ((y - y0) / (y1 - y0)) * h;
    const thin = Math.max(1, Math.round(dpr * 0.9));
    const zero = Math.round(py(0));
    g.fillStyle = color('--line');
    g.fillRect(0, zero, w, thin);
    g.fillRect(Math.round(w / 2), 0, thin, h);
    const step = niceStep((3.4 * em * 2 * r) / w);
    g.textAlign = 'center';
    for (let n = Math.ceil(-r / step); n * step <= r; n++) {
      const x = Math.round(px(n * step));
      g.fillStyle = color('--soft');
      g.fillRect(x, zero - 0.2 * em, thin, 0.4 * em);
      if (n && x > 1.5 * em && x < w - 1.5 * em) g.fillText(axis(n * step), x, zero + 1.15 * em < h ? zero + 1.15 * em : zero - 0.45 * em);
    }
    fs.forEach((f, i) => {
      g.strokeStyle = color(`--plot${i + 1}`);
      g.lineWidth = Math.max(1.5, 1.6 * dpr);
      g.lineJoin = 'round';
      g.beginPath();
      for (const piece of curve(f, -r, r, Math.min(600, Math.round(w / dpr)), (y1 - y0) / 4)) {
        // Weit außerhalb abschneiden, sonst verrechnet sich die Zeichenfläche.
        piece.forEach(([x, y], k) => g[k ? 'lineTo' : 'moveTo'](px(x), clamp(py(y), -h, 2 * h)));
      }
      g.stroke();
    });
    if (at !== null && Math.abs(at) <= r) { g.fillStyle = color('--hot'); g.fillRect(Math.round(px(at) - dpr * 0.75), 0, Math.max(2, Math.round(1.5 * dpr)), h); }
  }} />;
}

/** Komplexe Zahl als Zeiger: Länge ist der Betrag, Richtung der Winkel. */
function Plane({ re, im, zoom }: { re: number; im: number; zoom: number }) {
  const r = useGlide(Math.hypot(re, im) * 1.25 * 10 ** -zoom);
  return <Drawing label={t('Geometrische Ansicht der komplexen Zahl')} deps={[re, im, r]} paint={(g, w, h, dpr, em) => {
    const color = colors(g.canvas);
    const k = h / 2 / r;
    const [ox, oy] = [Math.round(w / 2), Math.round(h / 2)];
    const thin = Math.max(1, Math.round(dpr * 0.9));
    g.fillStyle = color('--line');
    g.fillRect(0, oy, w, thin);
    g.fillRect(ox, 0, thin, h);
    const step = niceStep((3 * em) / k);
    g.textAlign = 'center';
    for (let n = Math.ceil(-ox / k / step); n * step * k <= ox; n++) {
      const x = Math.round(ox + n * step * k);
      g.fillStyle = color('--soft');
      g.fillRect(x, oy - 0.2 * em, thin, 0.4 * em);
      if (n && x > 1.5 * em && x < w - 1.5 * em) g.fillText(axis(n * step), x, oy + 1.2 * em);
      if (Math.abs(n * step * k) < oy) g.fillRect(ox - 0.2 * em, Math.round(oy - n * step * k), 0.4 * em, thin);
    }
    g.strokeStyle = color('--soft');
    g.lineWidth = thin;
    g.beginPath();
    g.arc(ox, oy, Math.hypot(re, im) * k, 0, 2 * Math.PI);
    g.stroke();
    g.strokeStyle = g.fillStyle = color('--hot');
    g.lineWidth = Math.max(2, 1.5 * dpr);
    g.beginPath();
    g.moveTo(ox, oy);
    g.lineTo(ox + re * k, oy - im * k);
    g.stroke();
    g.beginPath();
    g.arc(ox + re * k, oy - im * k, 0.22 * em, 0, 2 * Math.PI);
    g.fill();
  }} />;
}

/** Zahlenstrahl mit der Zahl als Haarlinie; `other` ist bei einer Gleichung die rechte Seite. */
function NumberLine({ value, reach, other }: { value: number; reach: number; other?: number }) {
  const marks: [string, number, boolean][] = other === undefined ? LANDMARKS.map(([n, x]) => [n, x, false]) : [[t('rechts'), other, true]];
  return (
    <div class="strip" role="img" aria-label={t('Zahlenstrahl, ← und → ändern den Ausschnitt')}>
      <Ruler value={value} reach={reach} />
      {marks.map(([name, x, twin]) => {
        const at = 50 + ((x - value) / reach) * 50;
        const seen = at > 3 && at < 97 && (twin || Math.abs(at - 50) > 4);
        return <i key={name} class={twin ? 'twin' : ''} style={{ left: `${clamp(at, -10, 110)}%`, opacity: seen ? 1 : 0 }}>{name}</i>;
      })}
    </div>
  );
}

/** Lange Listen und Produkte in Stücken, damit sie umbrechen können. */
function Pieces({ latex, by, sign, most = Infinity }: { latex: string; by: string; sign: string; most?: number }) {
  const parts = latex.split(by);
  const all = parts.length > most + 1 ? [...parts.slice(0, most), '\\ldots'] : parts;
  return <>{all.map((p, i) => <span class="piece" key={i}><Tex>{p}</Tex>{i < all.length - 1 && sign}</span>)}</>;
}

/** `open`: Die Zeile ist gewählt und zeigt auch lange Listen ganz. */
function Value({ f: fact, open }: { f: Fact; open: boolean }) {
  // MathLive kennt \dots nur in seinen Feldern, nicht beim reinen Setzen.
  const f = fact.latex ? { ...fact, latex: fact.latex.replaceAll('\\dots', '\\ldots') } : fact;
  const most = open ? Infinity : 8;
  if (f.text) return <span class="words">{t(f.text, say3(f.args))}</span>;
  if (!f.latex) {
    const v = Number(f.approx![0]);
    const exact = Number(f.approx![1]) === 0 && Number(v.toPrecision(10)) === v && numberFormat.value.mode === 'norm';
    return <Tex>{`${exact ? '' : '\\approx '}${approxLatex(f.approx!)}${f.unit ?? ''}`}</Tex>;
  }
  if (f.latex.includes(';\\;')) return <Pieces latex={f.latex} by={';\\;'} sign={numberFormat.value.decimal === '.' ? ',' : ';'} most={most} />;
  if (f.id === 'factors' && f.latex.length > 60) return <Pieces latex={f.latex} by=" \cdot " sign=" ·" most={most} />;
  if (!f.approx) return <Tex>{f.latex + (f.unit ?? '')}</Tex>;
  const p = present({ latex: f.latex, approx: f.approx, plusC: false }, false);
  return <>{p.side && <span class="side"><Tex>{p.side}</Tex></span>}<Tex>{p.main}</Tex></>;
}

const factText = (f: Fact): string => (f.text ? t(f.text, say3(f.args)) : f.latex ? localLatex(f.latex).replaceAll('\\;', ' ') : approxText(f.approx!));

/** Schrumpft den Wert, bis er in eine Zeile passt. */
function Fit({ children, on }: { children: preact.ComponentChildren; on: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const width = useRef(0);
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => {
      el.style.fontSize = '';
      const k = el.clientWidth / el.scrollWidth;
      if (k < 1) el.style.fontSize = `${Math.max(0.42, k * 0.98) * 100}%`;
    };
    fit();
    const o = new ResizeObserver(() => { if (el.clientWidth !== width.current) { width.current = el.clientWidth; fit(); } });
    o.observe(el);
    return () => o.disconnect();
  }, [on]);
  return <div class="fit"><div class="in" ref={box}>{children}</div></div>;
}

/** Viele Stellen in Zehnerblöcken, am Rand die Nummer der letzten Stelle jeder Zeile. */
function Digits({ parts }: { parts: Part[] }) {
  const [box, width] = useWidth();
  const [em, setEm] = useState(16);
  useLayoutEffect(() => { if (box.current) setEm(parseFloat(getComputedStyle(box.current).fontSize)); }, [width]);
  const cols = clamp(Math.floor((width / em - 5) / 6.6), 1, 10);
  return (
    <div class="many" ref={box}>
      {parts.map((p, i) => {
        const blocks = p.digits.match(/.{1,10}/g) ?? [];
        const lines = Array.from({ length: Math.ceil(blocks.length / cols) }, (_, n) => blocks.slice(n * cols, (n + 1) * cols));
        return (
          <section key={i}>
            {parts.length > 1 && <h3 class="head">{i ? t('Imaginärteil') : t('Realteil')}</h3>}
            <p class="whole">{p.sign && '−'}{p.whole.length > 10 ? p.whole.replace(/\B(?=(\d{10})+$)/g, ' ') : p.whole}{p.digits && numberFormat.value.decimal}</p>
            {lines.map((l, n) => <p key={n}><small>{Math.min(p.digits.length, (n + 1) * cols * 10)}</small>{l.map((b, k) => <span key={k}>{b}</span>)}</p>)}
            <p class="note">{p.ends ? t('Alle Stellen, danach kommen nur Nullen') : t('{n} Stellen nach dem Komma', { n: p.digits.length })}</p>
          </section>
        );
      })}
    </div>
  );
}

/** Einblick in `subject`: andere Schreibweisen, Eigenschaften, mehr Stellen; bei einer Gleichung, ob sie stimmt. */
export function Insight() {
  const s = subject.value;
  const [data, setData] = useState<Facts | null>(null);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(0);
  /** −1: der Wert selbst, sonst die Zeile. */
  const [row, setRow] = useState(-1);
  /** Gesetzt: Ansicht mit vielen Stellen. */
  const [count, setCount] = useState<number | null>(null);
  const [parts, setParts] = useState<Part[] | null>(null);
  const [all, setAll] = useState(false);
  /** Zahlenstrahl nur auf Wunsch; Kurve und komplexe Zahl zeigen selbst etwas. */
  const [strip, setStrip] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!s) return;
    let live = true;
    setData(null); setError(''); setZoom(0); setRow(-1); setCount(null); setParts(null); setAll(false); setStrip(false);
    const { expr, sides, env, angle } = s;
    // Der Kern schickt jeden Eintrag, sobald er fertig ist. Bricht er ab, bleibt stehen, was schon da ist.
    void engine.run<{ ok: true } & Facts>({ kind: 'insight', what: sides ? 'check' : 'facts', expr, sides, env, angle }, 9000, 'insight', (text) => {
      if (!live) return;
      const m = JSON.parse(text) as Facts & { fact?: Fact };
      setData((d) => (m.fact ? d && { ...d, facts: [...d.facts, m.fact] } : m));
    }).then((r) => {
      if (!live) return;
      if (r.ok) setData(r);
      else setData((d) => { if (!d) setError(message(r.error)); return d; });
    });
    return () => { live = false; engine.cancel('insight'); };
  }, [s]);

  useEffect(() => {
    if (!s || count === null) return;
    let live = true;
    void engine.run<{ ok: true; parts: Part[] }>({ kind: 'insight', what: 'digits', expr: s.expr, env: s.env, angle: s.angle, count }, 15_000, 'insight').then((r) => {
      if (!live) return;
      if (r.ok) setParts(r.parts);
      else { say(message(r.error)); setCount(null); }
    });
    return () => { live = false; };
  }, [s, count]);

  const many = count !== null;
  useEffect(() => { if (!many && top.current) focusStop(top.current); }, [many, s]);

  const approx = data?.value?.approx ?? null;
  const pair = data?.kind === 'check' ? ['leftside', 'rightside'].map((id) => data.facts.find((f) => f.id === id)?.approx) : [];
  const names = s ? [...letters(s.sides ?? s.expr)] : [];
  const real = (a?: Approx | null) => (a && Number(a[1]) === 0 && Number.isFinite(Number(a[0])) ? Number(a[0]) : null);
  const number = names.length ? null : real(data?.kind === 'check' ? pair[0] : approx);
  const other = names.length ? null : real(pair[1]);
  const gap = number !== null && other !== null ? Math.abs(other - number) : 0;
  // Bei zwei Werten beginnt der Ausschnitt dort, wo man den Abstand sieht.
  const start = gap ? clamp(size(number!) - size(gap), -6, 7) : 0;
  const line = number === null ? null : { value: number, reach: 1.6 * 10 ** (size(number) - start - zoom), other: other !== null && gap ? other : undefined };
  const variable = names.length === 1 && data && (data.kind === 'term' || data.kind === 'check') ? names[0]! : null;
  const view = useMemo(() => (s && variable ? frame(s, variable) : null), [s, variable]);
  const picked = data?.facts[row];
  const solution = picked?.id === 'solution' ? real(picked.approx) : null;

  const scale = (d: number) => setZoom((z) => clamp(z + d, variable ? -8 : -6 - start, variable ? 8 : 7 - start));
  const turn = (d: number) => setCount((c) => COUNTS[clamp(COUNTS.indexOf(c!) + d, 0, COUNTS.length - 1)]!);
  const scroll = (d: number) => list.current?.scrollBy({ top: d * list.current.clientHeight * 0.8, behavior: calm() ? 'auto' : 'smooth' });
  // Der Cursor geht gleich in die erste neue Zeile.
  const unfold = () => { setAll(true); requestAnimationFrame(() => { const el = list.current?.querySelectorAll<HTMLElement>('.fact')[GLANCE]; if (el) focusStop(el); }); };
  const act = useRef({ many, scale, turn, scroll, copy: () => {} });

  const input = s && !s.sides ? s.latex : null;
  const digitsText = () => parts!.map((p) => `${p.sign}${p.whole}${p.digits && numberFormat.value.decimal}${p.digits}`).join(' ; ');
  const copy = () => {
    if (many) { if (parts) copyText(digitsText()); return; }
    if (picked) copyText(factText(picked));
    else if (data?.value?.approx && !data.value.latex) copyText(approxText(data.value.approx));
    else if (s) copyText(localLatex(data?.value?.latex ?? s.latex));
  };
  act.current = { many, scale, turn, scroll, copy };
  useEffect(() => onCommand({
    left: () => (act.current.many ? act.current.turn(-1) : act.current.scale(-1)),
    right: () => (act.current.many ? act.current.turn(1) : act.current.scale(1)),
    up: () => (act.current.many ? act.current.scroll(-1) : false),
    down: () => (act.current.many ? act.current.scroll(1) : false),
    copy: () => act.current.copy(),
    clear: () => { if (!act.current.many) return false; setCount(null); },
  }, 10), []);

  const own = data?.kind === 'check' ? undefined : data?.value?.latex ?? input ?? undefined;
  const put = (tex: string | undefined) => (tex ? use(tex, s!.latex) : say(t('Diese Zeile hat keinen Wert zum Einsetzen')));
  const target = row < 0 ? own : picked?.use;
  useSoft(many ? [
    { label: t('− Stellen'), act: () => turn(-1), off: count === COUNTS[0] }, { label: t('+ Stellen'), act: () => turn(1), off: count === COUNTS.at(-1) },
    { label: t('Kopieren'), act: copy, off: !parts }, { label: t('Zurück'), act: () => setCount(null) },
  ] : [
    { label: t('Einsetzen'), act: () => put(target), off: !target }, { label: t('Kopieren'), act: copy, off: !data },
    { label: t('Stellen'), act: () => setCount(COUNTS[0]!), off: !data?.value || !['integer', 'rational', 'real', 'complex'].includes(data.kind) },
    { label: t('Lösungsweg'), act: () => (sheet.value = 'steps'), off: !s, more: true },
    { label: t('Zahlenstrahl'), act: () => { setStrip(!strip); if (top.current) focusStop(top.current); }, on: strip, off: !line, more: true },
  ], 10);

  if (!s) return <p class="empty">{t('Wähle zuerst eine Rechnung.')}</p>;
  if (many) return <div class={`insight digits${parts && parts[0]!.digits.length > count! ? ' old' : ''}`} ref={list}>{parts ? <Digits parts={parts} /> : <p class="empty"><i class="spin" /></p>}</div>;

  const shown = data?.value && present(data.value, !!data.decimal);
  // 16180339887/10000000000 oder 3+4i ≈ 3+4i sagt niemandem etwas.
  const side = data?.kind !== 'term' && shown && shown.side.length < 30 && shown.side.replace(/[^\d+i-]/g, '') !== shown.main.replace(/[^\d+i-]/g, '') ? shown.side : '';
  const facts = data?.facts ?? [];
  const seen = glance(facts, all);
  return (
    <div class={`insight${row >= 0 ? ' reading' : ''}${view || strip || data?.kind === 'complex' ? ' drawn' : ''}`}>
      <div class="top-value" data-stop tabIndex={0} role="button" ref={top} onFocus={() => { setRow(-1); list.current?.scrollTo({ top: 0 }); }} onClick={() => put(own)}>
        {s.sides ? (
          <>
            <Fit on={s}><Tex>{s.latex}</Tex></Fit>
            {data?.title && <p class={`verdict ${data.verdict}`} role="status">{t(data.title)}{data.latex && <span class="for"><Pieces latex={data.latex} by={';\\;'} sign={numberFormat.value.decimal === '.' ? ',' : ';'} /></span>}</p>}
          </>
        ) : (
          <>
            <div class="big-value"><Fit on={shown?.main ?? s.latex}><Tex>{data?.kind === 'term' || !shown ? s.latex : shown.main}</Tex></Fit></div>
            {side && <span class="side"><Tex>{side}</Tex></span>}
          </>
        )}
        {line ? strip && <NumberLine {...line} />
          : view ? <Curves s={s} variable={variable!} reach={view.reach * 2 ** -zoom} points={view.points} at={solution} />
          : data?.kind === 'complex' && approx ? <Plane re={Number(approx[0])} im={Number(approx[1])} zoom={zoom} /> : null}
      </div>
      <div class="rows" ref={list}>
        {seen.map((f, i) => (
          <button type="button" key={`${f.id}${i}`} class={`line fact${f.guess ? ' guess' : ''}`} style={{ '--i': i }} onFocus={() => setRow(i)} onClick={() => put(f.use)}>
            <span class="name">{t(f.name, say3(f.args))}{f.note && <small>{t(f.note, say3(f.args))}</small>}</span>
            <span class="val"><Value f={f} open={i === row} /></span>
          </button>
        ))}
        {seen.length < facts.length && <button type="button" class="line all" onClick={unfold}>{t('Alles zeigen')}</button>}
        {error ? <p class="error">{error}</p> : !data && <p class="empty"><i class="spin" />{t('Kalkül prüft …')}</p>}
      </div>
    </div>
  );
}
