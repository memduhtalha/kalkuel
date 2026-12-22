import { expect, test } from 'vitest';
import type { Expr } from '../../src/core/ast';
import { evalFast } from '../../src/core/fast';
import { parse } from '../../src/core/parse';
import { findUnit, hasUnits, type Place, splitUnit, typedUnit, unitGroups, unitLatex, unitNames } from '../../src/core/quantity';
import { EN } from '../../src/i18n';

const S = String.raw;
const env = { vars: {}, ans: null };
const read = (latex: string): Expr => { const r = parse(latex); if (!r.ok) throw new Error(`${latex}: ${r.error.message}`); return r.value; };

test.each(unitGroups().flatMap((g) => g.units.map((u) => [`${g.id}.${u.id}`, unitLatex(u)] as const)))('%s ist als %s lesbar', (_id, latex) => {
  expect(hasUnits(read(S`5\,${latex}`)) || latex === S`\degree`).toBe(true);
  expect(read(S`5\,${latex}\to ${latex}`).t).toBe('to');
});
test('Zeichen sind eindeutig und Namen übersetzt', () => {
  const all = unitGroups().flatMap((g) => g.units.map(unitLatex));
  expect(all.filter((l, i) => all.indexOf(l) !== i)).toEqual([]);
  expect(unitGroups().flatMap((g) => [g.name, ...g.units.map((u) => u.name)]).filter((n) => !(n in EN))).toEqual([]);
  expect(unitNames().length).toBeGreaterThan(150);
});
test('Schreibweisen von MathLive', () => {
  expect(findUnit(S`\degree C`)?.n).toBe('°C');
  expect(findUnit(S`k\Omega`)?.n).toBe('kΩ');
  expect(findUnit('μm')?.n).toBe('µm');
  expect(findUnit('Ans')).toBeUndefined();
});

test.each<[string, Place, string[], string | null]>([
  // Direkt nach der Zahl nur Unverwechselbares
  ['km', 'tight', [], 'km'], ['cm', 'tight', [], 'cm'], ['kg', 'tight', [], 'kg'], ['min', 'tight', [], 'min'], ['kWh', 'tight', [], 'kWh'], ['GB', 'tight', [], 'GB'], ['Mbit', 'tight', [], 'Mbit'],
  ['m', 'tight', [], null], ['s', 'tight', [], null], ['a', 'tight', [], null], ['x', 'tight', [], null], ['A', 'tight', [], null], ['A', 'tight', ['A'], null],
  ['ab', 'tight', [], null], ['xy', 'tight', [], null], ['ms', 'tight', [], null], ['at', 'tight', [], null], ['st', 'tight', [], null], ['ft', 'tight', [], null],
  ['GB', 'tight', ['B'], null], ['mA', 'tight', ['A'], null], ['mA', 'tight', [], 'mA'], ['kWh', 'tight', ['W'], 'kWh'],
  // Mit Leertaste auch Kurzes, außer die Variable ist belegt
  ['m', 'space', [], 'm'], ['s', 'space', [], 's'], ['h', 'space', [], 'h'], ['A', 'space', [], 'A'], ['A', 'space', ['A'], null], ['V', 'space', ['A'], 'V'],
  ['ft', 'space', [], 'ft'], ['in', 'space', [], 'in'], ['ms', 'space', [], 'ms'], ['a', 'space', [], null], ['c', 'space', [], null], ['x', 'space', [], null], ['b', 'space', [], null],
  ['h', 'unit', [], 'h'], ['s', 'unit', [], 's'], ['x', 'unit', [], null],
  ['m', 'target', [], 'm'], ['A', 'target', [], null], ['N', 'target', [], null], ['kN', 'target', [], 'kN'], ['x', 'target', [], null],
])('getippt: %s (%s, belegt %j) → %s', (word, place, stored, name) => expect(typedUnit(word, place, stored)).toBe(name && S`\mathrm{${name}}`));

test('Vorschau und Graph geben Einheiten ab', () => {
  for (const l of [S`5\,\mathrm{km}`, S`5\,\mathrm{km}+300\,\mathrm{m}`, S`5\,\mathrm{km}\to\mathrm{m}`, S`\sqrt{16\,\mathrm{m}^{2}}`]) expect(evalFast(read(l), env, 'rad')).toBeNaN();
  expect(hasUnits({ t: 'var', n: 'B' }, { vars: { B: read(S`5\,\mathrm{km}`) }, ans: null })).toBe(true);
  expect(hasUnits(read('2A+x'), { vars: { A: { t: 'num', v: '1' } }, ans: null })).toBe(false);
});
test('Zahl und Einheit eines Ergebnisses', () => {
  expect(splitUnit(S`\frac{100}{3}\,\mathrm{m}/\mathrm{s}`)).toEqual({ number: S`\frac{100}{3}`, unit: S`\mathrm{m}/\mathrm{s}` });
  expect(splitUnit(S`45\,\degree`)).toEqual({ number: '45', unit: S`\degree` });
  expect(splitUnit('12')).toBeNull();
  expect(splitUnit(S`\int x\, dx`)).toBeNull();
});
