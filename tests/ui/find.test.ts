import { afterEach, describe, expect, test } from 'vitest';
import { EN, lang, t } from '../../src/i18n';
import { find, ITEMS, KIND } from '../../src/ui/find';

afterEach(() => { lang.value = 'de'; });
const key = (q: string) => { const x = find(q)[0]; return x && `${x.kind}:${x.id}`; };

describe('bester Treffer', () => {
  test.each([
    ['dreisatz', 'formula:rule3'], ['mwst', 'formula:vat'], ['Mehrwertsteuer', 'formula:vat'], ['prozent', 'fn:%'], ['rabatt', 'formula:discount'], ['zoll', 'unit:in'], ['wurzel', 'fn:√'], ['hoch', 'fn:power'], ['hoch 2', 'fn:square'],
    ['kelvin', 'unit:K'], ['gleichung lösen', 'area:solve'], ['gleichung', 'area:solve'], ['ableiten', 'fn:d/dx'], ['dunkel', 'setting:screen'], ['ton', 'setting:volume'], ['update', 'setting:about'], ['lizenzen', 'setting:about'], ['sprache', 'setting:lang'],
    ['bakelit', 'setting:theme'], ['bruch', 'fn:frac'], ['ggt', 'fn:ggT'], ['sinus', 'fn:sin'], ['pi', 'fn:π'], ['nCr', 'fn:nCr'], ['integral', 'fn:∫ dx'], ['primzahl', 'fn:istprim'], ['parabel zeichnen', 'area:graph'], ['umrechnen', 'area:units'],
    ['lichtgeschwindigkeit', 'constant:c'], ['erdbeschleunigung', 'constant:gn'], ['pythagoras', 'formula:pythagoras'], ['meilen', 'unit:mi'], ['km/h', 'unit:kmh'], ['temperatur', 'group:temperature'], ['verlauf', 'sheet:history'], ['speicher', 'sheet:vars'], ['variablen', 'sheet:vars'],
    ['bmi', 'formula:bmi'], ['mitternachtsformel', 'formula:quadratic'], ['mittelwert', 'area:stats'], ['hex', 'area:base'], ['bogenmaß', 'setting:angle'],
  ])('%s', (q, want) => expect(key(q)).toBe(want));
  test.each([['rule of three', 'formula:rule3'], ['square root', 'fn:√'], ['inch', 'unit:in'], ['dark', 'setting:screen'], ['solve equation', 'area:solve'], ['derivative', 'fn:d/dx'], ['speed of light', 'constant:c'], ['sales tax', 'formula:vat']])('auch auf Englisch: %s', (q, want) => expect(key(q)).toBe(want));
  test('Mb und MB sind verschieden', () => expect([key('Mb'), key('MB')]).toEqual(['unit:Mbit', 'unit:MB']));
});
describe('nachsichtig', () => {
  test.each([['WURZEL', 'fn:√'], ['Loesen', 'area:solve'], ['losen', 'area:solve'], ['kilowatstunde', 'unit:kWh'], ['driesatz', 'formula:rule3'], ['wurzl', 'fn:√'], ['pytagoras', 'formula:pythagoras'], ['proznet', 'fn:%'], ['wurzel ziehen', 'fn:√'], ['dreisatz rechnen', 'formula:rule3'], ['  zoll ', 'unit:in']])('%s', (q, want) => expect(key(q)).toBe(want));
  test('Unsinn findet nichts', () => expect(['qwxyz', '???', 'xqzvkw'].flatMap(find)).toEqual([]));
  test('schon ab dem Anfang des Worts', () => expect(['dreis', 'mws', 'wur', 'kelv', 'dunk'].map(key)).toEqual(['formula:rule3', 'formula:vat', 'fn:√', 'unit:K', 'setting:screen']));
});
describe('Liste', () => {
  test('leeres Feld: sieben häufige, jede nur einmal', () => { expect(find('').every(Boolean)).toBe(true); expect(new Set(find('  ')).size).toBe(7); });
  test('höchstens zwanzig Zeilen', () => { for (const q of ['e', 'a', 's', 'energie', 'k']) expect(find(q).length, q).toBeLessThanOrEqual(20); });
  test('jede Kennung ist eindeutig', () => expect(new Set(ITEMS.map((x) => `${x.kind}:${x.id}`)).size).toBe(ITEMS.length));
  test('jeder Eintrag findet sich über seinen eigenen Namen', () => {
    for (const x of ITEMS) expect(find(x.name).slice(0, 6), x.name).toContain(x);
  });
  test('alles ist übersetzt', () => {
    expect([...ITEMS.map((x) => x.name), ...Object.values(KIND)].filter((s) => /\p{L}{3}/u.test(s) && !(s in EN))).toEqual([]);
    lang.value = 'en';
    expect(ITEMS.filter((x) => /[äöüß]/i.test(t(x.name).replace('Kalkül', ''))).map((x) => x.name)).toEqual([]);
  });
});
