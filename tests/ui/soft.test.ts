import { expect, test } from 'vitest';
import { arrange, type Soft } from '../../src/ui/soft';

const k = (label: string, rest: Partial<Soft> = {}): Soft => ({ label, act: () => {}, ...rest });
const names = (keys: (Soft | null)[]) => { const a = arrange(keys); return [a.row.map((s) => s?.label ?? null), a.rest.map((s) => s.label)]; };

test('bis zu vier Aktionen stehen direkt auf den Tasten', () => {
  expect(names([k('A'), k('B')])).toEqual([['A', 'B', null, null], []]);
  expect(names([k('A'), null, null, k('D')])).toEqual([['A', null, null, 'D'], []]);
});
test('darüber hinaus bleiben drei, der Rest steckt hinter der vierten', () => {
  expect(names([k('A'), k('B'), k('C'), k('D'), null, k('F')])).toEqual([['A', 'B', 'C', null], ['D', 'F']]);
});
test('was als Nebensache markiert ist, kommt immer hinter „Mehr“', () => {
  expect(names([k('A'), k('B', { more: true })])).toEqual([['A', null, null, null], ['B']]);
});
test('was gerade nicht geht, steht nicht im Weg, die anderen behalten ihren Platz', () => {
  expect(names([k('A', { off: true }), k('B'), k('C'), k('D', { off: true }), k('E')])).toEqual([[null, 'B', 'C', null], ['E']]);
});
