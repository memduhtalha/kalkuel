import { beforeEach, expect, test, vi } from 'vitest';

vi.stubGlobal('Worker', class { postMessage() {} });
vi.stubGlobal('window', { setTimeout: () => 0 });
vi.stubGlobal('addEventListener', () => {});
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
vi.mock('mathlive', () => ({ MathfieldElement: class {}, convertLatexToMarkup: String }));
const { active, choose, current, openGroup, openUnit, swap, turn } = await import('../../src/ui/screens/Units');
const { GROUPS, groupOf, unit } = await import('../../src/core/units');
const pair = () => { const { from, to } = current(); return [from.id, to.id]; };

/** Vor jeder Wahl, also so, wie es ein neuer Nutzer sieht. */
const factory = Object.fromEntries(GROUPS.map((g) => { openGroup(g.id); return [g.id, pair()]; }));
test('ab Werk cm → m, in jeder Größe zwei verschiedene Einheiten der Größe', () => {
  expect(factory.length).toEqual(['cm', 'm']);
  for (const g of GROUPS) { expect(new Set(factory[g.id]).size, g.id).toBe(2); expect(factory[g.id]!.map((id) => groupOf(id)?.id)).toEqual([g.id, g.id]); }
});
beforeEach(() => { choose(unit('mi')!, 'from'); choose(unit('km')!, 'to'); active.value = 'to'; });

test('Tauschen dreht beide Einheiten um und wieder zurück', () => {
  swap();
  expect(pair()).toEqual(['km', 'mi']);
  swap();
  expect(pair()).toEqual(['mi', 'km']);
});
test('dieselbe Einheit auf der anderen Seite heißt tauschen', () => {
  choose(unit('mi')!, 'to');
  expect(pair()).toEqual(['km', 'mi']);
});
test('← und → wechseln nur die gewählte Seite und überspringen die Einheit der anderen', () => {
  const seen = new Set<string>();
  const { length } = current().group.units;
  for (let i = 1; i < length; i++) { turn(1); expect(pair()[0]).toBe('mi'); seen.add(pair()[1]!); }
  expect(seen.size).toBe(length - 1);
  expect(seen.has('mi')).toBe(false);
  expect(pair()).toEqual(['mi', 'km']);
  active.value = 'from';
  turn(-1);
  expect(pair()[1]).toBe('km');
  turn(1);
  expect(pair()).toEqual(['mi', 'km']);
});
test('eine Einheit einer anderen Größe wechselt die Größe', () => {
  choose(unit('degF')!, 'to');
  expect(current().group.id).toBe('temperature');
  expect(pair()[1]).toBe('degF');
  expect(pair()[0]).not.toBe('degF');
});
test('gesuchte Einheit steht oben, darunter ein üblicher Partner', () => {
  for (const [id, to] of [['in', 'cm'], ['mi', 'km'], ['K', 'degC'], ['cm', 'm']]) { openUnit(id!); expect(pair()).toEqual([id, to]); }
  for (const g of GROUPS) for (const u of g.units) { openUnit(u.id); expect(pair()[0]).toBe(u.id); expect(groupOf(pair()[1]!)?.id, u.id).toBe(g.id); expect(pair()[1]).not.toBe(u.id); }
});
