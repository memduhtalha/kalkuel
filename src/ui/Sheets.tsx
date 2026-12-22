import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { isTauri } from '@tauri-apps/api/core';
import type { ComponentChildren } from 'preact';
import { version } from '../../package.json';
import type { Angle } from '../core/fast';
import { approxLatex, approxText, NORMAL, type NumberFormat, numberFormat } from '../core/format';
import { EN, type Lang, lang, LANGS, t } from '../i18n';
import { AREAS } from './areas';
import { download, restore, unpack } from './backup';
import { CATALOG, ICON } from './keys';
import { copy, memory, setDraft } from './screens/Calculate';
import type { SoundStyle } from './sound';
import { angle, ans, busy, entries, mode, onTop, say, setLang, type Sheet, sheet, soundStyle, stopSaving, theme, tilt, vars, volume } from './state';
import { getField, insert } from './target';
import { Result, Tex } from './Tex';

const query = signal('');
const close = () => { sheet.value = null; getField()?.focus(); };
const Icon = ({ d, label, onClick }: { d: string; label: string; onClick: () => void }) => (
  <button class="icon" aria-label={label} title={label} onClick={onClick} dangerouslySetInnerHTML={{ __html: d }} />
);

function Search() {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { query.value = ''; box.current!.focus(); }, []);
  const q = query.value.trim().toLowerCase();
  const found = CATALOG.filter((f) => `${f.name} ${EN[f.name] ?? ''} ${f.hint} ${EN[f.hint] ?? ''} ${f.words}`.toLowerCase().includes(q));
  const pick = (i: number) => {
    const f = found[i];
    if (!f) return;
    // Funktionen gehören in ein Formelfeld; Hex, Matrix und Python haben keins.
    if (!getField()) mode.value = 'calc';
    close();
    requestAnimationFrame(() => insert(f.act as { tex: string; text: string }));
  };
  return (
    <>
      <input ref={box} type="text" placeholder={t('Funktion suchen, zum Beispiel Teiler')} value={query.value} aria-label={t('Funktion suchen')}
        onInput={(e) => (query.value = e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') pick(0);
          if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLElement>('.rows button')?.focus(); }
        }} />
      <div class="rows" onKeyDown={(e) => {
        const step = e.key === 'ArrowDown' ? 'nextElementSibling' : e.key === 'ArrowUp' ? 'previousElementSibling' : null;
        if (!step) return;
        e.preventDefault();
        ((document.activeElement?.[step] as HTMLElement | null) ?? (e.key === 'ArrowUp' ? box.current : null))?.focus();
      }}>
        {found.map((f, i) => <button class="row" key={f.name} onClick={() => pick(i)}><b>{t(f.name)}</b><span>{t(f.hint)}</span></button>)}
        {!found.length && <p class="empty">{t('Nichts gefunden.')}</p>}
      </div>
    </>
  );
}

function History() {
  return (
    <>
      <div class="rows">
        {[...entries.value].reverse().map((e) => (
          <div class="row hist" key={e.id}>
            <button onClick={() => { mode.value = 'calc'; close(); requestAnimationFrame(() => setDraft(e.input)); }}><Tex>{e.input}</Tex><span class="res"><Result value={e} decimal={e.decimal} /></span></button>
            <Icon d={ICON.copy} label={t('LaTeX kopieren')} onClick={() => copy(e)} />
            <Icon d={ICON.trash} label={t('Eintrag löschen')} onClick={() => (entries.value = entries.value.filter((x) => x.id !== e.id))} />
          </div>
        ))}
        {!entries.value.length && <p class="empty">{t('Noch keine Rechnungen.')}</p>}
      </div>
      {entries.value.length > 0 && (
        <button class="wide" onClick={() => {
          const old = entries.value;
          entries.value = [];
          undoClear.value = () => { entries.value = [...old, ...entries.value]; undoClear.value = null; };
          setTimeout(() => (undoClear.value = null), 8000);
        }}>{t('Verlauf leeren')}</button>
      )}
      {undoClear.value && <button class="wide" onClick={undoClear.value}>{t('Rückgängig machen')}</button>}
    </>
  );
}
const undoClear = signal<(() => void) | null>(null);

