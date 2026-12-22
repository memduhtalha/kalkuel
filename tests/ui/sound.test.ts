import { describe, expect, test } from 'vitest';
import { PEAK, renderKey, VARIANTS, type KeyKind, type Stroke } from '../../src/ui/sound';

const RATE = 48000;
const all = (['small', 'number', 'large'] as KeyKind[]).flatMap((k) => (['down', 'up'] as Stroke[]).map((s) => [k, s] as const));
const peak = (d: Float32Array) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** Energieanteile je Frequenz, einfache Fouriersumme in 50-Hz-Schritten. */
function spectrum(d: Float32Array): [number, number][] {
  const out: [number, number][] = [];
  for (let f = 50; f <= 16000; f += 50) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < d.length; i++) {
      re += d[i]! * Math.cos((2 * Math.PI * f * i) / RATE);
      im += d[i]! * Math.sin((2 * Math.PI * f * i) / RATE);
    }
    out.push([f, re * re + im * im]);
  }
  return out;
}
const share = (s: [number, number][], from: number, to: number) =>
  s.filter(([f]) => f >= from && f < to).reduce((a, [, e]) => a + e, 0) / s.reduce((a, [, e]) => a + e, 0);

describe.each(all)('Taste %s %s', (kind, stroke) => {
  const d = renderKey(kind, stroke, 0, RATE);
  test('ist nicht übersteuert, auch bei fünf Tasten zugleich', () => {
    expect(peak(d)).toBeLessThanOrEqual(PEAK[stroke] + 0.005);
    if (stroke === 'up') expect(peak(d) * 5).toBeLessThan(1);
    // Fünf gleichzeitige Anschläge verschiedener Varianten
    const sum = new Float32Array(d.length);
    for (let v = 0; v < 5; v++) renderKey(kind, stroke, v, RATE).forEach((x, i) => (sum[i]! += x));
    expect(peak(sum) * 0.7 ** 2).toBeLessThan(0.75);
  });
  test('beginnt und endet bei null, ohne Knacken', () => {
    expect(Math.abs(d[0]!)).toBeLessThan(1e-3);
    expect(Math.abs(d.at(-1)!)).toBeLessThan(1e-3);
    let jump = 0;
    for (let i = 1; i < d.length; i++) jump = Math.max(jump, Math.abs(d[i]! - d[i - 1]!));
    expect(jump).toBeLessThan(PEAK[stroke] * 0.4);
  });
  test('klingt warm: Schwerpunkt unter 2,5 kHz, kaum Zischen', () => {
    const s = spectrum(d);
    expect(share(s, 150, 2500)).toBeGreaterThan(0.8);
    expect(share(s, 6000, 16000)).toBeLessThan(0.02);
  });
  test('ist nach 80 ms verklungen', () => expect(peak(d.slice(0.08 * RATE))).toBeLessThan(0.01));
});

test('Varianten unterscheiden sich, Loslassen ist leiser', () => {
  const a = renderKey('number', 'down', 0, RATE);
  for (let v = 1; v < VARIANTS; v++) expect(renderKey('number', 'down', v, RATE)).not.toEqual(a);
  expect(peak(renderKey('number', 'up', 0, RATE))).toBeLessThan(peak(a) / 2);
});
