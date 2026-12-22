import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { KeySound, type KeyKind, type SoundStyle, type Stroke } from '../../src/ui/sound';

const DIR = new URL('../../src/assets/sounds/', import.meta.url);
const STYLES: SoundStyle[] = ['soft', 'click', 'deep'];
const STROKES: Stroke[] = ['down', 'up'];

/** Liest eine WAV-Datei: 16 bit, mono. */
function wav(name: string): { rate: number; d: Float32Array } {
  const b = readFileSync(new URL(name, DIR));
  expect(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16)).toBe('RIFFWAVEfmt ');
  expect([b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt16LE(34)]).toEqual([1, 1, 16]);
  expect(b.toString('latin1', 36, 40)).toBe('data');
  const d = new Float32Array(b.readUInt32LE(40) / 2);
  for (let i = 0; i < d.length; i++) d[i] = b.readInt16LE(44 + i * 2) / 32768;
  return { rate: b.readUInt32LE(24), d };
}
const names = readdirSync(DIR).filter((f) => f.endsWith('.wav')).sort();
const takes = (style: SoundStyle, stroke: Stroke) => names.filter((n) => n.startsWith(`${style}-${stroke}-`)).map(wav);
const peak = (d: Float32Array) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const energy = (d: Float32Array) => d.reduce((s, v) => s + v * v, 0);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Spektraler Schwerpunkt in Hz, einfache Fouriersumme in 50-Hz-Schritten. */
function centroid({ rate, d }: { rate: number; d: Float32Array }): number {
  let sum = 0;
  let weighted = 0;
  for (let f = 50; f <= 16000; f += 50) {
    const w = (2 * Math.PI * f) / rate;
    let re = 0;
    let im = 0;
    for (let i = 0; i < d.length; i++) {
      re += d[i]! * Math.cos(w * i);
      im += d[i]! * Math.sin(w * i);
    }
    sum += re * re + im * im;
    weighted += f * (re * re + im * im);
  }
  return weighted / sum;
}

describe.each(STYLES)('Klangart %s', (style) => {
  test('hat genug Aufnahmen für Abwechslung', () => {
    expect(takes(style, 'down').length).toBeGreaterThanOrEqual(4);
    expect(takes(style, 'up').length).toBeGreaterThanOrEqual(3);
  });
  test('Loslassen ist deutlich leiser und nicht dumpfer als Drücken', () => {
    const [down, up] = STROKES.map((s) => takes(style, s));
    expect(Math.max(...up!.map((t) => peak(t.d)))).toBeLessThan(Math.min(...down!.map((t) => peak(t.d))));
    expect(mean(up!.map((t) => energy(t.d)))).toBeLessThan(mean(down!.map((t) => energy(t.d))) / 3);
    expect(mean(up!.map(centroid))).toBeGreaterThan(mean(down!.map(centroid)));
  });
  test('fünf Tasten zugleich bleiben unter 0,9', () => {
    // Schlimmster Fall: alle Spitzen treffen genau aufeinander.
    for (const s of STROKES) expect(5 * Math.max(...takes(style, s).map((t) => peak(t.d)))).toBeLessThan(0.9);
  });
});

describe('Dateien', () => {
  test('sind vollzählig und zusammen klein', () => {
    expect(names.length).toBeGreaterThanOrEqual(21);
    expect(names.every((n) => /^(soft|click|deep)-(down|up)-\d\.wav$/.test(n))).toBe(true);
    expect(names.reduce((s, n) => s + readFileSync(new URL(n, DIR)).length, 0)).toBeLessThan(400_000);
  });
  test.each(names)('%s ist sauber geschnitten', (name) => {
    const { rate, d } = wav(name);
    const top = peak(d);
    expect(d.length / rate).toBeGreaterThanOrEqual(0.058);
    expect(d.length / rate).toBeLessThanOrEqual(0.14);
    expect(top).toBeGreaterThan(0.01);
    expect(top).toBeLessThan(0.18);
    // Einsatz: erstes Zehntel des Spitzenwerts
    expect(d.findIndex((v) => Math.abs(v) > top / 10) / rate).toBeLessThanOrEqual(0.002);
    expect(Math.abs(d[0]!)).toBeLessThan(1e-3);
    expect(Math.abs(d.at(-1)!)).toBeLessThan(1e-4);
    expect(peak(d.slice(-Math.round(rate * 0.003)))).toBeLessThan(top * 0.01);
    expect(Math.abs(mean([...d]))).toBeLessThan(top * 0.002);
  });
  test('„soft“ klingt klar dumpfer als „click“, „deep“ nicht heller als „soft“', () => {
    const c = Object.fromEntries(STYLES.map((s) => [s, takes(s, 'down').map(centroid)])) as Record<SoundStyle, number[]>;
    expect(Math.max(...c.soft)).toBeLessThan(Math.min(...c.click));
    expect(mean(c.soft)).toBeLessThan(mean(c.click) / 2);
    expect(mean(c.deep)).toBeLessThan(mean(c.soft));
  });
});

