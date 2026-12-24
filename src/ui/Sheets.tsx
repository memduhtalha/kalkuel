import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { isTauri } from '@tauri-apps/api/core';
import { version } from '../../package.json';
import type { Angle } from '../core/fast';
import { approxLatex, approxText, NORMAL, type NumberFormat, numberFormat } from '../core/format';
import { EN, type Lang, lang, LANGS, t } from '../i18n';
import { download, restore, unpack } from './backup';
import { CATALOG, FN_GROUPS, keyFor } from './keys';
import { Choice, Line } from './kit';
import { inCalc } from './act';
import { Menu } from './Menu';
import { focusStop, stops } from './nav';
import { copy, memory, Outcome, setDraft, useResult } from './screens/Calculate';
import { useSoft } from './soft';
import type { SoundStyle } from './sound';
import { abc, angle, ans, entries, glow, onTop, say, screenTheme, setLang, type Sheet, sheet, soundStyle, stopSaving, theme, tilt, vars, volume } from './state';
import { getField, insert, onCommand } from './target';
import { Tex } from './Tex';
import { Insight } from './views/Insight';
import { Steps } from './views/Steps';
import { UnitPicker } from './views/UnitPicker';
import './sheets.css';

const query = signal('');
const group = signal<string | null>(null);
const close = () => { sheet.value = null; getField()?.focus(); };
/** Zurück ins Rechenfeld und dort weitermachen, sobald es wieder da ist. */
const into = (go: () => void) => { if (!getField()) return inCalc(go); close(); requestAnimationFrame(go); };
/** Welche Zeile der Cursor hat; die Funktionstasten beziehen sich darauf. */
const row = signal(0);
const mark = (i: number) => ({ onFocus: () => { row.value = i; } });
/** Die erste Zeile bekommt den Cursor, sobald die Liste da ist. */
const useFirst = (key?: unknown) => useEffect(() => { row.value = 0; const el = stops()[0]; if (el) focusStop(el); }, [key]);

function Search() {
  const box = useRef<HTMLInputElement>(null);
  // Die Tasten tragen hier gleich Buchstaben, 2nd bringt die Ziffern zurück.
  useEffect(() => { query.value = ''; group.value = null; box.current!.focus(); return () => { abc.value = false; glow.value = null; }; }, []);
  const q = query.value.trim().toLowerCase();
  const found = CATALOG.filter((f) => (!group.value || f.group === group.value) && `${f.name} ${EN[f.name] ?? ''} ${f.hint} ${EN[f.hint] ?? ''} ${f.words}`.toLowerCase().includes(q));
  const pick = (i: number) => { const f = found[i]; if (f) into(() => insert(f.act as { tex: string; text: string })); };
  // Die Taste zum Treffer leuchtet auf dem Gehäuse, damit man sie beim nächsten Mal von selbst findet.
  const show = (i: number) => { glow.value = found[i] ? keyFor(found[i]!.act) : null; };
  useEffect(() => { if (document.activeElement === box.current) { if (q) show(0); else glow.value = null; } }, [q, group.value]);
  const first = useRef(pick);
  first.current = pick;
  useEffect(() => { const go = () => (document.activeElement === box.current ? first.current(0) : false); return onCommand({ ok: go, equals: go }, 10); }, []);
  useSoft(FN_GROUPS.map((g) => ({ label: t(g), on: group.value === g, act: () => { group.value = group.value === g ? null : g; } })), 10);
  return (
    <>
      <input ref={box} type="text" class="find" placeholder={t('Zum Beispiel Wurzel')} onFocus={() => { abc.value = true; if (!q) glow.value = null; }} onBlur={() => { abc.value = false; }} value={query.value} aria-label={t('Funktion suchen')} onInput={(e) => (query.value = e.currentTarget.value)} />
      <div class="rows">
        {found.map((f, i) => <div key={f.name} onFocus={() => show(i)} onPointerEnter={() => show(i)}><Line onClick={() => pick(i)}><b>{t(f.name)}</b><span>{t(f.hint)}</span></Line></div>)}
        {!found.length && <p class="empty">{t('Nichts gefunden.')}</p>}
      </div>
    </>
  );
}

