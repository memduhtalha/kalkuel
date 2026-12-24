import { expect, test } from 'vitest';
import { braced, numbers, otherNumber, shiftPlace, shown, startDial, turn } from '../../src/ui/dial';
import { niceStep, ticks } from '../../src/ui/scale';

test('findet alle Zahlen', () => expect(numbers('\\frac{12}{3{,}5}+x^2').map((n) => n.text)).toEqual(['12', '3{,}5', '2']));
test('Ziffern in Einheiten zählen nicht', () => expect(numbers('7\\,\\mathrm{l/100km}').map((n) => n.text)).toEqual(['7']));
test('beginnt bei der letzten Stelle der letzten Zahl', () => {
  expect(startDial('5+3{,}25')).toEqual({ index: 1, place: -2 });
  expect(startDial('x')).toBeNull();
});
test('dreht mit Übertrag', () => {
  expect(turn('5+3{,}99', { index: 1, place: -2 }, 1)).toBe('5+4{,}00');
  expect(turn('99\\cdot2', { index: 0, place: 0 }, 1)).toBe('100\\cdot2');
  expect(turn('7', { index: 0, place: 1 }, 1)).toBe('17');
});
test('feinere Stelle ergänzt Nachkommastellen', () => expect(turn('7', { index: 0, place: -1 }, 3)).toBe('7{,}3'));
test('nie unter null', () => expect(turn('3', { index: 0, place: 1 }, -1)).toBe('0'));
test('Stelle bleibt in Grenzen', () => {
  expect(shiftPlace('12', { index: 0, place: 2 }, 1).place).toBe(2);
  expect(shiftPlace('12', { index: 0, place: -6 }, -1).place).toBe(-6);
});
test('nächste Zahl im Kreis', () => expect(otherNumber('1+2{,}5', { index: 1, place: -1 }, 1)).toEqual({ index: 0, place: 0 }));
test('zeigt die Stelle, auch wenn es sie noch nicht gibt', () => {
  expect(shown('12', { index: 0, place: 0 })).toBe('\\class{dialed}{1\\class{dial}{2}}');
  expect(shown('7', { index: 0, place: -2 })).toBe('\\class{dialed}{7{,}0\\class{dial}{0}}');
  expect(shown('7', { index: 0, place: 1 })).toBe('\\class{dialed}{\\class{dial}{0}7}');
});
test('Teilstriche sind 1, 2 oder 5', () => expect([0.3, 1, 1.2, 4, 70].map(niceStep).map((v) => Number(v.toPrecision(3)))).toEqual([0.5, 1, 2, 5, 100]));
test('Teilstriche zwischen den Rändern', () => expect(ticks(1, 0.5, 0.25)).toEqual([2, 3, 4, 5, 6]));
test('riesige Zahlen lassen das Lineal nicht hängen', () => {
  expect(ticks(1e20, 1.6, 0.01).length).toBeLessThanOrEqual(400);
  expect(ticks(Infinity, 1, 1)).toEqual([]);
});
test('Kurzformen wie \\frac17 zerfallen erst in einzelne Zahlen', () => {
  expect(braced('\\frac17+x^2')).toBe('\\frac{1}{7}+x^{2}');
  expect(braced('\\frac{x+\\frac12}3')).toBe('\\frac{x+\\frac{1}{2}}{3}');
  expect(braced('\\sqrt2+\\sqrt[3]8+\\frac1{12}')).toBe('\\sqrt{2}+\\sqrt[3]{8}+\\frac{1}{12}');
  expect(braced('12+3{,}5')).toBe('12+3{,}5');
});
