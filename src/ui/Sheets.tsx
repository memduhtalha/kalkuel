import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { Angle } from '../core/fast';
import { t } from '../i18n';
import { AREAS } from './areas';
import { CATALOG, ICON } from './keys';
import { copy, setDraft } from './screens/Calculate';
import { angle, ans, entries, mode, say, sheet, theme, tilt, vars, volume } from './state';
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
  const found = CATALOG.filter((f) => `${f.name} ${f.hint} ${f.words}`.toLowerCase().includes(q));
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
      <input ref={box} type="text" placeholder="Funktion suchen, zum Beispiel Teiler" value={query.value} aria-label="Funktion suchen"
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
        {found.map((f, i) => <button class="row" key={f.name} onClick={() => pick(i)}><b>{f.name}</b><span>{f.hint}</span></button>)}
        {!found.length && <p class="empty">Nichts gefunden.</p>}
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
            <Icon d={ICON.copy} label="LaTeX kopieren" onClick={() => copy(e)} />
            <Icon d={ICON.trash} label="Eintrag löschen" onClick={() => (entries.value = entries.value.filter((x) => x.id !== e.id))} />
          </div>
        ))}
        {!entries.value.length && <p class="empty">Noch keine Rechnungen.</p>}
      </div>
      {entries.value.length > 0 && (
        <button class="wide" onClick={() => {
          const old = entries.value;
          entries.value = [];
          undoClear.value = () => { entries.value = [...old, ...entries.value]; undoClear.value = null; };
          setTimeout(() => (undoClear.value = null), 8000);
        }}>Verlauf leeren</button>
      )}
      {undoClear.value && <button class="wide" onClick={undoClear.value}>Rückgängig machen</button>}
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
      {names.map((n) => (
        <div class="row hist" key={n}>
          <button onClick={() => use(n)}><b>{n}</b><span class="res"><Tex>{vars.value[n]!.latex}</Tex></span></button>
          <Icon d={ICON.trash} label={`${n} löschen`} onClick={() => { const { [n]: _, ...rest } = vars.value; vars.value = rest; }} />
        </div>
      ))}
      {!names.length && <p class="empty">Noch nichts gespeichert.</p>}
      {ans.value && entries.value.length > 0 && (
        <div class="save"><span>Letztes Ergebnis speichern in</span>
          {free.map((n) => (
            <button key={n} onClick={() => {
              const e = entries.value.at(-1)!;
              vars.value = { ...vars.value, [n]: { latex: e.latex ?? (e.approx ? `\\approx ${e.approx[0].replace('.', '{,}')}` : ''), expr: ans.value! } };
              say(`In ${n} gespeichert`);
            }}>{n}</button>
          ))}
        </div>
      )}
      <p class="empty">Oder tippe zum Beispiel 5 → A mit 2nd und Sichern.</p>
    </div>
  );
}

function Settings({ onTest }: { onTest: () => void }) {
  const pick = <T,>(value: T, set: (v: NoInfer<T>) => void, options: [NoInfer<T>, string][]) => (
    <span class="seg">{options.map(([v, l]) => <button key={l} aria-pressed={v === value} onClick={() => set(v)}>{l}</button>)}</span>
  );
  return (
    <div class="rows settings">
      <label><span>Winkel</span>{pick<Angle>(angle.value, (v) => (angle.value = v), [['rad', 'Rad'], ['deg', 'Grad']])}</label>
      <label><span>Tastenton</span><input type="range" min="0" max="1" step="0.05" value={volume.value} aria-label="Lautstärke des Tastentons"
        onInput={(e) => (volume.value = Number(e.currentTarget.value))} onChange={onTest} /></label>
      <label><span>Gehäuse</span>{pick<'graphit' | 'hell'>(theme.value, (v) => (theme.value = v), [['graphit', 'Graphit'], ['hell', 'Hell']])}</label>
      <label><span>3D-Neigung</span>{pick(tilt.value, (v) => (tilt.value = v), [[false, 'Aus'], [true, 'An']])}</label>
      <label><span>Freie Software in Kalkül</span><button class="chip" onClick={() => (sheet.value = 'licenses')}>Lizenzen zeigen</button></label>
      <p class="empty">Ohne Neigung ist die Schrift am schärfsten.</p>
    </div>
  );
}

const Help = () => (
  <div class="rows help">
    <dl>
      <dt>Enter</dt><dd>ausrechnen</dd>
      <dt>/</dt><dd>Bruch, <kbd>^</kbd> Hochzahl, <kbd>sqrt</kbd> Wurzel, <kbd>pi</kbd> π</dd>
      <dt>Tab</dt><dd>zum nächsten leeren Feld</dd>
      <dt>→</dt><dd>verlässt Bruch, Wurzel, Hochzahl oder Klammer</dd>
      <dt>Leertaste</dt><dd>gemischte Zahl: 2, Leertaste, 1/3</dd>
      <dt>↑</dt><dd>letzte Rechnung zurückholen</dd>
      <dt>Esc</dt><dd>Eingabe löschen oder Rechnung abbrechen</dd>
      <dt>Rechtsklick</dt><dd>gelbe Zweitbelegung der Taste. Ein Klick auf die gelbe Schrift geht auch.</dd>
      <dt>Strg + 1 … 6</dt><dd>Rechnen, Graph, Lösen, Matrix, Hex, Python</dd>
      <dt>Python</dt><dd>math ist schon geladen: sqrt, sin, pi, factorial. SymPy geht mit import.</dd>
      <dt>Strg + K</dt><dd>Funktion suchen</dd>
      <dt>Graph</dt><dd>Ziehen verschiebt, Mausrad zoomt. Auf dem Touchpad verschieben zwei Finger, Aufziehen zoomt.</dd>
    </dl>
  </div>
);

const licenseText = signal('Lädt …');
function Licenses() {
  useEffect(() => { void fetch('/licenses.txt').then((r) => r.text()).then((t) => (licenseText.value = t)); }, []);
  return <pre class="rows license">{licenseText.value}</pre>;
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

const TITLE = { menu: 'Menü', history: 'Verlauf', vars: 'Variablen', search: 'Funktion suchen', help: 'Hilfe', settings: 'Einstellungen', licenses: 'Lizenzen' };
export function Sheets({ onTest }: { onTest: () => void }) {
  const s = sheet.value;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (s && s !== 'search' && s !== 'menu') box.current?.focus(); }, [s]);
  if (!s) return null;
  return (
    <div class="sheet" role="dialog" aria-label={TITLE[s]} tabIndex={-1} ref={box}>
      <div class="bar"><b>{TITLE[s]}</b><Icon d={ICON.close} label="Schließen" onClick={close} /></div>
      {s === 'menu' ? <Menu /> : s === 'search' ? <Search /> : s === 'history' ? <History /> : s === 'vars' ? <Vars /> : s === 'help' ? <Help /> : s === 'licenses' ? <Licenses /> : <Settings onTest={onTest} />}
    </div>
  );
}
