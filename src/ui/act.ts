import { engine, busy, mode, power, second, sheet, abc, hexKeys, shift, angle, say, big } from './state';
import { AREAS, type Mode } from './areas';
import { type Action, type Command, type Key, LETTERS } from './keys';
import { activate, active, type Dir, moveFocus } from './nav';
import { more, softKeys } from './soft';
import { nextPlaceholder } from './field';
import { continues, editCommand, getField, handler, insert, textField, write } from './target';
import { t } from '../i18n';

const DIRS = new Set<string>(['left', 'right', 'up', 'down']);
/** Ruft den Befehl des offenen Bilds auf. false: es gibt keinen, oder er überlässt die Taste anderen. */
const run = (c: Command, from = 0): boolean => { const h = handler(c, from); return !!h && h() !== false; };

export function openMode(m: Mode): void {
  sheet.value = null;
  second.value = abc.value = false;
  mode.value = m;
}

/** Bringt etwas ins Rechenfeld und zeigt es dort. */
export function toCalc(tex: string): void {
  inCalc(() => insert({ tex, text: '' }));
}
/** Öffnet das Rechnen und wartet, bis sein Feld da ist; bis dahin gilt noch das Feld des alten Bereichs. */
export function inCalc(go: () => void): void {
  const old = mode.value === 'calc' ? null : getField();
  openMode('calc');
  let left = 60;
  const wait = () => {
    const f = getField();
    if (f && f !== old) { f.focus(); go(); } else if (left-- > 0) requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}

/** Steht der Cursor am Rand oder ist alles markiert, geht es zum nächsten Feld statt zum nächsten Zeichen. */
function caretStays(f: HTMLInputElement, dir: Dir): boolean {
  const [s, e, n] = [f.selectionStart!, f.selectionEnd!, f.value.length];
  if (n === 0 || (s === 0 && e === n)) return false;
  return dir === 'left' ? s > 0 || e > s : dir === 'right' && (e < n || e > s);
}

/** Eine Richtung vom Steuerkreuz: erst im Feld, dann im Bereich, dann zum nächsten Halt. */
export function arrow(dir: Dir): void {
  const text = textField();
  if (text instanceof HTMLTextAreaElement) return void editCommand(dir);
  if (run(dir, 1)) return;
  if (text) {
    if (caretStays(text, dir)) return void editCommand(dir);
  } else if (!sheet.value) {
    const at = active();
    const f = getField();
    if (f && (!at || at === f)) {
      const before = JSON.stringify(f.selection);
      editCommand(dir);
      if (JSON.stringify(f.selection) !== before) return;
    }
  }
  leave(dir);
}
/** Der Cursor verlässt ein Feld in dieser Richtung. */
export function leave(dir: Dir): void {
  if (!run(dir)) moveFocus(dir);
}

function ok(): void {
  const text = textField();
  if (text instanceof HTMLTextAreaElement) return write(`\n${/^[ ]*/.exec(text.value.slice(0, text.selectionStart!).split('\n').at(-1)!)![0]}${/:\s*$/.test(text.value.slice(0, text.selectionStart!)) ? '    ' : ''}`);
  if (run('ok') || activate()) return;
  const f = getField();
  if (sheet.value || !f || text || !nextPlaceholder(f)) run('equals');
}

export function perform(a: Action): void {
  // Die Liste hinter „Mehr“ fängt nur ab, womit man in ihr wählt; alles andere schließt sie und wirkt normal.
  if (more.value !== null) {
    if ('cmd' in a && handler(a.cmd, 20)) return void run(a.cmd, 20);
    more.value = null;
  }
  const open = sheet.value;
  if (!('cmd' in a)) {
    if (open && textField()) return insert(a);
    const n = '1234567890,'.indexOf(a.tex);
    if (open === 'menu' && n >= 0) { if (AREAS[n]) openMode(AREAS[n].id); return; }
    sheet.value = null;
    return insert(a);
  }
  const c = a.cmd;
  if (DIRS.has(c)) return arrow(c as Dir);
  switch (c) {
    case 'second': return;
    case 'menu': case 'history': case 'vars': case 'search': case 'help': case 'settings': sheet.value = open === c ? null : c; return;
    case 'home': return openMode('calc');
    case 'off': power.value = 'closing'; return;
    case 'angle': angle.value = angle.value === 'rad' ? 'deg' : 'rad'; return;
    case 'copy': run('copy'); return;
    case 'ok': return ok();
    case 'equals': if (!run('equals')) activate(); return;
    case 'store': {
      sheet.value = null;
      const f = getField();
      if (f && continues(f.value)) insert({ tex: '\\mathrm{Ans}', text: '' });
      insert({ tex: '\\to ', text: '' });
      // Jetzt fehlt nur noch der Buchstabe.
      abc.value = true;
      return;
    }
  }
  if (open) {
    if (c === 'clear' || c === 'back') {
      const text = textField();
      if (text?.value) return void editCommand(c);
      if (!run(c)) sheet.value = null;
    }
    return;
  }
  if (c === 'clear' && busy.value) return engine.cancel();
  // Im Programmtext und in Zahlenfeldern geht ⌫ zuerst an das Feld.
  if (!(textField() && c === 'back') && run(c)) return;
  if (!editCommand(c)) { if (!sheet.value) say(t('Diese Taste geht hier nicht')); return; }
  if (c === 'clear' && textField() instanceof HTMLTextAreaElement) say(t('Gelöscht, ↶ holt es zurück'));
}

/** Im Hex-Feld tragen die sechs Tasten x bis tan ohne Umschalten A bis F. */
export const letterOn = (id: string): string | undefined => (abc.value || (hexKeys.value && 'ABCDEF'.includes(LETTERS[id] ?? '-')) ? LETTERS[id] : undefined);

/** Schreibt einen Buchstaben: in Formeln groß (Variablen), in Text klein; ⇧ dreht das für einen Buchstaben um. */
function letter(l: string): void {
  if (l === '⇧') { shift.value = !shift.value; return; }
  const text = textField();
  if (!text && sheet.value) return;
  const upper = (!text || text.dataset.only === 'hex') !== shift.value;
  shift.value = false;
  const char = l === '␣' ? ' ' : upper ? l : l.toLowerCase();
  if (text) return text.dataset.only === 'number' ? say(t('Hier passen nur Zahlen')) : write(char);
  if (char === ' ') return;
  insert({ tex: char, text: char });
  // In Formeln braucht man selten mehr als einen; nach dem Pfeil ist die Rechnung damit fertig.
  abc.value = false;
  if (/\\to\s*[A-Z]$/.test(getField()?.value ?? '')) run('equals');
}

export function press(k: Key, alt: boolean): void {
  // 2nd einmal: gelbe Ebene. Zweimal: Buchstaben, bis 2nd wieder gedrückt wird.
  if (k.id === 'second') {
    if (abc.value) abc.value = false;
    else if (second.value) [second.value, abc.value] = [false, true];
    else second.value = true;
    return;
  }
  const l = letterOn(k.id);
  if (l && !alt) return letter(l);
  second.value = false;
  perform(alt && k.second ? k.second.act : k.act);
}

export function pressSoft(i: number): void {
  if (i === 3 && softKeys.value.rest.length) { more.value = more.value === null ? 0 : null; return; }
  more.value = null;
  softKeys.value.row[i]?.act();
}
export const toggleBig = () => (big.value = !big.value);
