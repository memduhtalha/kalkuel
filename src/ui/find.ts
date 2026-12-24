import { CONSTANTS } from '../core/constants';
import { FORMULAS } from '../core/formulas';
import { GROUPS, plainWord } from '../core/units';
import { EN } from '../i18n';
import { AREAS } from './areas';
import { type Action, CATALOG, KEYS } from './keys';

/** Was die Suche findet und was rechts in der Zeile steht. */
export const KIND = { fn: 'Funktion', area: 'Bereich', sheet: 'Bereich', formula: 'Formel', unit: 'Einheit', group: 'Einheiten', constant: 'Konstante', setting: 'Einstellung' } as const;
export type Kind = keyof typeof KIND;
export interface Item {
  kind: Kind;
  id: string;
  name: string;
  /** Zeichen oder kurzer Zusatz hinter dem Namen. */
  sub?: string;
  /** Nur bei Funktionen: was eingefügt wird. */
  act?: Extract<Action, { tex: string }>;
}
/** Zeichen (Mb ist nicht MB), Alltagswörter, Namen, Suchwörter und was nur am Rand dazugehört. */
interface Entry { item: Item; signs: string[]; own: string[]; names: string[]; words: string[]; weak: string[] }

/** Alltagswörter, die in den Daten selbst nicht stehen. Bei Gleichstand gehen sie vor. */
const ALIAS: Record<string, string> = {
  'fn:√': 'wurzel, root', 'fn:%': 'prozent, percent', 'fn:∫ dx': 'integrieren, integrate, fläche unter der kurve', 'fn:d/dx': 'ableiten, differenzieren, derive, differentiate', 'fn:istprim': 'prime', 'fn:zufall': 'zufallszahl, würfeln, dice',
  'fn:faktor': 'primfaktorzerlegung', 'fn:vereinfachen': 'kürzen, zusammenfassen', 'fn:|x|': 'betragsstriche',
  'fn:power': 'hoch, potenz, hoch n, power', 'fn:square': 'hoch 2, hoch zwei, quadrieren, squared', 'fn:cube': 'hoch 3, cubed', 'fn:inverse': 'hoch minus 1', 'fn:frac': 'bruchstrich, brüche, geteilt', 'fn:mixed': 'gemischter bruch',
  'fn:ten': '10 hoch x', 'fn:exp': 'e funktion, exponentialfunktion', 'fn:sci': 'wissenschaftliche schreibweise, scientific notation',
  'area:calc': 'taschenrechner, start, home', 'area:solve': 'gleichung, gleichung lösen, gleichungssystem, nach x auflösen, nullstellen, unbekannte, equation, solve equation', 'area:graph': 'zeichnen, plotten, funktion zeichnen, parabel zeichnen, kurve, diagramm, plot, draw',
  'area:table': 'wertetafel', 'area:stats': 'mittelwert, durchschnitt, median, standardabweichung, varianz, normalverteilung, binomialverteilung, wahrscheinlichkeit, average, mean, probability', 'area:units': 'umrechnen, einheit umrechnen, umrechner, convert, converter',
  'area:formulas': 'formel, formelsammlung', 'area:matrix': 'matrizen', 'area:base': 'hexadezimal, dualzahl, oktal, binary, programmierer', 'area:python': 'programmieren, code, skript',
  'sheet:history': 'letzte rechnungen, frühere rechnungen', 'sheet:vars': 'variablen, variable, merken, m+, variables', 'sheet:help': 'anleitung, tastenkürzel, bedienung, shortcuts, manual',
  'constant:c': 'lichtgeschwindigkeit, speed of light', 'constant:gn': 'erdbeschleunigung, gravity', 'formula:vat': 'mwst, mehrwertsteuer, ust', 'formula:percent': 'prozentwert, prozentsatz, grundwert',
  'unit:mi': 'meilen', 'unit:kmh': 'stundenkilometer', 'unit:kg': 'kilo', 'unit:degC': 'celsius', 'unit:degF': 'fahrenheit',
};
/** Kurze Namen, wo der Katalog einen Satz hat. */
const SHORT: Record<string, string> = { '%': 'Prozent', 'ⁿ√': 'n-te Wurzel', '°': 'Gradzeichen', '∫ dx': 'Integral', nCr: 'n über k', sgn: 'Vorzeichen', istprim: 'Primzahl' };
/** Tasten, die im Katalog fehlen. */
const MORE: [id: string, key: string, sub: string, second?: true][] = [
  ['power', 'power', 'xⁿ'], ['square', 'square', 'x²'], ['cube', 'square', 'x³', true], ['inverse', 'power', 'x⁻¹', true], ['frac', 'frac', 'a/b'], ['mixed', 'frac', '1 ½', true], ['ten', 'log', '10ˣ', true], ['exp', 'ln', 'eˣ', true], ['sci', 'exp', '×10ˣ'],
];
/** Der Name ist der aus den Einstellungen; über ihn findet `Search` dort die Zeile. */
const SETTINGS: [id: string, name: string, words: string][] = [
  ['lang', 'Sprache', 'language, deutsch, englisch, english, german'], ['angle', 'Winkel', 'winkelmaß, bogenmaß, rad, deg, degrees, radians'], ['volume', 'Lautstärke', 'ton, töne, leise, laut, stumm, mute'], ['sound', 'Klang', 'tastenton, tastengeräusch, key sound'],
  ['form', 'Ergebnis', 'bruch oder dezimal, dezimalzahl, exakt, decimal'], ['decimal', 'Dezimalzeichen', 'komma, punkt, decimal point'], ['group', 'Tausender trennen', 'tausenderpunkt, thousands separator'], ['format', 'Darstellung', 'nachkommastellen, fix, sci, eng, decimal places'],
  ['screen', 'Anzeige', 'dunkel, hell, dunkelmodus, nachtmodus, nacht, tag, dark, dark mode, light, night'], ['theme', 'Gehäuse', 'design, farbe, material, graphit, bakelit, seladon, leinen, color, theme'], ['top', 'Immer im Vordergrund', 'fenster oben halten, always on top'],
  ['save', 'Sicherung speichern', 'backup, exportieren, export'], ['load', 'Sicherung laden', 'backup laden, wiederherstellen, import, restore'], ['reset', 'Alles zurücksetzen', 'werkseinstellungen, reset'], ['about', 'Über Kalkül', 'update, updates, aktualisieren, neue version, version, github, open source, lizenzen, licenses'],
];

