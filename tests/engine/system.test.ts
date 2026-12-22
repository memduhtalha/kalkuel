import { fileURLToPath } from 'node:url';
import { loadPyodide } from 'pyodide';
import { beforeAll, expect, test } from 'vitest';
import { installCore } from '../../src/engine/modules';
import { parseEquation } from '../../src/core/parse';
import { EN } from '../../src/i18n';

let run: (req: object) => any;
beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../public/pyodide/', import.meta.url));
  const py = await loadPyodide({ indexURL: dir, packageCacheDir: dir });
  await py.loadPackage('sympy', { messageCallback: () => {} });
  const { evaluate } = installCore(py);
  run = (req) => JSON.parse(evaluate(JSON.stringify(req)));
}, 60_000);

const system = (...eqs: string[]) => run({ kind: 'system', env: { vars: {}, ans: null }, angle: 'rad', systems: eqs.map((e) => { const r = parseEquation(e); if (!r.ok) throw new Error(e); return r.value; }) });
const values = (r: any) => r.solutions.map((s: any[]) => s.map((v) => `${v.name}=${v.value.latex}`).join(' '));

test('zwei Gleichungen, genau eine Lösung', () => expect(values(system('x+y=5', 'x-y=1'))).toEqual(['x=3 y=2']));
test('drei Unbekannte mit Brüchen', () => expect(values(system('x+y+z=6', '2x-y=1', 'x+2z=6'))).toEqual(['x=\\frac{8}{5} y=\\frac{11}{5} z=\\frac{11}{5}']));
test('Kreis und Gerade, zwei Lösungen', () => expect(values(system('x^2+y^2=25', 'y=x+1'))).toEqual(['x=-4 y=-3', 'x=3 y=4']));
test('keine Lösung', () => expect(system('x+y=1', 'x+y=2')).toMatchObject({ ok: true, solutions: [], text: 'Das System hat keine Lösung.' }));
test('unendlich viele: freie Unbekannte bleibt stehen', () => {
  const r = system('x+y=1', '2x+2y=2');
  expect(values(r)).toEqual(['x=1 - y']);
  expect(r.text).toContain('Unendlich viele');
});
test('nur komplexe Lösungen', () => expect(system('x^2+y=0', 'y=1')).toMatchObject({ solutions: [], text: 'Keine reelle Lösung.' }));
test('ohne Unbekannte ein klarer Fehler', () => expect(system('1=1', '2=3').error.message).toBeTruthy());

const A = [['1', '2'], ['3', '4']];
const matrices = (op: string, a: string[][], b: string[][]) => run({ kind: 'matrices', op, a, b });
test('Matrizen: plus, minus, mal', () => {
  expect(matrices('add', A, A).rows).toEqual([['2', '4'], ['6', '8']]);
  expect(matrices('sub', A, A).rows).toEqual([['0', '0'], ['0', '0']]);
  expect(matrices('mul', A, [['1/2'], ['1']]).rows).toEqual([['\\frac{5}{2}'], ['\\frac{11}{2}']]);
});
test('A·X = B lösen', () => expect(matrices('solve', A, [['5'], ['11']]).rows).toEqual([['1'], ['2']]));
test('Stufenform', () => expect(matrices('rref', A, A).rows).toEqual([['1', '0'], ['0', '1']]));
test('Größen passen nicht', () => {
  expect(matrices('mul', A, [['1', '2', '3']]).error.message).toContain('Spalten');
  expect(matrices('add', A, [['1']]).error.message).toContain('gleich');
  expect(matrices('solve', [['1', '2'], ['2', '4']], [['1'], ['2']]).error.message).toContain('Determinante');
});
test('alle Meldungen gibt es auf Englisch', () => {
  for (const m of ['Das System hat keine Lösung.', 'Keine reelle Lösung.', 'Unendlich viele Lösungen, {free} ist frei wählbar.']) expect(EN[m], m).toBeTruthy();
});
