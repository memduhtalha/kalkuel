/** Tastenklang: kurze Aufnahmen echter Tasten (Herkunft in assets/sounds/README.md), je Druck leicht verändert. */
export type KeyKind = 'small' | 'number' | 'large';
export type Stroke = 'down' | 'up';
/** Gummitaste, knackiger Schalter, tief und satt. */
export type SoundStyle = 'soft' | 'click' | 'deep';

// Als eigene Dateien, nie als data:-URL: Die lässt die CSP beim fetch nicht zu.
const FILES = import.meta.glob<string>('../assets/sounds/*.wav', { query: '?url&no-inline', import: 'default', eager: true });

/** Große Tasten klingen etwas tiefer und voller. Der Pegel bleibt höchstens 1, die Reserve steckt in den Dateien. */
const KIND: Record<KeyKind, { rate: number; gain: number }> = {
  small: { rate: 1.05, gain: 0.85 },
  number: { rate: 1, gain: 0.93 },
  large: { rate: 0.95, gain: 1 },
};
/** Klingt ein Druck erst so viele ms später, weil noch geladen wird, bleibt er lieber stumm. */
const TOO_LATE = 250;

export class KeySound {
  volume = 0.7;
  style: SoundStyle = 'soft';
  private ctx: AudioContext | null = null;
  private ready: Promise<void> | null = null;
  /** Aufnahmen je „Klangart-Richtung“, etwa „soft-down“. */
  private readonly takes = new Map<string, AudioBuffer[]>();
  private readonly last = new Map<string, number>();

  /** Vor dem ersten Druck aufrufen, damit auch der ohne Verzögerung klingt. */
  prepare(): void {
    if (this.ctx) return;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const load = async ([path, url]: [string, string]) => {
      const buffer = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
      const set = path.split('/').at(-1)!.replace(/-\d+\.wav$/, '');
      this.takes.set(set, [...(this.takes.get(set) ?? []), buffer]);
    };
    // Fehlt eine Aufnahme, klingen die übrigen trotzdem.
    this.ready = Promise.allSettled(Object.entries(FILES).map(load)).then((all) => {
      for (const r of all) if (r.status === 'rejected') console.warn('Tastenklang nicht geladen:', r.reason);
      this.ready = null;
    });
  }

  /** `side` von −1 (links) bis 1 (rechts): die Taste klingt leicht von dort, wo sie sitzt. */
  play(kind: KeyKind, stroke: Stroke, side = 0): void {
    const { ctx } = this;
    if (!ctx || this.volume <= 0) return;
    // Vor der ersten Nutzeraktion schläft der Kontext; was jetzt startet, klingt, sobald er wach ist.
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    if (!this.ready) return this.fire(ctx, kind, stroke, side);
    const pressed = performance.now();
    void this.ready.then(() => {
      if (performance.now() - pressed < TOO_LATE) this.fire(ctx, kind, stroke, side);
    });
  }

  private fire(ctx: AudioContext, kind: KeyKind, stroke: Stroke, side: number): void {
    const set = `${this.style}-${stroke}`;
    const takes = this.takes.get(set);
    if (!takes) return;
    const { rate, gain } = KIND[kind];
    const source = new AudioBufferSourceNode(ctx, { buffer: takes[this.pick(set, takes.length)]!, playbackRate: rate * (0.985 + Math.random() * 0.03) });
    source
      .connect(new GainNode(ctx, { gain: this.volume ** 2 * gain * (0.92 + Math.random() * 0.08) }))
      .connect(new StereoPannerNode(ctx, { pan: side * 0.18 }))
      .connect(ctx.destination);
    source.start();
  }

  /** Zufällige Aufnahme, aber nie zweimal hintereinander dieselbe. */
  private pick(set: string, count: number): number {
    const last = this.last.get(set);
    let i = Math.floor(Math.random() * (last === undefined ? count : count - 1));
    if (last !== undefined && i >= last) i++;
    i = Math.min(i, count - 1);
    this.last.set(set, i);
    return i;
  }
}