const undoClear = signal<(() => void) | null>(null);
function History() {
  const all = [...entries.value].reverse();
  const e = all[row.value];
  useFirst();
  useSoft([
    { label: t('Einsetzen'), act: () => e && into(() => useResult(e)), off: !e },
    { label: t('Kopieren'), act: () => copy(e), off: !e }, 
    { label: t('Entfernen'), act: () => { entries.value = entries.value.filter((x) => x !== e); }, off: !e },
    { label: t('Als Zahl'), name: t('Als Zahl kopieren'), act: () => copy(e, 'text'), off: !e, more: true },
    undoClear.value ? { label: t('Zurück'), name: t('Gelöschte zurückholen'), act: undoClear.value, more: true } : { label: t('Leeren'), name: t('Alle löschen'), off: !e, more: true, act: () => {
      const old = entries.value;
      entries.value = [];
      undoClear.value = () => { entries.value = [...old, ...entries.value]; undoClear.value = null; };
      setTimeout(() => (undoClear.value = null), 8000);
    } },
  ], 10);
  return (
    <div class="rows">
      {all.map((x, i) => <div key={x.id} {...mark(i)}><Line onClick={() => inCalc(() => setDraft(x.input))} end={<Outcome e={x} />}><Tex>{x.input}</Tex></Line></div>)}
      {!all.length && <p class="empty">{t('Noch keine Rechnungen.')}</p>}
    </div>
  );
}

const NAMES = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter((n) => n !== 'E' && n !== 'I' && n !== 'O');
function Vars() {
  // Alle belegten Buchstaben und der nächste freie. Einen bestimmten Buchstaben wählt man mit Sichern.
  const names = [...NAMES.filter((x) => vars.value[x]), ...NAMES.filter((x) => !vars.value[x]).slice(0, 1)];
  const n = names[Math.min(row.value, names.length - 1)]!;
  const has = vars.value[n];
  const use = () => into(() => insert({ tex: n, text: n }));
  const keep = () => {
    const e = entries.value.at(-1);
    if (!ans.value || !e) return say(t('Es gibt noch kein Ergebnis'));
    vars.value = { ...vars.value, [n]: { latex: e.latex ?? (e.approx ? `\\approx ${approxLatex(e.approx, NORMAL)}` : ''), expr: ans.value } };
    say(t('In {n} gespeichert', { n }));
  };
  useFirst();
  useSoft([
    { label: t('Einsetzen'), act: use, off: !has }, { label: `Ans → ${n}`, act: keep, off: !ans.value },
    { label: t('Entfernen'), act: () => { const { [n]: _, ...rest } = vars.value; vars.value = rest; }, off: !has },
    { label: 'M+', name: t('Ergebnis zu M dazuzählen'), act: () => void memory(1), off: !ans.value, more: true }, { label: 'M−', name: t('Ergebnis von M abziehen'), act: () => void memory(-1), off: !ans.value, more: true },
  ], 10);
  return (
    <div class="rows vars">
      {names.map((x, i) => <div key={x} {...mark(i)}><Line onClick={vars.value[x] ? use : keep} end={vars.value[x] ? <span class="value"><Tex>{vars.value[x].latex}</Tex></span> : undefined}><b>{x}</b>{!vars.value[x] && <span>{t('Letztes Ergebnis hier sichern')}</span>}</Line></div>)}
    </div>
  );
}

const LANG_OPTIONS = Object.entries(LANGS) as [Lang, string][];
/** Wartet auf die Bestätigung: Zurücksetzen oder das Laden dieser Sicherung. */
const pending = signal<{ text: string; go: () => void } | null>(null);
const Head = ({ children, end }: { children: string; end?: string }) => <h3 class="head">{children}{end && <span>{end}</span>}</h3>;

