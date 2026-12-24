import { signal } from '@preact/signals';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { numberFormat } from '../core/format';
import { letterOn, openMode, perform, press, pressSoft, toggleBig } from './act';
import { area, AREAS, type Mode } from './areas';
import { focusNow, nextPlaceholder, relayKey, typedPower, typeKey } from './field';
import { ICON, type Key, keyForPc, KEYS, MATH, NAV, PAD, PADS, soundKind } from './keys';
import { Logo } from './Logo';
import { active, type Dir, focusStop, stops } from './nav';
import { Calculate } from './screens/Calculate';
import { Constants } from './screens/Constants';
import { Formulas } from './screens/Formulas';
import { Graph } from './screens/Graph';
import { Hex } from './screens/Hex';
import { Matrix } from './screens/Matrix';
import { Python } from './screens/Python';
import { insertEquals, Solve } from './screens/Solve';
import { Statistics } from './screens/Statistics';
import { Table } from './screens/Table';
import { Units } from './screens/Units';
import { Sheets, sheetTitle } from './Sheets';
import { more, softKeys } from './soft';
import { More } from './More';
import { KeySound } from './sound';
import { available, checkQuietly } from './update';
import { abc, angle, big, busy, engine, engineState, fresh, glow, mode, onTop, power, screenTheme, second, sheet, shift, soundStyle, theme, toast, volume } from './state';
import { capture, continues, getField, handler, insert, textField, typedAt } from './target';
import { some } from '../core/hints';
import { canonical, parse } from '../core/parse';

const sound = new KeySound();
sound.prepare();
const wide = signal(false);
const down = signal<ReadonlySet<string>>(new Set());

const SCREENS: Record<Mode, () => JSX.Element> = {
  calc: Calculate, graph: Graph, solve: Solve, table: Table, stats: Statistics, units: Units, constants: Constants, formulas: Formulas, matrix: Matrix, base: Hex, python: Python,
};

/** Taste sichtbar und hörbar drücken. Gibt die Funktion zum Loslassen zurück. */
function hold(id: string, el: Element | null): () => void {
  const at = performance.now();
  const kind = soundKind(KEYS.get(id));
  const box = el?.getBoundingClientRect();
  const side = box ? ((box.left + box.width / 2) / innerWidth) * 2 - 1 : 0;
  sound.play(kind, 'down', side);
  down.value = new Set([...down.value, id]);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    // Auch ein kurzes Antippen auf dem Touchpad soll man sehen.
    setTimeout(() => {
      down.value = new Set([...down.value].filter((k) => k !== id));
      sound.play(kind, 'up', side);
    }, Math.max(0, 85 - (performance.now() - at)));
  };
}

const releases = new Map<number | string, () => void>();
function release(id: number | string): void {
  releases.get(id)?.();
  releases.delete(id);
}

/** Knapp daneben zählt auch: die nächste Taste, wenn sie höchstens eine Fingerkuppe breit weg ist. */
function nearest(e: PointerEvent): HTMLElement | null {
  let best: HTMLElement | null = null;
  let least = 16;
  for (const el of document.querySelectorAll<HTMLElement>('.k[data-key], .mode[data-key]')) {
    const r = el.getBoundingClientRect();
    const d = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom));
    if (d < least) [best, least] = [el, d];
  }
  return best;
}

/** Ausgeschaltet macht jede Taste wieder an; beim Einschalten kürzt sie die Begrüßung ab. */
function wake(): void {
  if (power.value === 'off') power.value = 'boot';
  else if (power.value === 'boot') power.value = 'on';
}

function pointerDown(e: PointerEvent): void {
  wake();
  if ((e.target as Element).closest('.glass, .top')) return;
  const el = (e.target as Element).closest<HTMLElement>('[data-key]') ?? nearest(e);
  if (!el || (e.button !== 0 && e.button !== 2)) return;
  // Der Fokus bleibt im Eingabefeld.
  e.preventDefault();
  const id = el.dataset.key!;
  const cap = el.closest('.kw')?.querySelector('.k') ?? el;
  release(e.pointerId);
  const letGo = hold(id, cap);
  if (id.startsWith('soft:')) {
    releases.set(e.pointerId, letGo);
    pressSoft(Number(id.slice(5)));
    return;
  }
  const k = KEYS.get(id)!;
  press(k, second.value || e.button === 2 || el.dataset.second === '');
  if ('cmd' in k.act && k.act.repeat && e.button === 0) {
    let timer = 0;
    const again = () => { perform(k.act); timer = window.setTimeout(again, 55); };
    timer = window.setTimeout(again, 420);
    // Wegziehen beendet das Wiederholen.
    const away = (m: PointerEvent) => {
      if (m.pointerId === e.pointerId && document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>('[data-key]')?.dataset.key !== id) release(e.pointerId);
    };
    addEventListener('pointermove', away);
    releases.set(e.pointerId, () => { removeEventListener('pointermove', away); clearTimeout(timer); letGo(); });
    return;
  }
  releases.set(e.pointerId, letGo);
}

