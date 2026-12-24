import type { MathfieldElement } from 'mathlive';
import type { Action, Command } from './keys';
import { moveRight, resetTyping } from './field';
import { localLatex, numberFormat } from '../core/format';
import { t as tr } from '../i18n';
import { ans, fresh, mode, running, say, sheet } from './state';

/** Das Formelfeld, in das die Tasten schreiben, solange kein anderes Textfeld den Fokus hat. */
let field: MathfieldElement | null = null;
interface Entry { c: Command; f: () => unknown; level: number }
let handlers: Entry[] = [];

export const setField = (f: MathfieldElement | null) => (field = f);
export const getField = () => (field?.isConnected ? field : null);
/**
 * Das offene Bild bestimmt, was =, AC und ähnliche Tasten bei ihm tun; `false` als Antwort gibt die Taste weiter.
 * Ebenen: 0 Bereich (Richtungen erst, wenn das Feld nicht weiterkann), 1 Ansicht darin (Richtungen vor dem Feld), 10 Blatt darüber.
 */
export function onCommand(map: Partial<Record<Command, () => unknown>>, level = 0): () => void {
  const mine = Object.entries(map).map(([c, f]) => ({ c: c as Command, f, level }));
  handlers = [...handlers, ...mine];
  return () => { handlers = handlers.filter((h) => !mine.includes(h)); };
}
/** Unter einem offenen Blatt ruhen die Tasten des Bereichs. */
export function handler(c: Command, from = 0): Entry['f'] | undefined {
  const least = Math.max(from, sheet.value ? 10 : 0);
  return handlers.filter((h) => h.c === c && h.level >= least).reduce<Entry | undefined>((a, b) => (!a || b.level >= a.level ? b : a), undefined)?.f;
}

export type TextField = HTMLInputElement | HTMLTextAreaElement;
export function textField(): TextField | null {
  const a = document.activeElement;
  // Unter einem offenen Blatt ruht das Feld des Bereichs, auch wenn es noch den Fokus hat.
  if (sheet.value && !a?.closest('.sheet')) return null;
  return a instanceof HTMLTextAreaElement || (a instanceof HTMLInputElement && a.type === 'text') ? a : null;
}

/** Über den Browser statt direkt am Wert, damit Strg+Z und ↶ alles zurückholen können. */
function edit(t: TextField, text: string, from = t.selectionStart!, to = t.selectionEnd!): void {
  t.focus();
  t.setSelectionRange(from, to);
  if (text) document.execCommand('insertText', false, text);
  else if (from !== to) document.execCommand('delete');
}

export const write = (text: string) => { const t = textField(); if (t) edit(t, text); };

/** Hoch oder runter in einem mehrzeiligen Text, möglichst in derselben Spalte. */
function moveLine(t: TextField, step: 1 | -1): void {
  const lines = t.value.split('\n');
  const before = t.value.slice(0, t.selectionStart!).split('\n');
  const row = before.length - 1;
  const next = Math.max(0, Math.min(lines.length - 1, row + step));
  const at = lines.slice(0, next).reduce((s, l) => s + l.length + 1, 0) + Math.min(before[row]!.length, lines[next]!.length);
  t.setSelectionRange(at, at);
}

/** Funktionsnamen, Dezimalzeichen und Trennzeichen so, wie sie gerade eingestellt sind. */
const local = (tex: string) => (tex === ',' ? numberFormat.value.decimal : localLatex(tex.replace(/\\operatorname\{(\w+)\}/g, (_, n: string) => `\\operatorname{${tr(n)}}`)));

export const continues = (value: string) => value === '' && mode.value === 'calc' && (ans.value !== null || running.value.length > 0);
/** Wann zuletzt auf der PC-Tastatur getippt wurde. */
export const typedAt = { value: -1e9 };
/** Fängt Ziffern ab, bevor sie ins Feld kommen; true heißt erledigt. */
export const capture: { value: ((c: string) => boolean) | null } = { value: null };

