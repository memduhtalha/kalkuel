import type { Hint } from '../core/hints';
import { computed, effect, type Signal, signal } from '@preact/signals';
import type { Expr } from '../core/ast';
import type { Width } from '../core/bits';
import type { Angle, Env } from '../core/fast';
import { type Approx, NORMAL, type NumberFormat, numberFormat } from '../core/format';
import { Engine } from '../engine/client';
import { type Lang, lang, systemLang } from '../i18n';
import { AREAS, type Mode } from './areas';
import type { SoundStyle } from './sound';

export type { Mode };
export type Sheet = 'menu' | 'history' | 'vars' | 'search' | 'help' | 'settings' | 'about' | 'licenses' | 'steps' | 'insight' | 'unitpicker' | null;

export interface Entry {
  id: number;
  input: string;
  angle: Angle;
  latex: string | null;
  approx: Approx | null;
  plusC: boolean;
  notes: string[];
  decimal: boolean;
  /** Ans zum Zeitpunkt der Rechnung, damit der Lösungsweg auch später stimmt. */
  before?: Expr | null;
  /** Nur bei Gleichungen: das Urteil, zum Beispiel „Stimmt“. */
  said?: string;
  hints?: Hint[];
}
/** Gehäuse. */
export const THEMES = ['graphit', 'hell', 'bakelit', 'seladon', 'leinen'] as const;
export type Theme = (typeof THEMES)[number];
export interface Stored { latex: string; expr: Expr }

const KEY = 'kalkuel-v1';
/** Alle 5 × 5 Felder bleiben erhalten, auch wenn gerade weniger zu sehen sind. */
export interface MatrixInput { rows: number; cols: number; cells: string[][] }
export interface BitsInput { value: string; width: Width; signed: boolean }
interface Saved {
  mode: Mode; lang: Lang; angle: Angle; theme: Theme; volume: number; format: NumberFormat; soundStyle: SoundStyle; onTop: boolean;
  entries: Entry[]; vars: Record<string, Stored>; ans: Expr | null; functions: string[]; equation: string; code: string; matrix: MatrixInput; bits: BitsInput;
}
function load(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
  } catch {
    return {};
  }
}
const saved = load();

/** Eigener, sofort gespeicherter Wert eines Bereichs: `const data = persisted('stats', { … })`. */
export function persisted<T>(name: string, initial: T): Signal<T> {
  const key = `kalkuel.${name}`;
  let start = initial;
  try {
    const old = localStorage.getItem(key);
    if (old !== null) start = JSON.parse(old) as T;
  } catch { /* Unlesbares wird durch den Anfangswert ersetzt. */ }
  const s = signal(start);
  let first = true;
  effect(() => {
    const text = JSON.stringify(s.value);
    if (!first) localStorage.setItem(key, text);
    first = false;
  });
  return s;
}

const OLD_MODES: Record<string, Mode> = { Rechnen: 'calc', Graph: 'graph', 'Lösen': 'solve', Matrix: 'matrix', Hex: 'base', Python: 'python' };
const savedMode = OLD_MODES[saved.mode as string] ?? saved.mode;
lang.value = saved.lang ?? systemLang();
const usual = (l: Lang) => (l === 'de' ? ',' : '.');
numberFormat.value = { ...NORMAL, group: true, decimal: usual(lang.value), ...saved.format };
/** Wechselt die Sprache und, falls nicht anders eingestellt, das Dezimalzeichen gleich mit. */
export function setLang(to: Lang): void {
  if (numberFormat.value.decimal === usual(lang.value)) numberFormat.value = { ...numberFormat.value, decimal: usual(to) };
  lang.value = to;
}
effect(() => { if (globalThis.document) document.documentElement.lang = lang.value; });

const EXAMPLE = 'def ggT(a, b):\n    while b:\n        a, b = b, a % b\n    return a\n\nprint(ggT(84, 36))';

