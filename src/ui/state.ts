import { computed, effect, type Signal, signal } from '@preact/signals';
import type { Expr } from '../core/ast';
import type { Width } from '../core/bits';
import type { Angle, Env } from '../core/fast';
import type { Approx } from '../core/format';
import { Engine } from '../engine/client';
import { type Lang, lang, systemLang } from '../i18n';
import { AREAS, type Mode } from './areas';

export type { Mode };
export type Sheet = 'menu' | 'history' | 'vars' | 'search' | 'help' | 'settings' | 'licenses' | null;

export interface Entry {
  id: number;
  input: string;
  angle: Angle;
  latex: string | null;
  approx: Approx | null;
  plusC: boolean;
  notes: string[];
  decimal: boolean;
}
export interface Stored { latex: string; expr: Expr }

const KEY = 'kalkuel-v1';
/** Alle 5 × 5 Felder bleiben erhalten, auch wenn gerade weniger zu sehen sind. */
export interface MatrixInput { rows: number; cols: number; cells: string[][] }
export interface BitsInput { value: string; width: Width; signed: boolean }
interface Saved {
  mode: Mode; lang: Lang; angle: Angle; theme: 'graphit' | 'hell'; volume: number; tilt: boolean;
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

export const mode = signal<Mode>(AREAS.some((a) => a.id === savedMode) ? savedMode! : 'calc');
export const angle = signal<Angle>(saved.angle ?? 'rad');
export const theme = signal<'graphit' | 'hell'>(saved.theme ?? 'graphit');
export const volume = signal(saved.volume ?? 0.7);
export const tilt = signal(saved.tilt ?? false);
export const entries = signal<Entry[]>(saved.entries ?? []);
export const vars = signal<Record<string, Stored>>(saved.vars ?? {});
export const ans = signal<Expr | null>(saved.ans ?? null);
export const functions = signal<string[]>(saved.functions ?? ['x^3-3x', 'x']);
export const equation = signal(saved.equation ?? '');
export const code = signal(saved.code ?? 'def ggT(a, b):\n    while b:\n        a, b = b, a % b\n    return a\n\nprint(ggT(84, 36))');

const blank = () => Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => '0'));
const example = blank();
[example[0]![0], example[0]![1], example[1]![0], example[1]![1]] = ['2', '1', '1', '3'];
export const matrix = signal<MatrixInput>(saved.matrix ?? { rows: 2, cols: 2, cells: example });
export const bits = signal<BitsInput>(saved.bits ?? { value: '182', width: 8, signed: false });

export const second = signal(false);
export const sheet = signal<Sheet>(null);
export const toast = signal('');
export const busy = signal(false);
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
    mode: mode.value, lang: lang.value, angle: angle.value, theme: theme.value, volume: volume.value, tilt: tilt.value, entries: entries.value.slice(-1000),
    vars: vars.value, ans: ans.value, functions: functions.value, equation: equation.value, code: code.value, matrix: matrix.value, bits: bits.value,
  }),
);
