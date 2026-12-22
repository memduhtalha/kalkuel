/** Tastenklang: Schnapp-Punkt, gedämpfter Anschlag im Gehäuse, leiseres Loslassen. Wird einmal berechnet, dann nur abgespielt. */
export type KeyKind = 'small' | 'number' | 'large';
export type Stroke = 'down' | 'up';

/** Eigenschwingungen von Kappe und Gehäuse: Frequenz in Hz, Anteil, Abklingzeit in s. */
const BODY = [
  [235, 0.8, 0.017], [410, 1, 0.014], [690, 0.55, 0.0105], [1130, 0.3, 0.0075], [1870, 0.15, 0.005], [2950, 0.06, 0.0032],
] as const;
const SNAP = [[1650, 0.5, 0.0028], [2600, 0.35, 0.0021], [3900, 0.12, 0.0014]] as const;
const TUNING: Record<KeyKind, number> = { small: 1.14, number: 1, large: 0.86 };
const LENGTH = 0.14;
/** Spitzenwert der fertigen Aufnahme. Auch mehrere Tasten zugleich bleiben damit weit unter der Vollaussteuerung. */
export const PEAK = { down: 0.3, up: 0.11 } as const;
export const VARIANTS = 6;

/** Kleiner Zufallsgenerator, damit jede Variante immer gleich klingt. */
function random(seed: number): () => number {
  let s = seed * 2654435761 + 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9;
    return ((s ^ (s >>> 13)) >>> 0) / 2 ** 32;
  };
}

export function renderKey(kind: KeyKind, stroke: Stroke, variant: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(variant + 1 + (stroke === 'up' ? 50 : 0));
  const near = (v: number, spread: number) => v * (1 + (rnd() * 2 - 1) * spread);
  const out = new Float32Array(Math.round(LENGTH * rate));
  const tuning = TUNING[kind] * (stroke === 'up' ? 1.22 : 1);

  const strike = (modes: readonly (readonly [number, number, number])[], at: number, gain: number) => {
    const start = Math.round(at * rate);
    for (const [f, share, decay] of modes) {
      const w = (2 * Math.PI * near(f * tuning, 0.02)) / rate;
      const a = gain * near(share, 0.12);
      for (let i = start; i < out.length; i++) {
        const t = (i - start) / rate;
        // Weicher Einsatz über 0,7 ms: kein digitales Knacken.
        out[i]! += a * Math.sin(w * (i - start)) * (1 - Math.exp(-t / 0.0007)) * Math.exp(-t / decay);
      }
    }
  };
  /** Leises, dumpfes Reibegeräusch der Kappe. */
  const rub = (at: number, gain: number) => {
    let slow = 0;
    let fast = 0;
    for (let i = Math.round(at * rate), t = 0; i < out.length; i++, t += 1 / rate) {
      const n = rnd() * 2 - 1;
      fast += (n - fast) * (1 - Math.exp((-2 * Math.PI * 3200) / rate));
      slow += (n - slow) * (1 - Math.exp((-2 * Math.PI * 700) / rate));
      out[i]! += gain * (fast - slow) * (1 - Math.exp(-t / 0.0006)) * Math.exp(-t / 0.0042);
    }
  };

  if (stroke === 'down') {
    const travel = near(0.0065, 0.12);
    strike(SNAP, 0, 0.22);
    strike(BODY, travel, 1);
    rub(travel, 0.5);
  } else {
    strike(SNAP, 0, 0.35);
    strike(BODY.slice(1), 0.0015, 0.8);
    rub(0, 0.45);
  }

  // Zwei sehr leise frühe Reflexionen geben dem Klang einen Raum.
  for (const [delay, gain] of [[0.0113, 0.07], [0.0191, 0.045]] as const) {
    const d = Math.round(delay * rate);
    for (let i = out.length - 1; i >= d; i--) out[i]! += out[i - d]! * gain;
  }

  const fade = Math.round(0.03 * rate);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i]! *= i / fade;
  const mean = out.reduce((s, v) => s + v, 0) / out.length;
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] = ((out[i]! - mean * Math.sin((Math.PI * i) / out.length)) / peak) * PEAK[stroke];
  return out;
}

export class KeySound {
  volume = 0.7;
  private ctx: AudioContext | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private last = 0;

  /** Vor dem ersten Druck aufrufen, damit auch der ohne Verzögerung klingt. */
  prepare(): void {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    for (const kind of ['small', 'number', 'large'] as const) {
      for (const stroke of ['down', 'up'] as const) {
        for (let v = 0; v < VARIANTS; v++) {
          const data = renderKey(kind, stroke, v, this.ctx.sampleRate);
          const buffer = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
          buffer.copyToChannel(data, 0);
          this.buffers.set(`${kind}${stroke}${v}`, buffer);
        }
      }
    }
  }

  /** `side` von −1 (links) bis 1 (rechts): die Taste klingt leicht von dort, wo sie sitzt. */
  play(kind: KeyKind, stroke: Stroke, side = 0): void {
    const { ctx } = this;
    if (!ctx || this.volume <= 0) return;
    if (ctx.state === 'suspended') void ctx.resume();
    let v = Math.floor(Math.random() * VARIANTS);
    if (v === this.last) v = (v + 1) % VARIANTS;
    this.last = v;
    const source = ctx.createBufferSource();
    source.buffer = this.buffers.get(`${kind}${stroke}${v}`)!;
    const gain = new GainNode(ctx, { gain: this.volume ** 2 * (0.92 + Math.random() * 0.08) });
    source.connect(gain).connect(new StereoPannerNode(ctx, { pan: side * 0.18 })).connect(ctx.destination);
    source.start();
  }
}