function Vars() {
  const names = Object.keys(vars.value).sort();
  const free = [...'ABCDFGHJKLMNPQRSTUVWXYZ'].filter((n) => !vars.value[n]).slice(0, 6);
  const use = (tex: string) => { close(); requestAnimationFrame(() => insert({ tex, text: tex })); };
  return (
    <div class="rows">
      <div class="save"><span>{t('Speicher M')}</span>
        <button title={t('Letztes Ergebnis zu M dazuzählen')} disabled={busy.value} onClick={() => void memory(1)}>M+</button>
        <button title={t('Letztes Ergebnis von M abziehen')} disabled={busy.value} onClick={() => void memory(-1)}>M−</button>
        <button title={t('M einsetzen')} disabled={!vars.value.M} onClick={() => use('M')}>MR</button>
        <button title={t('M löschen')} disabled={!vars.value.M} onClick={() => { const { M: _, ...rest } = vars.value; vars.value = rest; }}>MC</button>
      </div>
      {names.map((n) => (
        <div class="row hist" key={n}>
          <button onClick={() => use(n)}><b>{n}</b><span class="res"><Tex>{vars.value[n]!.latex}</Tex></span></button>
          <Icon d={ICON.trash} label={t('{n} löschen', { n })} onClick={() => { const { [n]: _, ...rest } = vars.value; vars.value = rest; }} />
        </div>
      ))}
      {!names.length && <p class="empty">{t('Noch nichts gespeichert.')}</p>}
      {ans.value && entries.value.length > 0 && (
        <div class="save"><span>{t('Letztes Ergebnis speichern in')}</span>
          {free.map((n) => (
            <button key={n} onClick={() => {
              const e = entries.value.at(-1)!;
              vars.value = { ...vars.value, [n]: { latex: e.latex ?? (e.approx ? `\\approx ${approxLatex(e.approx, NORMAL)}` : ''), expr: ans.value! } };
              say(t('In {n} gespeichert', { n }));
            }}>{n}</button>
          ))}
        </div>
      )}
      <p class="empty">{t('Oder tippe zum Beispiel 5 → A mit 2nd und Sichern.')}</p>
    </div>
  );
}

/** Eine Zeile der Einstellungen: links der Name, rechts die Auswahl. */
const Row = ({ name, children }: { name: string; children: ComponentChildren }) => (
  <div class="set" role="group" aria-label={name}><span>{name}</span><span class="choice">{children}</span></div>
);
function Pick<T extends string | number | boolean>({ value, set, options }: { value: T; set: (v: T) => void; options: [T, string][] }) {
  return <span class="seg">{options.map(([v, l]) => <button key={l} aria-pressed={v === value} onClick={() => set(v)}>{l}</button>)}</span>;
}
const LANG_OPTIONS = Object.entries(LANGS) as [Lang, string][];

/** Wartet auf die Bestätigung: Zurücksetzen oder das Laden dieser Sicherung. */
const pending = signal<{ text: string; go: () => void } | null>(null);

