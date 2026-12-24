import { expect, test } from 'vitest';
import { CATALOG, keyFor, KEYS, LETTERS, MATH } from '../../src/ui/keys';

const find = (name: string) => keyFor(CATALOG.find((f) => f.name === name)!.act);
test('die Suche weiß, auf welcher Taste etwas liegt', () => {
  expect(find('√')).toEqual({ id: 'root', alt: false });
  expect(find('|x|')).toEqual({ id: 'paren', alt: true });
  expect(find('π')).toEqual({ id: 'pi', alt: false });
  expect(find('ggT')).toBeNull();
});
test('Häufiges liegt ohne 2nd auf einer Taste', () => {
  for (const name of ['√', 'π', '%', 'sin', 'cos', 'tan', 'ln', 'log', '∫ dx', 'd/dx']) expect(find(name)?.alt, name).toBe(false);
});
test('jeder Buchstabe von A bis Z hat genau eine Taste, die es gibt', () => {
  const letters = Object.entries(LETTERS).filter(([, l]) => /^[A-Z]$/.test(l));
  expect(letters.map(([, l]) => l).sort().join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  expect(Object.keys(LETTERS).filter((id) => !KEYS.has(id))).toEqual([]);
  expect(MATH.slice(0, 6).map((k) => LETTERS[k.id]).join('')).toBe('ABCDEF');
});