function Settings({ onTest }: { onTest: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const f = numberFormat.value;
  const format = (part: Partial<NumberFormat>) => (numberFormat.value = { ...f, ...part });
  useEffect(() => () => { pending.value = null; }, []);
  useFirst(pending.value);
  const load = async (e: Event & { currentTarget: HTMLInputElement }) => {
    const input = e.currentTarget;
    const data = unpack((await input.files?.[0]?.text()) ?? '');
    input.value = '';
    if (!data) return say(t('Das ist keine Sicherung von Kalkül'));
    pending.value = { text: t('Die Sicherung ersetzt alles, was jetzt gespeichert ist.'), go: () => { stopSaving(); restore(data); } };
  };
  const onOff: [boolean, string][] = [[false, t('Aus')], [true, t('An')]];
  const jump = (i: number) => () => { const h = document.querySelectorAll<HTMLElement>('.settings .head')[i]; h?.scrollIntoView({ block: 'start' }); const el = h?.nextElementSibling; if (el instanceof HTMLElement) focusStop(el); };
  useSoft(pending.value ? [{ label: t('Abbrechen'), act: () => (pending.value = null) }, null, null, { label: t('Fortfahren'), act: () => pending.value!.go() }]
    : [{ label: t('Allgemein'), act: jump(0) }, { label: t('Zahlen'), act: jump(1) }, { label: t('Aussehen'), act: jump(2) }, { label: t('Daten'), act: jump(3) }], 10);
  if (pending.value) return (
    <div class="rows ask" role="alertdialog" aria-label={pending.value.text}><p class="big-value">{pending.value.text}</p>
      <Line onClick={() => (pending.value = null)}>{t('Abbrechen')}</Line><Line onClick={() => pending.value!.go()}><span class="danger">{t('Fortfahren')}</span></Line></div>
  );
  return (
    <div class="rows settings">
      <Head>{t('Allgemein')}</Head>
      <Choice label={t('Sprache')} value={lang.value} set={setLang} options={LANG_OPTIONS} />
      <Choice<Angle> label={t('Winkel')} value={angle.value} set={(v) => (angle.value = v)} options={[['rad', t('Rad')], ['deg', t('Grad')], ['gon', t('Gon')]]} />
      <Choice label={t('Lautstärke')} value={Math.round(volume.value * 5) / 5} set={(v) => { volume.value = v; onTest(); }} options={[[0, t('Aus')], [0.2, '1'], [0.4, '2'], [0.6, '3'], [0.8, '4'], [1, '5']]} />
      <Choice<SoundStyle> label={t('Klang')} value={soundStyle.value} set={(v) => { soundStyle.value = v; onTest(); }} options={[['soft', t('Weich')], ['click', t('Knackig')], ['deep', t('Tief')]]} />
      <Head end={approxText(['12345.6789', '0'])}>{t('Zahlen')}</Head>
      <Choice label={t('Dezimalzeichen')} value={f.decimal} set={(decimal) => format({ decimal })} options={[[',', '0,5'], ['.', '0.5']]} />
      <Choice label={t('Tausender trennen')} value={f.group} set={(g) => format({ group: g })} options={onOff} />
      <Choice label={t('Darstellung')} value={f.mode} set={(m) => format({ mode: m })} options={[['norm', 'Norm'], ['fix', 'Fix'], ['sci', 'Sci'], ['eng', 'Eng']]} />
      {f.mode !== 'norm' && <Choice label={t('Nachkommastellen')} value={f.digits} set={(digits) => format({ digits })} options={Array.from({ length: 10 }, (_, i) => [i, String(i)] as [number, string])} />}
      <Head>{t('Aussehen')}</Head>
      <Choice<'nacht' | 'tag'> label={t('Anzeige')} value={screenTheme.value} set={(v) => (screenTheme.value = v)} options={[['nacht', t('Nacht')], ['tag', t('Tag')]]} />
      <Choice<'graphit' | 'hell'> label={t('Gehäuse')} value={theme.value} set={(v) => (theme.value = v)} options={[['graphit', t('Graphit')], ['hell', t('Hell')]]} />
      <Choice label={t('3D-Neigung')} value={tilt.value} set={(v) => (tilt.value = v)} options={onOff} />
      {isTauri() && <Choice label={t('Immer im Vordergrund')} value={onTop.value} set={(v) => (onTop.value = v)} options={onOff} />}
      <Head>{t('Deine Daten')}</Head>
      <Line onClick={() => { download(); say(t('Sicherung gespeichert')); }}>{t('Sicherung speichern')}</Line>
      <Line onClick={() => file.current!.click()}>{t('Sicherung laden')}</Line>
      <Line onClick={() => (pending.value = { text: t('Verlauf, Variablen, Listen und Einstellungen werden gelöscht. Das geht nicht rückgängig.'), go: () => { stopSaving(); restore(); } })}>{t('Alles zurücksetzen')}</Line>
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => void load(e)} />
      <Line onClick={() => (sheet.value = 'help')}>{t('Hilfe')}</Line>
      <Line onClick={() => (sheet.value = 'licenses')} end={`Kalkül ${version}`}>{t('Lizenzen')}</Line>
    </div>
  );
}