describe('KeySound', () => {
  type Shot = { name: string; rate: number; gain: number };
  let shots: Shot[] = [];
  let resumed = 0;

  class FakeContext {
    state = 'suspended';
    destination = {};
    resume() { resumed++; this.state = 'running'; return Promise.resolve(); }
    decodeAudioData(b: ArrayBuffer) { return Promise.resolve({ name: new TextDecoder().decode(b) }); }
  }
  class FakeNode {
    constructor(_: unknown, readonly options: { gain?: number; buffer?: { name: string }; playbackRate?: number }) {}
    next: FakeNode | null = null;
    connect(n: FakeNode) { this.next = n; return n; }
    start() { shots.push({ name: this.options.buffer!.name, rate: this.options.playbackRate!, gain: this.next!.options.gain! }); }
  }
  const settle = () => new Promise((r) => setTimeout(r, 5));

  beforeEach(() => {
    shots = [];
    resumed = 0;
    vi.stubGlobal('AudioContext', FakeContext);
    for (const n of ['AudioBufferSourceNode', 'GainNode', 'StereoPannerNode']) vi.stubGlobal(n, FakeNode);
    vi.stubGlobal('fetch', (url: string) => Promise.resolve(new Response(url.split('/').at(-1)!.split('?')[0]!)));
  });
  afterEach(() => vi.unstubAllGlobals());

  test('Standard ist „soft“, der erste Druck klingt auch bei schlafendem Kontext', async () => {
    const s = new KeySound();
    expect(s.style).toBe('soft');
    s.prepare();
    s.play('number', 'down');
    await settle();
    expect(resumed).toBe(1);
    expect(shots.map((x) => x.name)).toEqual([expect.stringMatching(/^soft-down-/)]);
  });
  test('nie zweimal dieselbe Aufnahme, Klangart ist jederzeit umschaltbar', async () => {
    const s = new KeySound();
    s.prepare();
    await settle();
    for (const style of STYLES) {
      s.style = style;
      shots = [];
      for (let i = 0; i < 200; i++) for (const k of STROKES) s.play('number', k);
      for (const k of STROKES) {
        const heard = shots.map((x) => x.name).filter((n) => n.startsWith(`${style}-${k}-`));
        expect(heard).toHaveLength(200);
        expect(heard.every((n, i) => n !== heard[i - 1])).toBe(true);
        expect(new Set(heard).size).toBe(takes(style, k).length);
      }
    }
  });
  test('große Tasten klingen tiefer und satter, alles bleibt in engen Grenzen', async () => {
    const s = new KeySound();
    s.volume = 1;
    s.prepare();
    await settle();
    const of = (kind: KeyKind) => {
      shots = [];
      for (let i = 0; i < 200; i++) s.play(kind, 'down');
      return { rate: mean(shots.map((x) => x.rate)), gain: mean(shots.map((x) => x.gain)), all: shots };
    };
    const [small, number, large] = (['small', 'number', 'large'] as const).map(of);
    expect(large!.rate).toBeLessThan(number!.rate);
    expect(number!.rate).toBeLessThan(small!.rate);
    expect(large!.gain).toBeGreaterThan(small!.gain);
    for (const x of [small!, number!, large!].flatMap((g) => g.all)) {
      expect(x.rate).toBeGreaterThanOrEqual(0.93);
      expect(x.rate).toBeLessThanOrEqual(1.07);
      expect(x.gain).toBeLessThanOrEqual(1);
    }
  });
  test('Lautstärke null bleibt stumm', async () => {
    const s = new KeySound();
    s.volume = 0;
    s.prepare();
    await settle();
    s.play('large', 'down');
    expect(shots).toHaveLength(0);
  });
});
