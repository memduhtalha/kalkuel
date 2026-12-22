import { signal } from '@preact/signals';

/**
 * Oberflächentexte stehen auf Deutsch im Code: t('Verlauf'). Die englischen Fassungen liegen in en/*.ts,
 * Schlüssel ist der deutsche Text. Platzhalter: t('In {n} gespeichert', { n: 'A' }).
 */
export type Lang = 'de' | 'en';
export const LANGS: Record<Lang, string> = { de: 'Deutsch', en: 'English' };

const files = import.meta.glob<{ default: Record<string, string> }>('./en/*.ts', { eager: true });
export const EN: Record<string, string> = Object.assign({}, ...Object.values(files).map((m) => m.default));

/** Sprache des Systems; Deutsch nur, wenn sie wirklich Deutsch ist. */
export const systemLang = (): Lang => (globalThis.navigator?.language?.toLowerCase().startsWith('de') ? 'de' : 'en');
export const lang = signal<Lang>(systemLang());

/** Meldung mit eingesetzten Werten. Auch die Werte können übersetzbar sein, zum Beispiel Funktionsnamen. */
export const message = (m: { message: string; args?: Record<string, string> }): string =>
  t(m.message, Object.fromEntries(Object.entries(m.args ?? {}).map(([k, v]) => [k, t(v)])));

export function t(de: string, args: Record<string, string | number> = {}): string {
  const text = lang.value === 'en' ? (EN[de] ?? de) : de;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (name in args ? String(args[name]) : all));
}