function Help() {
  const rows: [string, string][] = [
    ['2nd', t('gelbe Funktion über der Taste, zweimal: Buchstaben')], [t('Suche'), t('findet jede Funktion und lässt ihre Taste leuchten')], [t('Mehr'), t('was in diesem Bereich noch geht')],
    ['↑', t('holt frühere Rechnungen zurück')], ['OK', t('nächstes leeres Feld')], ['200+19%', '= 238'], ['x² = 4', t('mit = kommen die Lösungen')], ['120 km/h → m/s', t('rechnet Einheiten um')],
    [`${t('Strg')} + 1 … 0`, t('springt in einen Bereich')], [t('Rechtsklick'), t('nimmt die gelbe Funktion')],
  ];
  const box = useRef<HTMLDivElement>(null);
  useScroll(box);
  return <div class="rows help" ref={box}><dl>{rows.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}:`}>{v}</dd>])}</dl></div>;
}
/** Text ohne Auswahl: ↑ und ↓ blättern. */
function useScroll(box: { current: HTMLElement | null }): void {
  const by = (d: number) => () => box.current!.scrollBy({ top: d * box.current!.clientHeight * 0.4, behavior: 'smooth' });
  useEffect(() => onCommand({ up: by(-1), down: by(1), ok: close, equals: close }, 10), []);
  useSoft([{ label: t('Schließen'), act: close }, null, { label: '▴', act: by(-2) }, { label: '▾', act: by(2) }], 10);
}

const licenseText = signal('');
function Licenses() {
  const box = useRef<HTMLPreElement>(null);
  useScroll(box);
  useEffect(() => { void fetch('/licenses.txt').then((r) => r.text()).then((text) => (licenseText.value = text)); }, []);
  return <pre class="rows license" ref={box}>{licenseText.value || t('Lädt …')}</pre>;
}

const pickUnit = (latex: string) => into(() => insert({ tex: latex, text: '' }));
export const sheetTitle = (s: NonNullable<Sheet>) => ({
  menu: t('Menü'), history: t('Verlauf'), vars: t('Variablen'), search: t('Funktion suchen'), help: t('Hilfe'), settings: t('Einstellungen'), licenses: t('Lizenzen'),
  steps: t('Lösungsweg'), insight: t('Mehr zum Ergebnis'), unitpicker: t('Einheit'),
})[s];
export function Sheets({ onTest }: { onTest: () => void }) {
  const s = sheet.value;
  if (!s) return null;
  const view = { menu: <Menu />, history: <History />, vars: <Vars />, search: <Search />, help: <Help />, settings: <Settings onTest={onTest} />, licenses: <Licenses />, steps: <Steps />, insight: <Insight />, unitpicker: <UnitPicker onPick={pickUnit} /> }[s];
  return <div class={`sheet sheet-${s}`} role="dialog" aria-label={sheetTitle(s)} tabIndex={-1} key={s}>{view}</div>;
}