function Settings({ onTest }: { onTest: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const f = numberFormat.value;
  const format = (part: Partial<NumberFormat>) => (numberFormat.value = { ...f, ...part });
  useEffect(() => () => { pending.value = null; }, []);
  const load = async (e: Event & { currentTarget: HTMLInputElement }) => {
    const input = e.currentTarget;
    const data = unpack((await input.files?.[0]?.text()) ?? '');
    input.value = '';
    if (!data) return say(t('Das ist keine Sicherung von Kalkül'));
    pending.value = { text: t('Die Sicherung ersetzt alles, was jetzt gespeichert ist.'), go: () => { stopSaving(); restore(data); } };
  };
  const sample = approxText(['12345.6789', '0']);
  return (
    <div class="rows settings">
      <h3>{t('Allgemein')}</h3>
      <Row name={t('Sprache')}><Pick value={lang.value} set={setLang} options={LANG_OPTIONS} /></Row>
      <Row name={t('Winkel')}><Pick<Angle> value={angle.value} set={(v) => (angle.value = v)} options={[['rad', t('Rad')], ['deg', t('Grad')], ['gon', t('Gon')]]} /></Row>
      <h3>{t('Zahlen')}<small>{sample}</small></h3>
      <Row name={t('Dezimalzeichen')}><Pick value={f.decimal} set={(decimal) => format({ decimal })} options={[[',', '0,5'], ['.', '0.5']]} /></Row>
      <Row name={t('Tausender trennen')}><Pick value={f.group} set={(group) => format({ group })} options={[[false, t('Aus')], [true, t('An')]]} /></Row>
      <Row name={t('Darstellung')}><Pick value={f.mode} set={(mode) => format({ mode })} options={[['norm', 'Norm'], ['fix', 'Fix'], ['sci', 'Sci'], ['eng', 'Eng']]} /></Row>
      {f.mode !== 'norm' && (
        <Row name={t('Nachkommastellen')}>
          <span class="size">
            <button aria-label={t('Weniger Stellen')} disabled={f.digits === 0} onClick={() => format({ digits: f.digits - 1 })}>−</button><b>{f.digits}</b>
            <button aria-label={t('Mehr Stellen')} disabled={f.digits === 9} onClick={() => format({ digits: f.digits + 1 })}>+</button>
          </span>
        </Row>
      )}
      <p class="note">{{ norm: t('Norm zeigt bis zu zehn Stellen.'), fix: t('Fix zeigt immer gleich viele Nachkommastellen.'), sci: t('Sci zeigt eine Zehnerpotenz.'), eng: t('Eng zeigt Zehnerpotenzen in Dreierschritten, passend zu Kilo und Milli.') }[f.mode]}</p>
      <h3>{t('Tastenton')}</h3>
      <Row name={t('Lautstärke')}><input type="range" min="0" max="1" step="0.05" value={volume.value} aria-label={t('Lautstärke')}
        onInput={(e) => (volume.value = Number(e.currentTarget.value))} onChange={onTest} /></Row>
      <Row name={t('Klang')}><Pick<SoundStyle> value={soundStyle.value} set={(v) => { soundStyle.value = v; onTest(); }} options={[['soft', t('Weich')], ['click', t('Knackig')], ['deep', t('Tief')]]} /></Row>
      <h3>{t('Aussehen')}</h3>
      <Row name={t('Gehäuse')}><Pick<'graphit' | 'hell'> value={theme.value} set={(v) => (theme.value = v)} options={[['graphit', t('Graphit')], ['hell', t('Hell')]]} /></Row>
      <Row name={t('3D-Neigung')}><Pick value={tilt.value} set={(v) => (tilt.value = v)} options={[[false, t('Aus')], [true, t('An')]]} /></Row>
      {tilt.value && <p class="note">{t('Ohne Neigung ist die Schrift am schärfsten.')}</p>}
      {isTauri() && <Row name={t('Immer im Vordergrund')}><Pick value={onTop.value} set={(v) => (onTop.value = v)} options={[[false, t('Aus')], [true, t('An')]]} /></Row>}
      <h3>{t('Deine Daten')}</h3>
      <p class="note">{t('Verlauf, Variablen, Listen und Einstellungen liegen nur auf diesem Computer.')}</p>
      <Row name={t('Sicherung')}>
        <button class="chip" onClick={() => { download(); say(t('Sicherung gespeichert')); }}>{t('Speichern')}</button>
        <button class="chip" onClick={() => file.current!.click()}>{t('Laden')}</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => void load(e)} />
      </Row>
      <Row name={t('Alles zurücksetzen')}>
        <button class="chip" onClick={() => (pending.value = { text: t('Verlauf, Variablen, Listen und Einstellungen werden gelöscht. Das geht nicht rückgängig.'), go: () => { stopSaving(); restore(); } })}>{t('Zurücksetzen')}</button>
      </Row>
      <h3>{t('Über Kalkül')}</h3>
      <Row name={`${t('Version')} ${version}`}><button class="chip" onClick={() => (sheet.value = 'licenses')}>{t('Lizenzen')}</button></Row>
      {pending.value && (
        <div class="confirm" role="alertdialog" aria-label={pending.value.text}>
          <p>{pending.value.text}</p>
          <button class="chip" ref={(b) => b?.focus()} onClick={() => (pending.value = null)}>{t('Abbrechen')}</button>
          <button class="chip danger" onClick={() => pending.value!.go()}>{t('Fortfahren')}</button>
        </div>
      )}
    </div>
  );
}

/** Kurz und ohne Zwang: Sprache wählen, drei Hinweise, los. */
function Welcome() {
  const start = useRef<HTMLButtonElement>(null);
  useEffect(() => start.current!.focus(), []);
  return (
    <div class="rows welcome">
      <h2>{t('Willkommen bei Kalkül')}</h2>
      <Pick value={lang.value} set={setLang} options={LANG_OPTIONS} />
      <ul>
        <li>{t('Tippe einfach los oder klicke die Tasten. Das Ergebnis erscheint sofort.')}</li>
        <li>{t('Im Menü stehen alle Bereiche, vom Graph bis zu den Einheiten.')}</li>
        <li>{t('Ein Rechtsklick auf eine Taste nimmt die gelbe Funktion darüber.')}</li>
      </ul>
      <button class="go" ref={start} onClick={close}>{t('Los geht’s')}</button>
    </div>
  );
}

