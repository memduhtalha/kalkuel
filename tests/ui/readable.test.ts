import { expect, test } from 'vitest';
import { readable } from '../../src/ui/result';
import { replaceNumber } from '../../src/ui/dial';

test.each([
  ['\\frac{63}{4}', '63/4'], ['5\\sqrt{2}', '5√2'], ['\\frac{\\sqrt{x+1}}{2}', '√(x+1)/2'], ['2\\pi ', '2π'], ['x^{2}+C', 'x^2+C'],
  ['\\frac{x+1}{y-2}', '(x+1)/(y-2)'], ['3{,}5\\,\\mathrm{km}', '3,5 km'], ['\\begin{matrix}1\\end{matrix}', '\\begin{matrix}1\\end{matrix}'],
])('%s wird lesbar kopiert', (latex, text) => expect(readable(latex)).toBe(text));
test('eine Zahl in der Rechnung ersetzen', () => {
  expect(replaceNumber('80\\cdot1{,}19', 1, '1{,}25')).toBe('80\\cdot1{,}25');
  expect(replaceNumber('80', 3, '1')).toBe('80');
});