function keyDown(e: KeyboardEvent): void {
  wake();
  if (e.ctrlKey && !e.altKey) {
    const n = e.key === '0' ? 10 : Number(e.key);
    if (n >= 1 && n <= AREAS.length) { e.preventDefault(); openMode(AREAS[n - 1]!.id); }
    if (e.key === 'm') { e.preventDefault(); perform({ cmd: 'menu' }); }
    if (e.key === ',') { e.preventDefault(); perform({ cmd: 'settings' }); }
    if (e.key === 'k') { e.preventDefault(); perform({ cmd: 'search' }); }
    if (e.key === 'Enter') { e.preventDefault(); perform({ cmd: 'equals' }); }
    return;
  }
  if (e.metaKey) return;
  if (/^F[1-4]$/.test(e.key)) {
    e.preventDefault();
    const i = Number(e.key[1]) - 1;
    if (!e.repeat) { release(e.code); releases.set(e.code, hold(`soft:${i}`, document.querySelector(`[data-key="soft:${i}"]`))); }
    pressSoft(i);
    return;
  }
  const id = keyForPc(e.key);
  const el = id ? document.querySelector(`.k[data-key="${CSS.escape(id)}"], .pad [data-key="${CSS.escape(id)}"]`) : null;
  if (id && el && !e.repeat) { release(e.code); releases.set(e.code, hold(id, el)); }

  const text = textField();
  if (more.value !== null) {
    const c = ({ Escape: 'clear', Enter: 'ok', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Backspace: 'back' } as const)[e.key as 'Enter'];
    if (c) { e.preventDefault(); e.stopPropagation(); perform({ cmd: c }); return; }
    if (e.key.length === 1) more.value = null;
  }
  // Wer auf der PC-Tastatur tippt, braucht die Buchstaben auf dem Gehäuse nicht.
  if (text && abc.value && /^\p{L}$/u.test(e.key)) abc.value = false;
  const inField = !!getField()?.contains(e.target as Node) || e.target === getField();
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (sheet.value) return perform({ cmd: 'clear' });
    // Esc löscht kein Programm: es stoppt den Lauf oder verlässt den Editor.
    if (text instanceof HTMLTextAreaElement) { if (busy.value) engine.cancel(); else document.querySelector<HTMLElement>('.run')?.focus(); }
    else perform({ cmd: 'clear' });
    return;
  }
  if (text instanceof HTMLTextAreaElement) return;
  // Im Menü führt die Ziffer direkt in den Bereich.
  if (sheet.value === 'menu' && /^[0-9,.]$/.test(e.key)) { e.preventDefault(); perform({ tex: e.key.replace('.', ','), text: '' }); return; }
  // Eine mit Tab erreichte Schaltfläche löst Enter selbst aus.
  if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); perform({ cmd: mode.value === 'solve' && !sheet.value ? 'ok' : 'equals' }); return; }
  if (e.key.startsWith('Arrow') && !e.shiftKey && !e.altKey) {
    const dir = e.key.slice(5).toLowerCase() as Dir;
    // Links und rechts bewegt MathLive den Cursor selbst, außer eine Ansicht wie das Drehen will die Richtung haben.
    if (!inField || dir === 'up' || dir === 'down' || handler(dir, 1)) { e.preventDefault(); e.stopPropagation(); perform({ cmd: dir }); return; }
  }
  if (text || sheet.value) return;
  const f = getField();
  if (!f) return;
  // Die deutsche ^-Taste ist eine Tottaste; ohne Eingriff käme erst mit dem nächsten Zeichen etwas an.
  if (e.key === 'Dead' && (e.code === 'Backquote' || e.code === 'IntlBackslash')) { e.preventDefault(); e.stopPropagation(); dead = true; if (continues(f.value)) insert({ tex: '\\mathrm{Ans}', text: '' }); insert({ tex: '#@^{#?}', text: '' }, true); typedPower(); return; }
  if (dead && e.key.length > 0 && !['Shift', 'Control', 'Alt', 'AltGraph'].includes(e.key)) {
    dead = false;
    const char = /^(Digit|Numpad)\d$/.test(e.code) ? e.code.at(-1)! : e.key.normalize('NFD').replace(/[\u0300-\u036f^]/g, '');
    if (char.length === 1) { e.preventDefault(); e.stopPropagation(); f.focus(); f.executeCommand(['typedText', char, { simulateKeystroke: true }]); return; }
  }
  if (e.key === '²' || e.key === '³') { e.preventDefault(); e.stopPropagation(); insert({ tex: `#@^{${e.key === '²' ? 2 : 3}}`, text: '' }, true); return; }
  if (e.key === '=' && mode.value === 'solve') { e.preventDefault(); e.stopPropagation(); insertEquals(); return; }
  if (capture.value?.(e.key)) { e.preventDefault(); e.stopPropagation(); return; }
  // Ohne Unbekannte heißt = ausrechnen, wie auf jedem Taschenrechner. Mit x beginnt eine Gleichung.
  if (e.key === '=' && mode.value === 'calc' && f.value) {
    const r = parse(canonical(f.value));
    if (!r.ok || !some(r.value, (x) => x.t === 'sym')) { e.preventDefault(); e.stopPropagation(); perform({ cmd: 'equals' }); return; }
  }
  if (e.key === '\\') { e.preventDefault(); e.stopPropagation(); return; }
  if (e.key === 'Tab' && inField && nextPlaceholder(f, e.shiftKey ? -1 : 1)) { e.preventDefault(); e.stopPropagation(); return; }
  if (e.key.length === 1) typedAt.value = performance.now();
  if (!e.altKey || e.key.length === 1) {
    if (continues(f.value) && (fresh.value ? /^[-*+/^!%]$/ : /^[*+/^!%]$/).test(e.key)) insert({ tex: '\\mathrm{Ans}', text: '' });
    if (inField && typeKey(f, e.key)) { e.preventDefault(); e.stopPropagation(); return; }
  }
  // Lostippen geht immer, auch wenn gerade kein Feld aktiv ist.
  if (!inField && e.key.length === 1 && !e.altKey && !(e.target instanceof HTMLButtonElement && e.key === ' ')) {
    focusNow(f);
    if (typeKey(f, e.key) || relayKey(f, e)) { e.preventDefault(); e.stopPropagation(); }
  }
}
let dead = false;

