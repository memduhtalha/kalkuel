import { signal } from '@preact/signals';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { area, AREAS, FAVORITES, type Mode } from './areas';
import { type Action, ICON, type Key, keyForPc, KEYS, MATH, NAV, PAD, PADS, soundKind } from './keys';
import { Calculate, copy } from './screens/Calculate';
import { Graph } from './screens/Graph';
import { Hex } from './screens/Hex';
import { Matrix } from './screens/Matrix';
import { Constants } from './screens/Constants';
import { Python } from './screens/Python';
import { Statistics } from './screens/Statistics';
import { Table } from './screens/Table';
import { Units } from './screens/Units';
import { insertEquals, Solve } from './screens/Solve';
import { Sheets } from './Sheets';
import { KeySound } from './sound';
import { numberFormat } from '../core/format';
import { angle, big, busy, engine, engineState, entries, mode, onTop, say, second, sheet, soundStyle, theme, tilt, toast, volume } from './state';
import { focusNow, nextPlaceholder, relayKey, typedPower, typeKey } from './field';
import { continues, editCommand, getField, handler, insert, textField } from './target';

const sound = new KeySound();
sound.prepare();
const wide = signal(false);
const down = signal<ReadonlySet<string>>(new Set());

const SCREENS: Record<Mode, () => JSX.Element> = {
  calc: Calculate, graph: Graph, solve: Solve, table: Table, stats: Statistics, units: Units, constants: Constants, matrix: Matrix, base: Hex, python: Python,
};

function perform(a: Action): void {
  if (!('cmd' in a)) {
    sheet.value = null;
    insert(a);
    return;
  }
  const c = a.cmd;
  switch (c) {
    case 'second': return;
    case 'history': case 'vars': case 'search': case 'help': sheet.value = sheet.value === c ? null : c; return;
    case 'angle': angle.value = angle.value === 'rad' ? 'deg' : 'rad'; return;
    case 'copy': return (handler('copy') ?? (() => copy(entries.value.at(-1))))();
    case 'store': {
      sheet.value = null;
      const f = getField();
      if (f && continues(f.value)) insert({ tex: '\\mathrm{Ans}', text: '' });
      insert({ tex: '\\to ', text: '' });
      return;
    }
  }
  if (c === 'clear' && sheet.value) { sheet.value = null; return; }
  sheet.value = null;
  if (c === 'clear' && busy.value) return engine.cancel();
  const special = handler(c);
  if (c === 'ok' && !special) {
    // Zum nächsten leeren Feld; gibt es keins, wird ausgerechnet.
    const f = getField();
    if (!f || !nextPlaceholder(f)) handler('equals')?.();
    return;
  }
  // Im Programmtext und in Zahlenfeldern gehen Bearbeitungstasten zuerst an das Feld.
  if (special && !(textField() && (c === 'back' || c === 'left' || c === 'right'))) return special();
  if (!editCommand(c)) { if (c !== 'up' && c !== 'down') say(t('Diese Taste geht hier nicht')); return; }
  if (c === 'clear' && textField() instanceof HTMLTextAreaElement) say(t('Gelöscht, ↶ holt es zurück'));
}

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