/** `typed`: kommt von der PC-Tastatur, offene Klammern und Kästchen bleiben gemerkt. */
export function insert(a: Extract<Action, { tex: string }>, typed = false): void {
  const t = textField();
  if (t) {
    // In Python heißt der natürliche Logarithmus log, in Rechenfeldern eindeutig ln.
    const own = t instanceof HTMLInputElement && a.tex.startsWith('\\ln') ? 'ln(' : a.text;
    const text = t.dataset.decimal && a.text === '.' ? numberFormat.value.decimal : own;
    // Zahlenfelder nehmen nur, was in eine Zahl gehört.
    if (!text || (t.dataset.only && !/^[\d.,/-]$/.test(text))) return say(tr('Diese Taste geht hier nicht'));
    edit(t, text);
    if (text === '()') t.setSelectionRange(t.selectionStart! - 1, t.selectionStart! - 1);
    return;
  }
  const f = getField();
  if (!f) return;
  f.focus();
  if (!typed) resetTyping();
  // Dehnbare Klammern gehören zusammen; bei einfachen hielte MathLive die nächste getippte ) für ihre.
  let tex = a.tex.replace('(#0)', '\\left(#0\\right)');
  // Mit leerem Feld geht es wie bei jedem Taschenrechner mit dem letzten Ergebnis weiter.
  if (capture.value?.(a.tex)) return;
  if (continues(f.value) && (fresh.value ? /^-$/ : /^$/).test(tex)) f.insert('\\mathrm{Ans}', { format: 'latex', selectionMode: 'after' });
  if (continues(f.value) && /^(\\cdot|\\div|\+|#@|!|\\%)/.test(tex)) f.insert('\\mathrm{Ans}', { format: 'latex', selectionMode: 'after' });
  // Steht die ganze Zahl schon da, fehlt nur noch der Bruch.
  if (tex.startsWith('#?\\!') && /\d$/.test(f.getValue(f.position - 1, f.position))) tex = tex.slice(2);
  // Beim Integral beginnt die Eingabe im Integranden, die Grenzen sind freiwillig.
  f.insert(local(tex), { format: 'latex', selectionMode: tex.includes('#') ? 'placeholder' : 'after', scrollIntoView: true });
}

/** Kommt die Bewegung im Feld gerade von der PC-Tastatur und nicht von uns? */
export const native = { value: true };

export const settled = () => new Promise<void>((done) => setTimeout(done, 20));

const MOVES = { left: 'moveToPreviousChar', right: 'moveToNextChar', up: 'moveUp', down: 'moveDown', back: 'deleteBackward', undo: 'undo', redo: 'redo' } as const;

/** Führt einen Bearbeitungsbefehl im aktiven Feld aus. false: das Feld kann damit nichts anfangen. */
export function editCommand(c: Command): boolean {
  const t = textField();
  if (t) {
    const s = t.selectionStart!;
    const e = t.selectionEnd!;
    if (c === 'left' || c === 'right') t.setSelectionRange(...(([p]) => [p!, p!] as [number, number])([Math.max(0, c === 'left' ? s - 1 : e + 1)]));
    else if (c === 'back') edit(t, '', s === e ? Math.max(0, s - 1) : s, e);
    else if (c === 'clear') edit(t, '', 0, t.value.length);
    else if (c === 'undo' || c === 'redo') document.execCommand(c);
    else if ((c === 'up' || c === 'down') && t instanceof HTMLTextAreaElement) moveLine(t, c === 'up' ? -1 : 1);
    else return false;
    return true;
  }
  const f = getField();
  if (!f) return false;
  if (c in MOVES) {
    f.focus();
    native.value = false;
    if (c === 'right') moveRight(f);
    else f.executeCommand(MOVES[c as keyof typeof MOVES]);
    native.value = true;
    return true;
  }
  return false;
}