/** Maße in ganzen Gerätepixeln, damit Kanten bei jeder Skalierung scharf sind. */
function fit(device: HTMLElement): void {
  const dpr = devicePixelRatio;
  const margin = 12;
  const w = innerWidth - margin * 2;
  const h = innerHeight - margin * 2;
  const landscape = w / h > 1.12;
  const [cols, rows] = landscape ? [52, 40] : [27.8, 58];
  const font = Math.max(8, Math.floor(Math.min(w / cols, h / rows, 26) * dpr * 4) / (dpr * 4));
  const snap = (v: number) => Math.floor(v * dpr) / dpr;
  const width = snap(landscape ? Math.min(w, 92 * font) : 27.8 * font);
  const height = snap(Math.min(h, (landscape ? 48 : 78) * font));
  wide.value = landscape;
  const s = device.style;
  s.fontSize = `${font}px`;
  s.width = `${width}px`;
  s.height = `${height}px`;
  s.left = `${snap((innerWidth - width) / 2)}px`;
  s.top = `${snap((innerHeight - height) / 2)}px`;
  s.setProperty('--px', `${1 / dpr}px`);
}

const Html = ({ html, ...rest }: { html: string; class?: string }) => <span {...rest} dangerouslySetInnerHTML={{ __html: html }} />;

