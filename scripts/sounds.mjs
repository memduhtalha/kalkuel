/**
 * Schneidet den Tastenklang aus den CC0-Originalen und legt ihn unter src/assets/sounds ab.
 * Aufruf: node scripts/sounds.mjs <Ordner mit den entpackten Originalen>   (braucht ffmpeg)
 *
 * Erwartet: a/f = 87 Clickety Clips, b/f = Kenney UI SFX Set, c/f = 10 Clicks and Switches, d = Middle Mouse Click.
 * Bearbeitet wird nur durch Schneiden, flache Filter, Blenden und Pegel. Es kommt nichts Künstliches dazu.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RATE = 44100;
const OUT = join(import.meta.dirname, '../src/assets/sounds');
/** Lautheit (A-bewertet) beim Drücken, Abstand beim Loslassen, höchster Spitzenwert: fünf Tasten zugleich bleiben unter 0,9. */
const LOUDNESS = -39;
const UP = -9;
const CEILING = 0.178;

const a = (n) => `a/f/click${n}.wav`;
const b = (n) => `b/f/switch${n}.wav`;
const c = (n) => `c/f/10 Clicks and Switches/click.${n}.ogg`;

/** Je Klangart: Länge in ms und Aufnahmen als [Datei, Anschlag bei ms, Tiefpass in Hz]. */
const SETS = {
  'soft-down': [75, [[a(70), 26, 3500], [a(83), 20, 3500], [a(25), 47, 3500], [a(30), 194, 3500], ['d/press.wav', 1, 2600]]],
  'soft-up': [60, [[a(70), 104, 4500], ['d/release.wav', 1, 4500], [a(46), 262, 4000], [a(87), 30, 3500]]],
  'click-down': [75, [[c(1), 16, 7000], [c(3), 63, 7000], [c(4), 56, 7000], [c(5), 45, 7000], [c(7), 59, 7000]]],
  'click-up': [60, [[b(28), 60, 9000], [b(26), 55, 9000], [a(48), 246, 9000]]],
  'deep-down': [80, [[a(71), 43, 2500], [a(27), 3, 2500], [a(73), 44, 1800], [a(7), 191, 1800]]],
  'deep-up': [60, [[b(22), 96, 2500], [b(32), 119, 2500], [b(16), 143, 2500]]],
};

const [source] = process.argv.slice(2);
if (!source) {
  console.error('Aufruf: node scripts/sounds.mjs <Ordner mit den Originalen>');
  process.exit(1);
}

/** Linker Kanal, Hochpass bei 80 Hz, zwei flache Tiefpässe hintereinander. */
function decode(file, lowpass) {
  const filter = `pan=mono|c0=c0,highpass=f=80,lowpass=f=${lowpass}:p=1,lowpass=f=${lowpass * 1.5}:p=1`;
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', join(source, file), '-af', filter, '-ar', String(RATE), '-f', 'f32le', '-']);
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

const peak = (d) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const samples = (ms) => Math.round((ms / 1000) * RATE);

/** Schneidet einen Anschlag: 1 ms Vorlauf, kurze Blende hinein, lange Blende hinaus, kein Gleichanteil. */
function cut(d, at, ms) {
  const from = Math.max(0, samples(at - 5));
  const top = peak(d.subarray(from, from + samples(45)));
  let start = from;
  while (Math.abs(d[start]) < top / 10) start++;
  start = Math.max(0, start - samples(1));
  const out = new Float32Array(samples(ms));
  out.set(d.subarray(start, start + out.length));
  const rise = samples(0.7);
  const fall = samples(35);
  const shape = out.map((_, i) => {
    const edge = Math.min(1, i / rise, (out.length - 1 - i) / (i < rise ? 1 : fall));
    return 0.5 - 0.5 * Math.cos(Math.PI * edge);
  });
  for (let i = 0; i < out.length; i++) out[i] *= shape[i];
  const offset = out.reduce((s, v) => s + v, 0) / shape.reduce((s, v) => s + v, 0);
  return out.map((v, i) => v - offset * shape[i]);
}

/** A-bewertete Lautheit in dB und spektraler Schwerpunkt in Hz. */
function measure(d) {
  let loud = 0;
  let sum = 0;
  let weighted = 0;
  for (let f = 50; f <= 16000; f += 50) {
    const w = (2 * Math.PI * f) / RATE;
    let re = 0;
    let im = 0;
    for (let i = 0; i < d.length; i++) {
      re += d[i] * Math.cos(w * i);
      im += d[i] * Math.sin(w * i);
    }
    const e = re * re + im * im;
    const q = f * f;
    const ra = (1.2589 * 12194 ** 2 * q * q) / ((q + 20.6 ** 2) * Math.sqrt((q + 107.7 ** 2) * (q + 737.9 ** 2)) * (q + 12194 ** 2));
    loud += e * ra * ra;
    sum += e;
    weighted += f * e;
  }
  // Bezug: Energie je 100 ms, damit die Länge der Datei keine Rolle spielt.
  return { loud: 10 * Math.log10((loud * 2 * 50) / RATE / samples(100)), centroid: weighted / sum };
}

function wav(d) {
  const out = Buffer.alloc(44 + d.length * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + d.length * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(d.length * 2, 40);
  d.forEach((v, i) => out.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return out;
}

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith('.wav')) rmSync(join(OUT, f));
for (const [set, [ms, takes]] of Object.entries(SETS)) {
  const target = LOUDNESS + (set.endsWith('up') ? UP : 0);
  takes.forEach(([file, at, lowpass], i) => {
    const d = cut(decode(file, lowpass), at, ms);
    const { loud, centroid } = measure(d);
    const gain = Math.min(10 ** ((target - loud) / 20), CEILING / peak(d));
    const done = d.map((v) => v * gain);
    const name = `${set}-${i + 1}.wav`;
    writeFileSync(join(OUT, name), wav(done));
    const level = (loud + 20 * Math.log10(gain)).toFixed(1);
    console.log(`${name.padEnd(18)} ${file.padEnd(42)} Spitze ${peak(done).toFixed(3)}  Lautheit ${level} dB(A)  Schwerpunkt ${Math.round(centroid)} Hz`);
  });
}
