import type { KeyKind } from './sound';

export type Command =
  | 'second' | 'left' | 'right' | 'up' | 'down' | 'ok' | 'back' | 'clear' | 'undo' | 'redo' | 'equals' | 'decimalEquals'
  | 'decimal' | 'angle' | 'menu' | 'home' | 'off' | 'history' | 'copy' | 'vars' | 'store' | 'search' | 'help' | 'settings';
/** Entweder ein Befehl oder etwas zum Einfügen: `tex` im Formelfeld, `text` in Textfeldern. */
export type Action = { cmd: Command; repeat?: boolean } | { tex: string; text: string };
export interface Key {
  id: string;
  label: string; // HTML, nur aus dieser Datei
  name: string;
  act: Action;
  second?: { label: string; name: string; act: Action };
  look?: 'n' | 'o' | 'eq' | 'two' | 'sys';
}

const cmd = (c: Command, repeat = false): Action => ({ cmd: c, repeat });
const put = (tex: string, text = tex): Action => ({ tex, text });
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const key = (id: string, label: string, name: string, act: Action, look?: Key['look'], second?: Key['second']): Key => ({ id, label, name, act, look, second });
const sec = (label: string, name: string, act: Action) => ({ label, name, act });

export const ICON = {
  home: svg('M4 11.500 12 5l8 6.500M6.500 10v9h11v-9'),
  back: svg('M9 5h11v14H9l-6-7zM12 9.500l5 5M17 9.500l-5 5'),
  undo: svg('M8 5 4 9l4 4M4.500 9H14a5.500 5.500 0 0 1 0 11h-3'),
  up: svg('M6 14.500 12 8.500l6 6'), down: svg('M6 9.500l6 6 6-6'), left: svg('M14.500 6l-6 6 6 6'), right: svg('M9.500 6l6 6-6 6'),
  full: svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'),
  gear: svg('M4 7h9M17 7h3M4 17h3M11 17h9M15 4.800v4.400M9 14.800v4.400'),
  min: svg('M6 12.500h12'), close: svg('M7 7l10 10M17 7 7 17'), copy: svg('M9 9h10v11H9zM15 9V4H5v11h4'), trash: svg('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13'),
};
const FRAC = svg('M7.500 3h9v6h-9zM4 12h16M7.500 15h9v6h-9z');
const MIXED = svg('M2 8.500h6v7H2zM13.500 3h7v5.500h-7zM11 12h12M13.500 15.500h7V21h-7z');

