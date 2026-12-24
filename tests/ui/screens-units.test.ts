import { beforeEach, expect, test, vi } from 'vitest';

vi.stubGlobal('Worker', class { postMessage() {} });
vi.stubGlobal('window', { setTimeout: () => 0 });
vi.stubGlobal('addEventListener', () => {});
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
vi.mock('mathlive', () => ({ MathfieldElement: class {}, convertLatexToMarkup: String }));
const { active, choose, current, swap, turn } = await import('../../src/ui/screens/Units');
const { unit } = await import('../../src/core/units');
const pair = () => { const { from, to } = current(); return [from.id, to.id]; };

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