/** ä, ae und a gelten als gleich, Groß- und Kleinschreibung auch. */
const fold = (s: string) => plainWord(s).replace(/([aou])e/g, '$1').replace(/[-–]/g, ' ');
const both = (...list: string[]) => list.flatMap((s) => [s, EN[s] ?? '']).filter(Boolean);
const list = (s: string) => s.split(', ').filter(Boolean);
const entry = (item: Item, words: string[] = [], signs: string[] = [], weak: string[] = []): Entry =>
  ({ item, signs, own: list(ALIAS[`${item.kind}:${item.id}`] ?? '').map(fold), names: both(item.name).map(fold), words: words.map(fold), weak: weak.map(fold) });

const SHEETS = [['history', 'Verlauf'], ['vars', 'Speicher'], ['help', 'Hilfe']] as const;
/** Bei Gleichstand gilt diese Reihenfolge. */
const INDEX: Entry[] = [
  ...AREAS.map((a) => entry({ kind: 'area', id: a.id, name: a.name, sub: a.hint }, both(a.hint))),
  ...SHEETS.map(([id, name]) => entry({ kind: 'sheet', id, name })),
  ...SETTINGS.map(([id, name, words]) => entry({ kind: 'setting', id, name }, list(words))),
  ...MORE.map(([id, key, sub, second]) => { const k = KEYS.get(key)!; const { name, act } = second ? k.second! : k; return entry({ kind: 'fn', id, name, sub, act: act as Item['act'] }); }),
  ...CATALOG.map((f) => entry({ kind: 'fn', id: f.name, name: SHORT[f.name] ?? f.hint, sub: f.name, act: f.act as Item['act'] }, [...both(f.name, f.hint), ...f.words.split(' ')], both(f.name))),
  ...FORMULAS.map((f) => entry({ kind: 'formula', id: f.id, name: f.name }, list(f.words), [], both(...f.quantities.map((q) => q.name)))),
  ...GROUPS.map((g) => entry({ kind: 'group', id: g.id, name: g.name })),
  ...GROUPS.flatMap((g) => g.units.map((u) => entry({ kind: 'unit', id: u.id, name: u.name, sub: u.symbol }, [u.symbol, ...list(u.words)], [...both(u.symbol), ...list(u.words).filter((w) => /[A-Z]/.test(w))]))),
  ...CONSTANTS.map((c) => entry({ kind: 'constant', id: c.id, name: c.name }, list(c.words), list(c.words).slice(0, 1))),
];
export const ITEMS: Item[] = INDEX.map((e) => e.item);
const COMMON = ['fn:%', 'fn:√', 'fn:power', 'formula:rule3', 'formula:vat', 'area:units', 'area:solve'].map((k) => ITEMS.find((x) => `${x.kind}:${x.id}` === k)!);
const MOST = 20;