function Cap({ k, bare = false }: { k: Key; bare?: boolean }) {
  const letter = letterOn(k.id);
  const alt = second.value && !!k.second;
  const pressed = down.value.has(k.id);
  const lit = glow.value?.id === k.id ? (glow.value.alt ? ' lit-alt' : ' lit') : '';
  // Komma und Semikolon tauschen bei Dezimalpunkt ihre Rolle.
  const point = numberFormat.value.decimal === '.' && k.id === ',';
  const cap = (html: string) => (point ? (html === ',' ? '.' : ',') : t(html));
  const name = (s: string) => t(point ? (s === 'Komma' ? 'Punkt' : 'Komma') : s);
  const label = letter ?? name(alt ? k.second!.name : k.name);
  const small = shift.value && letter?.length === 1 ? letter.toLowerCase() : letter;
  return (
    <div class={`kw${bare ? ' bare' : ''}${lit}`} data-key={k.id}>
      {k.second && !abc.value && <button type="button" class="alt" data-key={k.id} data-second="" tabIndex={-1} aria-label={name(k.second.name)} title={name(k.second.name)}><Html html={cap(k.second.label)} /></button>}
      <button type="button" class={`k ${k.look ?? ''}${pressed ? ' down' : ''}${letter ? ' abc' : alt ? ' as-alt' : ''}`} data-key={k.id} tabIndex={-1} aria-label={label}
        title={alt || !k.second ? label : `${label} · 2nd: ${name(k.second.name)}`} aria-pressed={k.id === 'second' ? second.value || abc.value : undefined}
        onClick={(e) => { if (e.detail === 0) press(k, second.value); }}>
        <Html class="cap" html={k.id === 'second' && abc.value ? 'abc' : small ?? cap(alt ? k.second!.label : k.label)} />
        {k.look === 'two' && <i class="led" />}
      </button>
    </div>
  );
}

/** Vier Tasten unter der Anzeige, die ihre Aufgabe selbst tragen. Eigene Komponente: Läse der Rahmen die Belegung, zeichnete er sich mit jedem Bild endlos neu. */
function SoftRow() {
  const { row, rest } = softKeys.value;
  const keys = rest.length ? [...row.slice(0, 3), { label: more.value === null ? t('Mehr') : t('Zu'), on: more.value !== null }] : row;
  return (
    <div class="softrow">
      {keys.map((s, i) => (
        <button type="button" key={i} class={`mode${down.value.has(`soft:${i}`) ? ' down' : ''}${s?.on ? ' on' : ''}${s ? '' : ' blank'}`} data-key={`soft:${i}`} tabIndex={-1}
          aria-label={s?.label ?? `F${i + 1}`} onClick={(e) => { if (e.detail === 0) pressSoft(i); }}><span class="cap"><span key={s?.label}>{s?.label}</span></span></button>
      ))}
    </div>
  );
}

/** Eigene Komponente aus demselben Grund. */
const MoreLayer = () => (more.value !== null && softKeys.value.rest.length ? <More /> : null);

function Pad() {
  return (
    <div class="pad">
      {PAD.map((k) => (
        <button type="button" key={k.id} class={`dir-${k.id}${down.value.has(k.id) ? ' pressed' : ''}`} data-key={k.id} tabIndex={-1} aria-label={t(k.name)}
          onClick={(e) => { if (e.detail === 0) press(k, false); }} dangerouslySetInnerHTML={{ __html: k.label }} />
      ))}
    </div>
  );
}

const testSound = () => { sound.volume = volume.value; sound.style = soundStyle.value; sound.play('number', 'down'); setTimeout(() => sound.play('number', 'up'), 110); };