export const NAV: Key[] = [
  key('second', '2nd', 'Zweitbelegung', cmd('second'), 'two'),
  key('menu', 'Menü', 'Menü', cmd('menu'), 'sys', sec('Einstell.', 'Einstellungen', cmd('settings'))),
  key('home', ICON.home, 'Zum Rechnen', cmd('home'), 'sys', sec('Verlauf', 'Verlauf', cmd('history'))),
  key('search', 'Suche', 'Funktion suchen', cmd('search'), 'sys', sec('Hilfe', 'Hilfe', cmd('help'))),
  key('x', '<em>x</em>', 'x', put('x'), undefined, sec('<em>y</em>', 'y', put('y'))),
  key('int', '<span class="big">∫</span>', 'Integral', put('\\int_{#?}^{#?}#0\\,\\mathrm{d}x', ''), undefined, sec('Σ', 'Summe', put('\\sum_{k=#?}^{#?}(#0)', 'sum('))),
  key('diff', '<span class="fr"><u>d</u><u>dx</u></span>', 'Ableitung', put('\\frac{\\mathrm{d}}{\\mathrm{d}x}(#0)', ''), undefined, sec('lim', 'Grenzwert', put('\\lim_{x\\to #?}(#0)', ''))),
  key('decimal', '½ ⇄ 0,5', 'Exakt oder dezimal', cmd('decimal'), undefined, sec('Rad/Grad', 'Winkel in Rad oder Grad', cmd('angle'))),
];
export const PAD: Key[] = [
  key('up', ICON.up, 'Hoch', cmd('up', true)), key('left', ICON.left, 'Links', cmd('left', true)),
  key('right', ICON.right, 'Rechts', cmd('right', true)), key('down', ICON.down, 'Runter', cmd('down', true)),
  key('ok', 'OK', 'Nächstes Feld', cmd('ok')),
];
const trig = (n: string) => key(n, n, n, put(`\\${n}(#0)`, `${n}(`), undefined, sec(`${n}<sup>−1</sup>`, `Umkehrfunktion von ${n}`, put(`\\arc${n}(#0)`, `a${n}(`)));
export const MATH: Key[] = [
  key('root', '√', 'Quadratwurzel', put('\\sqrt{#0}', 'sqrt('), undefined, sec('<sup>n</sup>√', 'n-te Wurzel', put('\\sqrt[#?]{#0}', '**(1/'))),
  key('square', 'x<sup>2</sup>', 'Quadrat', put('#@^{2}', '**2'), undefined, sec('x<sup>3</sup>', 'Hoch drei', put('#@^{3}', '**3'))),
  key('power', 'x<sup>n</sup>', 'Hochzahl', put('#@^{#?}', '**'), undefined, sec('x<sup>−1</sup>', 'Kehrwert', put('#@^{-1}', '**-1'))),
  key('log', 'log', 'Logarithmus', put('\\log(#0)', 'log10('), undefined, sec('10<sup>x</sup>', 'Zehnerpotenz', put('10^{#0}', '10**'))),
  key('ln', 'ln', 'Natürlicher Logarithmus', put('\\ln(#0)', 'log('), undefined, sec('e<sup>x</sup>', 'e hoch', put('\\exponentialE^{#0}', 'exp('))),
  key('frac', FRAC, 'Bruch', put('\\frac{#@}{#?}', '/'), undefined, sec(MIXED, 'Gemischte Zahl', put('#?\\!\\frac{#?}{#?}', ''))),
  trig('sin'), trig('cos'), trig('tan'),
  key('pi', 'π', 'Pi', put('\\pi ', 'pi'), undefined, sec('e', 'Eulersche Zahl', put('\\exponentialE ', 'e'))),
  key('paren', '( )', 'Klammern', put('(#0)', '()'), undefined, sec('|x|', 'Betrag', put('\\left|#0\\right|', 'abs('))),
  key('percent', '%', 'Prozent', put('\\%', '%'), undefined, sec('n!', 'Fakultät', put('!', 'factorial('))),
];
const digit = (d: string, second?: Key['second']) => key(d, d, d, put(d), 'n', second);
const op = (id: string, label: string, name: string, act: Action, second?: Key['second']) => key(id, label, name, act, 'o', second);
export const PADS: Key[][] = [
  [digit('7'), digit('8'), digit('9'), op('back', ICON.back, 'Löschen', cmd('back', true), sec(ICON.undo, 'Rückgängig', cmd('undo', true))), op('clear', 'AC', 'Alles löschen', cmd('clear'), sec('Aus', 'Ausschalten', cmd('off')))],
  [digit('4'), digit('5'), digit('6'), op('times', '×', 'Mal', put('\\cdot ', '*')), op('divide', '÷', 'Geteilt', put('\\div ', '/'))],
  [digit('1'), digit('2'), digit('3'), op('plus', '+', 'Plus', put('+')), op('minus', '−', 'Minus', put('-'))],
  [
    digit('0', sec('<em>i</em>', 'Imaginäre Einheit', put('\\imaginaryI ', '1j'))),
    key(',', ',', 'Komma', put(',', '.'), 'n', sec(';', 'Semikolon', put(';', ', '))),
    op('exp', '×10<sup>x</sup>', 'Mal zehn hoch', put('\\cdot10^{#?}', 'e'), sec('Sichern', 'In Variable speichern', cmd('store'))),
    op('ans', 'Ans', 'Letztes Ergebnis', put('\\mathrm{Ans}', ''), sec('Var', 'Variablen', cmd('vars'))),
    key('equals', '=', 'Ausrechnen', cmd('equals'), 'eq', sec('≈', 'Als Dezimalzahl ausrechnen', cmd('decimalEquals'))),
  ],
];
export const KEYS = new Map([...NAV, ...PAD, ...MATH, ...PADS.flat()].map((k) => [k.id, k]));
export const soundKind = (k: Key | undefined): KeyKind => (k?.look === 'eq' ? 'large' : k?.look === 'n' || k?.look === 'o' ? 'number' : 'small');

/** Buchstabenebene: 2nd zweimal drücken, dann tragen die Tasten diese Zeichen. */
export const LETTERS: Record<string, string> = {
  x: '"', int: '=',
  ...Object.fromEntries([...MATH.map((k) => k.id), '7', '8', '9', '4', '5', '6', 'times', 'divide', '1', '2', '3', 'plus', 'minus', '0'].map((id, i) => [id, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i]!])),
  ',': '␣', exp: '_', ans: '⇧',
};