/** Kalkül startet immer im Rechnen; `lastMode` merkt sich nur, wo der Cursor im Menü steht. */
export const mode = signal<Mode>('calc');
export const lastMode = signal<Mode>(AREAS.some((a) => a.id === savedMode) ? savedMode! : 'calc');
effect(() => { if (mode.value !== 'calc') lastMode.value = mode.value; });
export const angle = signal<Angle>(saved.angle ?? 'rad');
export const theme = signal<Theme>(THEMES.includes(saved.theme!) ? saved.theme! : 'graphit');
export const volume = signal(saved.volume ?? 0.7);
export const soundStyle = signal<SoundStyle>(saved.soundStyle ?? 'soft');
/** Fenster bleibt über allen anderen. */
export const onTop = signal(saved.onTop ?? false);
/** Nur der Bildschirm, ohne Tasten. */
export const big = persisted('big', false);
export const entries = signal<Entry[]>(saved.entries ?? []);
export const vars = signal<Record<string, Stored>>(saved.vars ?? {});
export const ans = signal<Expr | null>(saved.ans ?? null);
/** Leer am Anfang; die Beispiele früherer Fassungen verschwinden, wenn sie noch unverändert sind. */
export const functions = signal<string[]>(saved.functions && saved.functions.join('|') !== 'x^3-3x|x' ? saved.functions : ['']);
export const equation = signal(saved.equation ?? '');
export const code = signal(saved.code ?? (lang.value === 'de' ? EXAMPLE : EXAMPLE.replaceAll('ggT', 'gcd')));

const blank = () => Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => '0'));
const example = blank();
[example[0]![0], example[0]![1], example[1]![0], example[1]![1]] = ['2', '1', '1', '3'];
export const matrix = signal<MatrixInput>(saved.matrix ?? { rows: 2, cols: 2, cells: example });
export const matrixB = persisted<MatrixInput>('matrixB', { rows: 2, cols: 2, cells: example });
export const bits = signal<BitsInput>(saved.bits ?? { value: '182', width: 8, signed: false });

export const second = signal(false);
/** Buchstabenebene und Umschalttaste für einen Buchstaben. */
export const abc = signal(false);
/** Der Cursor steht in einem Hex-Feld. */
export const hexKeys = signal(false);
export const shift = signal(false);
/** Anzeige: dunkles Glas oder matte Tageslichtanzeige. */
export const screenTheme = persisted<'nacht' | 'tag'>('screen', 'nacht');
export const sheet = signal<Sheet>(null);
/** Einschalten, Betrieb, Ausschalten. */
export const power = signal<'boot' | 'on' | 'closing' | 'off'>('boot');
/** Diese Taste leuchtet, weil die Suche gerade auf sie zeigt. */
export const glow = signal<{ id: string; alt: boolean } | null>(null);
export const toast = signal('');
export const busy = signal(false);
/** Rechnungen, deren Ergebnis noch aussteht. Weitertippen geht trotzdem. */
export const running = signal<string[]>([]);
/** Gerade kam ein Ergebnis: Auch ein Minus rechnet jetzt damit weiter. AC oder Tippen beendet das. */
export const fresh = signal(false);
/** Was groß dasteht: automatisch heißt, Kommazahlen und Prozent bleiben Kommazahlen. */
export type Form = 'auto' | 'exact' | 'decimal';
export const form = persisted<Form>('form', 'auto');
export const engineState = signal<'loading' | 'ready' | 'failed'>('loading');
export const engine = new Engine((s) => (engineState.value = s));
export const env = computed<Env>(() => ({
  vars: Object.fromEntries(Object.entries(vars.value).map(([k, v]) => [k, v.expr])),
  ans: ans.value,
}));

let toastTimer = 0;
export function say(text: string): void {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ''), 2200);
}

let saveTimer = 0;
const save = (data: Saved) => {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => localStorage.setItem(KEY, JSON.stringify(data)), 250);
};
effect(() =>
  save({
    mode: lastMode.value, lang: lang.value, angle: angle.value, theme: theme.value, volume: volume.value,
    format: numberFormat.value, soundStyle: soundStyle.value, onTop: onTop.value, entries: entries.value.slice(-1000),
    vars: vars.value, ans: ans.value, functions: functions.value, equation: equation.value, code: code.value, matrix: matrix.value, bits: bits.value,
  }),
);
/** Vor dem Neuladen mit anderen Daten darf der alte Stand nicht mehr dazwischenfunken. */
export const stopSaving = () => { clearTimeout(saveTimer); };