function press(k: Key, alt: boolean): void {
  if (k.id === 'second') { second.value = !second.value; return; }
  const action = alt && k.second ? k.second.act : k.act;
  second.value = false;
  perform(action);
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

function pointerDown(e: PointerEvent): void {
  if ((e.target as Element).closest('.glass, .top')) return;
  const el = (e.target as Element).closest<HTMLElement>('[data-key]') ?? nearest(e);
  if (!el || (e.button !== 0 && e.button !== 2)) return;
  // Der Fokus bleibt im Eingabefeld.
  e.preventDefault();
  const id = el.dataset.key!;
  const cap = el.closest('.kw')?.querySelector('.k') ?? el;
  release(e.pointerId);
  const letGo = hold(id, cap);
  if (id.startsWith('mode:')) {
    releases.set(e.pointerId, letGo);
    if (id === 'mode:menu') sheet.value = sheet.value === 'menu' ? null : 'menu';
    else openMode(id.slice(5) as Mode);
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

export function openMode(m: Mode): void {
  sheet.value = null;
  second.value = false;
  mode.value = m;
}

function keyDown(e: KeyboardEvent): void {
  if (e.ctrlKey && !e.altKey) {
    const n = e.key === '0' ? 10 : Number(e.key);
    if (n >= 1 && n <= AREAS.length) { e.preventDefault(); openMode(AREAS[n - 1]!.id); }
    if (e.key === 'm') { e.preventDefault(); sheet.value = sheet.value === 'menu' ? null : 'menu'; }
    if (e.key === ',') { e.preventDefault(); sheet.value = sheet.value === 'settings' ? null : 'settings'; }
    if (e.key === 'k') { e.preventDefault(); perform({ cmd: 'search' }); }
    if (e.key === 'Enter') { e.preventDefault(); handler('equals')?.(); }
    return;
  }
  if (e.metaKey) return;
  if (e.key === 'F1') { e.preventDefault(); perform({ cmd: 'help' }); return; }
  if (sheet.value) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sheet.value = null; getField()?.focus(); }
    return;
  }
  const id = keyForPc(e.key);
  const el = id ? document.querySelector(`.k[data-key="${CSS.escape(id)}"], .pad [data-key="${CSS.escape(id)}"]`) : null;
  if (id && el && !e.repeat) { release(e.code); releases.set(e.code, hold(id, el)); }

  const text = textField();
  const inField = !!getField()?.contains(e.target as Node) || e.target === getField();
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    // Esc löscht kein Programm: es stoppt den Lauf oder verlässt den Editor.
    if (text instanceof HTMLTextAreaElement) { if (busy.value) engine.cancel(); else document.querySelector<HTMLElement>('.run')?.focus(); }
    else perform({ cmd: 'clear' });
    return;
  }
  if (text instanceof HTMLTextAreaElement) return;
  // Eine mit Tab erreichte Schaltfläche löst Enter selbst aus.
  if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); handler('equals')?.(); return; }
  if (text) {
    if (mode.value === 'matrix' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); handler(e.key === 'ArrowUp' ? 'up' : 'down')?.(); }
    return;
  }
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
  if (e.key === '\\') { e.preventDefault(); e.stopPropagation(); return; }
  if (e.key === 'Tab' && inField && nextPlaceholder(f, e.shiftKey ? -1 : 1)) { e.preventDefault(); e.stopPropagation(); return; }
  if (!e.altKey || e.key.length === 1) {
    if (continues(f.value) && /^[*+/^!%]$/.test(e.key)) insert({ tex: '\\mathrm{Ans}', text: '' });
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
  const alt = second.value && !!k.second;
  const pressed = down.value.has(k.id);
  // Komma und Semikolon tauschen bei Dezimalpunkt ihre Rolle.
  const point = numberFormat.value.decimal === '.' && k.id === ',';
  const cap = (html: string) => (point ? (html === ',' ? '.' : ',') : t(html));
  const name = (s: string) => t(point ? (s === 'Komma' ? 'Punkt' : 'Komma') : s);
  const label = name(alt ? k.second!.name : k.name);
  return (
    <div class={`kw${bare ? ' bare' : ''}`} data-key={k.id}>
      {k.second && <button type="button" class="alt" data-key={k.id} data-second="" tabIndex={-1} aria-label={name(k.second.name)} title={name(k.second.name)}><Html html={cap(k.second.label)} /></button>}
      <button type="button" class={`k ${k.look ?? ''}${pressed ? ' down' : ''}${alt ? ' as-alt' : ''}`} data-key={k.id} tabIndex={-1} aria-label={label}
        title={label === k.label ? undefined : label} aria-pressed={k.id === 'second' ? second.value : undefined}
        onClick={(e) => { if (e.detail === 0) press(k, second.value); }}>
        <Html class="cap" html={cap(alt ? k.second!.label : k.label)} />
        {k.look === 'two' && <i class="led" />}
      </button>
    </div>
  );
}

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
    const light = (e: PointerEvent) => {
      if (!tilt.value) return;
      const x = e.clientX / innerWidth - 0.5;
      const y = e.clientY / innerHeight - 0.5;
      el.style.setProperty('--rx', `${5 - y * 8}deg`);
      el.style.setProperty('--ry', `${-6 + x * 16}deg`);
    };
    addEventListener('resize', resize);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('pointermove', light);
    addEventListener('keydown', keyDown, true);
    addEventListener('keyup', keyUp, true);
    addEventListener('blur', blur);
    // Wandert das Fenster auf einen Monitor mit anderer Skalierung, neu einpassen.
    let query: MediaQueryList;
    const watch = () => {
      query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      query.addEventListener('change', () => { resize(); watch(); }, { once: true });
    };
    watch();
  }, []);

  const Screen = SCREENS[mode.value];
  const win = isTauri() ? getCurrentWindow() : null;
  useEffect(() => { void win?.setAlwaysOnTop(onTop.value); }, [onTop.value]);
  const state = engineState.value;
  return (
    <div class={`stage ${theme.value}${tilt.value ? ' tilt' : ''}`}>
      <div class={`device${big.value ? ' big' : ''}${second.value ? ' second' : ''}${wide.value ? ' wide' : ''}`} ref={device}>
        {tilt.value && Array.from({ length: 12 }, (_, i) => <div class="layer" key={i} style={{ '--i': 12 - i }} />)}
        <div class="shell" data-tauri-drag-region>
          <div class="face" onPointerDown={pointerDown} onContextMenu={(e) => e.preventDefault()}>
            <div class="top" data-tauri-drag-region>
              <div class="brand">
                <svg viewBox="0 0 28 28" aria-hidden="true"><defs><linearGradient id="lg" x2=".6" y2="1"><stop stop-color="#ffd674" /><stop offset="1" stop-color="#e2552f" /></linearGradient></defs><path fill="url(#lg)" d="M7 4h4l9 20h-4.600L11.600 15 7.400 24H3l6.600-13.400L8.400 8H7z" /></svg>
                <b>Kalkül</b>
              </div>
              <div class="win">
                <button aria-label={t('Einstellungen')} title={`${t('Einstellungen')} (${t('Strg')} + ,)`} onClick={() => (sheet.value = sheet.value === 'settings' ? null : 'settings')} dangerouslySetInnerHTML={{ __html: ICON.gear }} />
                {win && <button aria-label={t('Fenster verkleinern')} title={t('Fenster verkleinern')} onClick={() => void win.minimize()} dangerouslySetInnerHTML={{ __html: ICON.min }} />}
                {win && <button aria-label={t('Schließen')} title={t('Schließen')} onClick={() => void win.close()} dangerouslySetInnerHTML={{ __html: ICON.close }} />}
              </div>
            </div>
            <div class="glass">
              <div class="screen">
                <div class="state" data-engine={state}>
                  <b>{t(area(mode.value).name)}</b>
                  <span class="mid" role="status">{toast.value || (state === 'loading' ? t('Exakter Kern lädt …') : state === 'failed' ? t('Exakter Kern fehlt') : '')}</span>
                  <button title={t('Winkel umschalten')} onClick={() => perform({ cmd: 'angle' })}>{t({ rad: 'Rad', deg: 'Grad', gon: 'Gon' }[angle.value])}</button>
                  <button title={big.value ? t('Tasten zeigen') : t('Tasten ausblenden, Bildschirm groß')} aria-pressed={big.value} onClick={() => (big.value = !big.value)}>{big.value ? t('Tasten') : t('Groß')}</button>
                </div>
                <Screen />
                <Sheets onTest={() => { sound.volume = volume.value; sound.style = soundStyle.value; sound.play('number', 'down'); setTimeout(() => sound.play('number', 'up'), 110); }} />
              </div>
            </div>
            <div class="keys">
              <div class="r6 modes">
                {(['menu', ...FAVORITES] as const).map((m) => (
                  <button type="button" key={m} class={`mode${down.value.has(`mode:${m}`) ? ' down' : ''}`} data-key={`mode:${m}`}
                    aria-pressed={m === 'menu' ? sheet.value === 'menu' : mode.value === m} title={m === 'menu' ? `${t('Alle Bereiche')} (${t('Strg')} + M)` : `${t('Strg')} + ${AREAS.findIndex((a) => a.id === m) + 1}`}
                    onClick={(e) => { if (e.detail === 0) { if (m === 'menu') sheet.value = 'menu'; else openMode(m); } }}><span class="cap">{t(m === 'menu' ? 'Menü' : area(m).name)}</span></button>
                ))}
              </div>
              <div class="nav">{NAV.slice(0, 4).map((k) => <Cap k={k} key={k.id} />)}<Pad />{NAV.slice(4).map((k) => <Cap k={k} key={k.id} />)}</div>
              <div class="r6">{MATH.slice(0, 6).map((k) => <Cap k={k} key={k.id} />)}</div>
              <div class="r6">{MATH.slice(6).map((k) => <Cap k={k} key={k.id} />)}</div>
              <div class="tray">{PADS.map((row, i) => <div class="r5" key={i}>{row.map((k) => <Cap k={k} key={k.id} bare={i < 3} />)}</div>)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
