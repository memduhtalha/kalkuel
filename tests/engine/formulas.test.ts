import { fileURLToPath } from 'node:url';
import { loadPyodide } from 'pyodide';
import { beforeAll, expect, test } from 'vitest';
import type { Env } from '../../src/core/fast';
import { exactRequest, FORMULAS, formula, fromBase, readNumber, solve, toBase } from '../../src/core/formulas';
import type { Answer } from '../../src/engine/client';
import { installCore } from '../../src/engine/modules';

let evaluate: (request: string) => string;
beforeAll(async () => {
  const dir = fileURLToPath(new URL('../../public/pyodide/', import.meta.url));
  const py = await loadPyodide({ indexURL: dir, packageCacheDir: dir });
  await py.loadPackage('sympy', { messageCallback: () => {} });
  evaluate = installCore(py).evaluate;
}, 60_000);

const env: Env = { vars: {}, ans: null };
const exact = (id: string, find: string, texts: Record<string, string>, units: Record<string, string> = {}): Answer[] => {
  const f = formula(id)!;
  const u = (q: string) => units[q] ?? f.quantities.find((x) => x.id === q)!.unit;
  const values = Object.fromEntries(Object.entries(texts).map(([k, s]) => [k, { expr: readNumber(s, env, 'deg')!.expr, unit: u(k) }]));
  const r = JSON.parse(evaluate(JSON.stringify(exactRequest(f, find, values, u(find), env, 'deg'))));
  if (!r.ok) return [];
  return r.solutions;
};
const plain = (a: Answer | undefined) => a?.latex?.replace(/\\left|\\right|\s/g, '');
const S = String.raw;

test.each<[string, string, Record<string, string>, string[]]>([
  ['circle', 'r', { A: '30' }, [S`\sqrt{\frac{30}{\pi}}`]],
  ['circle', 'A', { r: '3' }, [S`9\pi`]],
  ['circle', 'A', { r: 'sqrt(2)' }, [S`2\pi`]],
  ['sphere', 'r', { V: '100' }, [S`\sqrt[3]{\frac{75}{\pi}}`]],
  ['sphere', 'r', { V: '36*pi' }, ['3']],
  ['pythagoras', 'c', { a: '1', b: '1' }, [S`\sqrt{2}`]],
  ['quadratic', 'x', { a: '1', b: '-5', c: '6' }, ['2', '3']],
  ['logarithm', 'y', { b: '2', x: '8' }, ['3']],
  ['ph', 'pH', { c: '0.001' }, ['3']],
  ['loudness', 'L', { I: '1e-6' }, ['60']],
  ['sas', 'gamma', { A: '7.5', a: '6', b: '5' }, ['30', '150']],
  ['discount', 'E', { P: '79.9', r: '20' }, [S`\frac{1598}{25}`]],
])('%s nach %s', (id, find, texts, want) => {
  const got = exact(id, find, texts).map(plain);
  expect(got).toEqual(expect.arrayContaining(want));
});
test('Einheiten gehen genau ein', () => expect(plain(exact('rectangle', 'A', { a: '1/3', b: '2' }, { a: 'm', b: 'm', A: 'm2' })[0])).toBe(S`\frac{2}{3}`));
test('riesige Laufzeit hält den Kern nicht auf', () => {
  const start = performance.now();
  exact('compound', 'E', { K: '1000', p: '4', n: '1000000000' });
  expect(performance.now() - start).toBeLessThan(2000);
});

test('stimmt bei jeder Formel und jeder Größe mit der schnellen Rechnung überein', () => {
  const missing: string[] = [];
  const wrong: string[] = [];
  let slowest = 0;
  for (const f of FORMULAS.filter((x) => x.quantities.length && !x.constants.length)) {
    const [first, ...others] = f.quantities as [typeof f.quantities[number], ...typeof f.quantities];
    const start = solve(f, first.id, Object.fromEntries(others.map((q) => [q.id, toBase(Number(q.example), q.unit)])));
    if (start.kind !== 'solved') throw new Error(f.id);
    const texts: Record<string, string> = { ...Object.fromEntries(others.map((q) => [q.id, q.example])), [first.id]: String(Number(fromBase(start.values[0]!, first.unit).toPrecision(12))) };
    for (const q of f.quantities) {
      const known = Object.fromEntries(f.quantities.map((x) => [x.id, toBase(Number(texts[x.id]), x.unit)]));
      const quick = solve(f, q.id, known);
      const at = performance.now();
      const answers = exact(f.id, q.id, Object.fromEntries(Object.entries(texts).filter(([k]) => k !== q.id)));
      slowest = Math.max(slowest, performance.now() - at);
      for (const v of quick.kind === 'solved' ? quick.values.map((x) => fromBase(x, q.unit)) : [NaN]) {
        if (!answers.length) missing.push(`${f.id}.${q.id}`);
        else if (!answers.some((a) => Math.abs(Number(a.approx![0]) - v) <= 1e-8 * Math.max(1e-9, Math.abs(v)))) wrong.push(`${f.id}.${q.id}: ${v} / ${answers.map((a) => a.approx![0])}`);
      }
    }
  }
  expect(wrong).toEqual([]);
  // Vier Größen haben keine geschlossene Form, die übrigen hier nur Brüche mit Dutzenden Stellen.
  expect([...new Set(missing)].sort()).toEqual(['geometricsum.q', 'loan.K', 'loan.R', 'loan.p', 'pendulum.l', 'polygon.n', 'ppi.h', 'ppi.w', 'savings.E', 'savings.R', 'savings.p']);
  // Findet Formeln, die hängen bleiben. Der Rechner bei GitHub braucht für die langsamste gut 2 s.
  expect(slowest).toBeLessThan(5000);
}, 120_000);