checkQuietly();
export function App() {
  const device = useRef<HTMLDivElement>(null);
  sound.volume = volume.value;
  sound.style = soundStyle.value;

  useEffect(() => {
    const el = device.current!;
    const resize = () => fit(el);
    resize();
    const up = (e: PointerEvent) => release(e.pointerId);
    const keyUp = (e: KeyboardEvent) => release(e.code);
    const blur = () => [...releases.keys()].forEach(release);
    addEventListener('resize', resize);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('keydown', keyDown, true);
    addEventListener('keyup', keyUp, true);
    addEventListener('blur', blur);
    addEventListener('focusin', () => { if (!sheet.value) lastStop.current = active() ?? lastStop.current; });
    // Wandert das Fenster auf einen Monitor mit anderer Skalierung, neu einpassen.
    let query: MediaQueryList;
    const watch = () => {
      query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      query.addEventListener('change', () => { resize(); watch(); }, { once: true });
    };
    watch();
  }, []);

  const Screen = SCREENS[mode.value];
  // Schließt ein Blatt, steht der Cursor wieder dort, wo er im Bereich zuletzt war.
  const lastStop = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (sheet.value) return;
    const id = requestAnimationFrame(() => {
      if (sheet.value || active()) return;
      const to = lastStop.current?.isConnected ? lastStop.current : getField() ?? stops()[0];
      if (to) focusStop(to);
    });
    return () => cancelAnimationFrame(id);
  }, [sheet.value]);
  const win = isTauri() ? getCurrentWindow() : null;
  // Einschalten und Ausschalten laufen als CSS-Animation; hier nur der Wechsel danach.
  useEffect(() => {
    const p = power.value;
    if (p !== 'boot' && p !== 'closing') return;
    const id = setTimeout(() => {
      if (p === 'boot') power.value = 'on';
      else if (win) void win.close();
      else { power.value = 'off'; }
    }, p === 'boot' ? 950 : matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 380);
    return () => clearTimeout(id);
  }, [power.value]);
  useEffect(() => { void win?.setAlwaysOnTop(onTop.value); }, [onTop.value]);
  const state = engineState.value;
  return (
    <div class={`stage ${theme.value} ${screenTheme.value}`}>
      <div class={`device${big.value ? ' big' : ''}${second.value ? ' second' : ''}${abc.value ? ' letters-on' : ''}${wide.value ? ' wide' : ''} is-${power.value}`} ref={device}>
        <div class="shell" data-tauri-drag-region>
          <div class="face" onPointerDown={pointerDown} onContextMenu={(e) => e.preventDefault()}>
            <div class="top" data-tauri-drag-region>
              <div class="brand">
                <Logo />
                <b>Kalkül</b>
              </div>
              {available() && <button class="fresh-tag" title={t('Version {v} laden', { v: available() })} onClick={() => { sheet.value = 'about'; }}>{t('Neue Version')}</button>}
              <div class="win">
                {(big.value || ['graph', 'table', 'python'].includes(mode.value)) && <button aria-label={big.value ? t('Tasten zeigen') : t('Nur Bildschirm')} title={big.value ? t('Tasten zeigen') : t('Nur Bildschirm')} aria-pressed={big.value} onClick={toggleBig} dangerouslySetInnerHTML={{ __html: ICON.full }} />}
                <button aria-label={t('Einstellungen')} title={`${t('Einstellungen')} (${t('Strg')} + ,)`} onClick={() => perform({ cmd: 'settings' })} dangerouslySetInnerHTML={{ __html: ICON.gear }} />
                {win && <button aria-label={t('Fenster verkleinern')} title={t('Fenster verkleinern')} onClick={() => void win.minimize()} dangerouslySetInnerHTML={{ __html: ICON.min }} />}
                {win && <button aria-label={t('Schließen')} title={t('Schließen')} onClick={() => { power.value = 'closing'; }} dangerouslySetInnerHTML={{ __html: ICON.close }} />}
              </div>
            </div>
            <div class="glass">
              <div class="screen">
                <div class="state" data-engine={state}>
                  {(second.value || abc.value) && <span class="layer-mark">{abc.value ? (shift.value ? '⇧' : 'abc') : '2nd'}</span>}
                  <b>{sheet.value ? sheetTitle(sheet.value) : t(area(mode.value).name)}</b>
                  <span class="mid" role="status">{toast.value ? <span key={toast.value} class="toast">{toast.value}</span> : state === 'failed' ? t('Exakter Kern fehlt') : state === 'loading' && <i class="pulse" title={t('Exakter Kern lädt …')} />}</span>
                  <button data-skip tabIndex={-1} title={t('Winkel umschalten')} onClick={() => perform({ cmd: 'angle' })}>{t({ rad: 'Rad', deg: 'Grad', gon: 'Gon' }[angle.value])}</button>
                </div>
                <div class="pane">
                <Screen />
                <Sheets onTest={testSound} />
                <MoreLayer />
                </div>
                {power.value !== 'on' && <div class="power" aria-hidden="true"><svg viewBox="0 0 28 28"><path pathLength="1" d="M8 5.500h3L19.500 23M10.700 13 6 23" /></svg></div>}
              </div>
            </div>
            <SoftRow />
            <div class="keys">
              <div class="nav">{NAV.slice(0, 4).map((k) => <Cap k={k} key={k.id} />)}<Pad />{NAV.slice(4).map((k) => <Cap k={k} key={k.id} />)}</div>
              <div class="r6">{MATH.slice(0, 6).map((k) => <Cap k={k} key={k.id} />)}</div>
              <div class="r6">{MATH.slice(6).map((k) => <Cap k={k} key={k.id} />)}</div>
              <div class="tray">{PADS.map((row, i) => <div class="r5" key={i}>{row.map((k) => <Cap k={k} key={k.id} bare={i === 1 || i === 2} />)}</div>)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