function Help() {
  const rows: [string, string][] = [
    ['Enter', t('ausrechnen')], ['/', t('Bruch: 1/2+1/3 ist ½ + ⅓')], ['^', t('Hochzahl')], ['sqrt  pi  abs', t('Wurzel, π und Betrag')],
    ['200+19%', t('Prozent vom Wert davor, also 238')], ['Tab', t('zum nächsten leeren Feld')], ['→', t('verlässt Bruch, Wurzel, Hochzahl oder Klammer')],
    [t('Leertaste'), t('gemischte Zahl: 2, Leertaste, 1/3')], ['↑', t('letzte Rechnung zurückholen')], ['Esc', t('Eingabe löschen oder Rechnung abbrechen')],
    [t('Rechtsklick'), t('gelbe Zweitbelegung der Taste. Ein Klick auf die gelbe Schrift geht auch.')],
    [`${t('Strg')} + M`, t('Menü mit allen Bereichen')], [`${t('Strg')} + 1 … 0`, t('direkt in einen Bereich')], [`${t('Strg')} + K`, t('Funktion suchen')], [`${t('Strg')} + ,`, t('Einstellungen')],
    ['Graph', t('Ziehen verschiebt, Mausrad zoomt. Auf dem Touchpad verschieben zwei Finger, Aufziehen zoomt.')],
    ['Python', t('math ist schon geladen: sqrt, sin, pi, factorial. SymPy geht mit import.')],
  ];
  return <div class="rows help"><dl>{rows.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}:`}>{v}</dd>])}</dl></div>;
}

const licenseText = signal('');
function Licenses() {
  useEffect(() => { void fetch('/licenses.txt').then((r) => r.text()).then((text) => (licenseText.value = text)); }, []);
  return <pre class="rows license">{licenseText.value || t('Lädt …')}</pre>;
}

/** Alle Bereiche auf einen Blick, mit Pfeiltasten bedienbar. */
function Menu() {
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { grid.current!.querySelector<HTMLElement>('[aria-current=true]')?.focus(); }, []);
  const keys = (e: KeyboardEvent) => {
    const tiles = [...grid.current!.querySelectorAll<HTMLElement>('button')];
    const at = tiles.indexOf(document.activeElement as HTMLElement);
    const row = tiles.filter((b) => b.offsetTop === tiles[0]!.offsetTop).length;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: row, ArrowUp: -row }[e.key];
    if (!step) return;
    e.preventDefault();
    tiles[Math.max(0, Math.min(tiles.length - 1, at + step))]?.focus();
  };
  return (
    <div class="tiles" ref={grid} onKeyDown={keys}>
      {AREAS.map((a) => (
        <button key={a.id} class="tile" aria-current={mode.value === a.id} onClick={() => { mode.value = a.id; close(); }}>
          <span class="glyph" dangerouslySetInnerHTML={{ __html: a.icon }} /><b>{t(a.name)}</b><small>{t(a.hint)}</small>
        </button>
      ))}
    </div>
  );
}

const title = (s: NonNullable<Sheet>) => ({
  welcome: 'Kalkül', menu: t('Menü'), history: t('Verlauf'), vars: t('Variablen'), search: t('Funktion suchen'), help: t('Hilfe'), settings: t('Einstellungen'), licenses: t('Lizenzen'),
})[s];
export function Sheets({ onTest }: { onTest: () => void }) {
  const s = sheet.value;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (s && s !== 'search' && s !== 'menu' && s !== 'welcome') box.current?.focus(); }, [s]);
  if (!s) return null;
  return (
    <div class="sheet" role="dialog" aria-label={title(s)} tabIndex={-1} ref={box}>
      <div class="bar"><b>{title(s)}</b><Icon d={ICON.close} label={t('Schließen')} onClick={close} /></div>
      {s === 'welcome' ? <Welcome /> : s === 'menu' ? <Menu /> : s === 'search' ? <Search /> : s === 'history' ? <History /> : s === 'vars' ? <Vars /> : s === 'help' ? <Help /> : s === 'licenses' ? <Licenses /> : <Settings onTest={onTest} />}
    </div>
  );
}