/** Welche Taste des Rechners sich bei einer Taste der PC-Tastatur mitbewegt. */
const PC: Record<string, string> = {
  '*': 'times', '/': 'frac', ':': 'divide', '.': ',', '+': 'plus', '-': 'minus', '=': 'equals', Enter: 'equals', Backspace: 'back', Delete: 'back',
  Escape: 'clear', '^': 'power', Dead: 'power', '(': 'paren', ')': 'paren', '!': 'fact', '%': 'percent', x: 'x',
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Tab: 'ok',
};
export const keyForPc = (k: string): string | undefined => PC[k] ?? (/^[0-9,]$/.test(k) ? k : undefined);

/** Gruppen des Katalogs, gleichzeitig seine Funktionstasten. */
export const FN_GROUPS = ['Grund', 'Algebra', 'Analysis', 'Zahlen', 'Winkel', 'Komplex'] as const;
export interface Fn { name: string; hint: string; words: string; act: Action; group: (typeof FN_GROUPS)[number] }
const GROUP: Record<string, Fn['group']> = Object.fromEntries((Object.entries({
  Algebra: 'vereinfachen ausmult faktor ln log log₂ logₐ Σ Π nCr nPr n!', Analysis: '∫dx d/dx d²/dx² lim ∞', Zahlen: 'ggT kgV mod runden ganz abrunden aufrunden sgn min max zufall istprim',
  Winkel: '° sin cos tan sin⁻¹ cos⁻¹ tan⁻¹ cot sec csc sinh cosh tanh arsinh arcosh artanh', Komplex: 'i Re Im Arg konj',
}) as [Fn['group'], string][]).flatMap(([g, names]) => names.split(' ').map((n) => [n, g])));
const fn = (name: string, hint: string, words: string, tex: string): Fn => ({ name, hint, words, act: put(tex, `${name}(`), group: GROUP[name.replace(' ', '')] ?? 'Grund' });
const call = (n: string, args = '(#0)') => `\\operatorname{${n}}${args}`;
/** Alles, was die Suche findet. */
export const CATALOG: Fn[] = [
  fn('√', 'Quadratwurzel', 'wurzel sqrt', '\\sqrt{#0}'),
  fn('ⁿ√', 'n-te Wurzel, dritte Wurzel', 'wurzel kubik', '\\sqrt[#?]{#0}'),
  fn('|x|', 'Betrag', 'abs absolut', '\\left|#0\\right|'),
  fn('π', 'Kreiszahl Pi', 'pi kreis', '\\pi '),
  fn('e', 'Eulersche Zahl', 'euler', '\\exponentialE '),
  fn('i', 'Imaginäre Einheit', 'komplex imaginär', '\\imaginaryI '),
  fn('n!', 'Fakultät', 'factorial', '!'),
  fn('%', 'Prozent, 200+19% rechnet vom Wert davor', 'percent mehrwertsteuer rabatt', '\\%'),
  fn('°', 'Gradzeichen, gilt in jeder Winkeleinstellung', 'degree grad winkel', '\\degree '),
  fn('sin', 'Sinus', 'winkel trigonometrie', '\\sin(#0)'),
  fn('cos', 'Kosinus', 'cosinus winkel trigonometrie', '\\cos(#0)'),
  fn('tan', 'Tangens', 'winkel trigonometrie', '\\tan(#0)'),
  fn('sin⁻¹', 'Arkussinus', 'umkehr asin arcsin winkel', '\\arcsin(#0)'),
  fn('cos⁻¹', 'Arkuskosinus', 'umkehr acos arccos winkel', '\\arccos(#0)'),
  fn('tan⁻¹', 'Arkustangens', 'umkehr atan arctan winkel', '\\arctan(#0)'),
  fn('ln', 'Natürlicher Logarithmus', 'log', '\\ln(#0)'),
  fn('log', 'Logarithmus zur Basis 10', 'zehner', '\\log(#0)'),
  fn('vereinfachen', 'Term kürzer schreiben', 'simplify kürzen', call('vereinfachen')),
  fn('ausmult', 'Klammern ausmultiplizieren', 'expand ausmultiplizieren', call('ausmult')),
  fn('faktor', 'In Faktoren zerlegen', 'factor faktorisieren primfaktor', call('faktor')),
  fn('∫ dx', 'Integral, Grenzen dürfen leer bleiben', 'integral stammfunktion aufleiten fläche', '\\int_{#?}^{#?}#0\\,\\mathrm{d}x'),
  fn('d/dx', 'Ableitung', 'ableiten differenzieren steigung', '\\frac{\\mathrm{d}}{\\mathrm{d}x}(#0)'),
  fn('d²/dx²', 'Zweite Ableitung', 'ableiten krümmung', '\\frac{\\mathrm{d}^2}{\\mathrm{d}x^2}(#0)'),
  fn('lim', 'Grenzwert', 'limes', '\\lim_{x\\to #?}(#0)'),
  fn('Σ', 'Summe', 'summe reihe sigma', '\\sum_{k=#?}^{#?}(#0)'),
  fn('Π', 'Produkt', 'produkt pi', '\\prod_{k=#?}^{#?}(#0)'),
  fn('ggT', 'Größter gemeinsamer Teiler', 'gcd teiler', call('ggT', '(#?;#?)')),
  fn('kgV', 'Kleinstes gemeinsames Vielfaches', 'lcm vielfaches', call('kgV', '(#?;#?)')),
  fn('mod', 'Rest der Division', 'modulo rest', call('mod', '(#?;#?)')),
  fn('nCr', 'n über k, Kombinationen', 'binomial kombination', call('nCr', '(#?;#?)')),
  fn('nPr', 'Variationen ohne Wiederholung', 'permutation variation', call('nPr', '(#?;#?)')),
  fn('log₂', 'Logarithmus zur Basis 2', 'logarithmus zwei bit', '\\log_{2}(#0)'),
  fn('logₐ', 'Logarithmus zu eigener Basis', 'logarithmus basis', '\\log_{#?}(#0)'),
  fn('runden', 'Runden auf n Stellen', 'round kaufmännisch', call('runden', '(#?;#?)')),
  fn('ganz', 'Nachkommastellen abschneiden', 'int trunc ganzzahl', call('ganz')),
  fn('sinh', 'Sinus hyperbolicus', 'hyperbel', '\\sinh(#0)'),
  fn('cosh', 'Kosinus hyperbolicus', 'hyperbel', '\\cosh(#0)'),
  fn('tanh', 'Tangens hyperbolicus', 'hyperbel', '\\tanh(#0)'),
  fn('arsinh', 'Umkehrfunktion von sinh', 'asinh hyperbel', call('arsinh')),
  fn('arcosh', 'Umkehrfunktion von cosh', 'acosh hyperbel', call('arcosh')),
  fn('artanh', 'Umkehrfunktion von tanh', 'atanh hyperbel', call('artanh')),
  fn('cot', 'Kotangens', 'winkel trigonometrie', '\\cot(#0)'),
  fn('sec', 'Sekans', 'winkel trigonometrie', '\\sec(#0)'),
  fn('csc', 'Kosekans', 'winkel trigonometrie', '\\csc(#0)'),
  fn('abrunden', 'Nächste kleinere ganze Zahl', 'floor gauß', call('abrunden')),
  fn('aufrunden', 'Nächste größere ganze Zahl', 'ceil', call('aufrunden')),
  fn('sgn', 'Vorzeichen: −1, 0 oder 1', 'signum sign', call('sgn')),
  fn('min', 'Kleinster Wert', 'minimum', call('min', '(#?;#?)')),
  fn('max', 'Größter Wert', 'maximum', call('max', '(#?;#?)')),
  fn('zufall', 'Ganze Zufallszahl von a bis b', 'random würfel', call('zufall', '(#?;#?)')),
  fn('istprim', '1, wenn die Zahl eine Primzahl ist, sonst 0', 'prime primzahl', call('istprim')),
  fn('Re', 'Realteil', 'komplex', call('Re')),
  fn('Im', 'Imaginärteil', 'komplex', call('Im')),
  fn('Arg', 'Winkel einer komplexen Zahl', 'komplex argument phase', call('Arg')),
  fn('konj', 'Konjugiert komplexe Zahl', 'komplex konjugiert', call('konj')),
  fn('∞', 'Unendlich', 'unendlich infinity', '\\infty '),
];

/** Auf welcher Taste ein Eintrag der Suche liegt; `alt`: über 2nd. Damit zeigt die Suche, wo man ihn findet. */
export function keyFor(a: Action): { id: string; alt: boolean } | null {
  if (!('tex' in a)) return null;
  const same = (b?: Action) => !!b && 'tex' in b && b.tex.trim() === a.tex.trim();
  for (const k of KEYS.values()) {
    if (same(k.act)) return { id: k.id, alt: false };
    if (same(k.second?.act)) return { id: k.id, alt: true };
  }
  return null;
}