/** Tippfehler zwischen zwei Wörtern; vertauschte Nachbarn zählen einmal. */
function typos(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[a.length]![b.length]!;
}
/** Ohne Mehrzahlendung: Meilen, Gleichungen, miles. */
const singular = (q: string) => (q.length > 4 ? ['e', 'n', 'en', 's', 'er'].filter((end) => q.endsWith(end)).map((end) => q.slice(0, -end.length)) : []);

type Fit = (term: string) => number;
/** Wie gut ein Begriff zum Suchwort passt, 0 am besten, Infinity gar nicht. */
function fits(q: string): Fit {
  const forms = singular(q);
  return (term) => {
    if (term === q) return 0;
    if (forms.includes(term)) return 0.3;
    const longer = Math.min(0.4, (term.length - q.length) / 60);
    if (term.startsWith(q)) return 1 + longer;
    if (term.includes(` ${q}`)) return 2 + longer;
    return q.length > 3 && term.includes(q) ? 3 + longer : Infinity;
  };
}
const best = (e: Entry, how: Fit) => Math.min(...e.own.map((w) => how(w) - 0.05), ...e.names.map(how), ...e.words.map((w) => how(w) + 0.1), ...e.weak.map((w) => how(w) + 4));

function direct(raw: string, q: string): (e: Entry) => number {
  const whole = fits(q);
  const parts = q.split(' ').map(fits);
  return (e) => {
    if (e.signs.includes(raw)) return -1;
    const v = best(e, whole);
    return v < Infinity || parts.length < 2 ? v : Math.max(...parts.map((p) => best(e, p))) + 2;
  };
}
/** Mit Tippfehlern, auch mitten im Wort: Man ist ja noch nicht fertig. */
function blurred(q: string): (e: Entry) => number {
  const most = q.length > 7 ? 2 : q.length > 3 ? 1 : 0;
  const near = (w: string) => { const d = Math.min(typos(q, w), w.length > q.length && q.length > 4 ? typos(q, w.slice(0, q.length)) + 0.4 : Infinity); return w.length > 2 && d < most + 0.5 ? d : Infinity; };
  return (e) => (most ? best(e, (term) => Math.min(near(term), ...term.split(' ').map((w) => near(w) + 0.6))) : Infinity);
}
const FILLER = /^(ziehen|rechnen|berechnen|ausrechnen|calculate|compute|how|wie|und|and|the|der|die|das|ein|eine|einen)$/;
/** „Wurzel ziehen“: Ein Wort, das nicht passt, stört nicht. */
function loose(q: string): (e: Entry) => number {
  const parts = q.split(' ').filter((p) => p.length > 2 && !FILLER.test(p)).map(fits);
  return (e) => (q.includes(' ') ? Math.min(Infinity, ...parts.map((p) => best(e, p))) : Infinity);
}

/** Beste Treffer zuerst. Nur wenn gar nichts passt, zählen Tippfehler und einzelne Wörter. */
export function find(query: string): Item[] {
  const raw = query.trim();
  const q = fold(raw);
  if (!raw) return COMMON;
  for (const test of [direct(raw, q), blurred(q), loose(q)]) {
    const hits = INDEX.map((e) => ({ item: e.item, score: test(e) })).filter((h) => h.score < Infinity).sort((a, b) => a.score - b.score);
    if (hits.length) return hits.slice(0, MOST).map((h) => h.item);
  }
  return [];
}
