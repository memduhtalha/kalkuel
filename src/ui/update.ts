import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { signal } from '@preact/signals';
import { version } from '../../package.json';
import { t } from '../i18n';
import { persisted, say } from './state';

/** `known`: neueste Version, die beim letzten Nachsehen auf GitHub lag. */
interface Stored { auto: boolean; last: number; known: string }
export const updates = persisted<Stored>('update', { auto: true, last: 0, known: '' });
export type Stage = { at: 'idle' | 'checking' | 'latest' | 'offline' | 'failed' } | { at: 'loading'; percent: number };
export const stage = signal<Stage>({ at: 'idle' });

/** Vergleicht 0.10.0 und 0.9.1 Zahl für Zahl. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i]! > (y[i] ?? 0);
}
/** Neuere Version als die laufende, sonst leer. Nach dem Update verschwindet der Hinweis von selbst. */
export const available = () => (isNewer(updates.value.known, version) ? updates.value.known : '');

const DAY = 86_400_000;
export const due = (s: Stored, now: number) => s.auto && Math.abs(now - s.last) > DAY;

let installable = false;
export async function check(): Promise<void> {
  if (stage.value.at === 'checking' || stage.value.at === 'loading') return;
  stage.value = { at: 'checking' };
  try {
    const found = await invoke<{ version: string; installable: boolean } | null>('update_check');
    installable = !!found?.installable;
    updates.value = { ...updates.value, last: Date.now(), known: found?.version ?? '' };
    stage.value = { at: found ? 'idle' : 'latest' };
  } catch { stage.value = { at: 'offline' }; }
}
/** Lädt die neue Version und startet Kalkül damit neu. Ohne prüfbare Datei öffnet sich die Webseite. */
export async function install(): Promise<void> {
  if (stage.value.at === 'loading') return;
  if (!installable) await check();
  if (stage.value.at === 'offline' || !available()) return;
  if (!installable) return openPage(true);
  stage.value = { at: 'loading', percent: 0 };
  const progress = new Channel<number>((percent) => { stage.value = { at: 'loading', percent }; });
  try { await invoke('update_install', { progress }); } catch (e) { console.warn(e); stage.value = { at: 'failed' }; }
}
export const openPage = (downloads = false) => void (isTauri() ? invoke('open_page', { downloads }).catch(() => say(t('Der Browser lässt sich nicht öffnen'))) : window.open('https://github.com/memduhtalha/kalkuel', '_blank', 'noopener'));

/** Beim Start, aber erst, wenn alles andere fertig ist. */
export function checkQuietly(): void {
  if (!isTauri()) return;
  setTimeout(() => { if (due(updates.value, Date.now())) void check().then(() => { if (stage.value.at !== 'checking') stage.value = { at: 'idle' }; }); }, 6000);
}
