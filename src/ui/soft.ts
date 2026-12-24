import { computed, signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';

/** Aktion für eine der vier Funktionstasten unter der Anzeige. `label` ist schon übersetzt und höchstens 11 Zeichen lang. */
export interface Soft {
  label: string;
  act: () => void;
  /** Leuchtet: ein Schalter ist an oder diese Ansicht ist offen. */
  on?: boolean;
  /** Geht gerade nicht: Die Taste bleibt leer. */
  off?: boolean;
  /** Nebensache: steht immer in der Liste hinter „Mehr“. */
  more?: boolean;
  /** Ausführlicher Name für diese Liste. */
  name?: string;
}
export type SoftKeys = (Soft | null)[];

/** Höchstens vier Aktionen auf den Tasten. Sind es mehr, bleiben die ersten drei und die vierte öffnet die Liste mit dem Rest. */
export function arrange(keys: SoftKeys): { row: SoftKeys; rest: Soft[] } {
  const main = keys.filter((k) => !k?.more);
  const aside = keys.filter((k) => k?.more);
  const room = main.length <= 4 && !aside.length ? 4 : 3;
  const usable = (k: Soft | null | undefined) => (k && !k.off ? k : null);
  return { row: Array.from({ length: 4 }, (_, i) => (i < room ? usable(main[i]) : null)), rest: [...main.slice(room), ...aside].filter((k) => usable(k)) as Soft[] };
}

const layers = signal<{ id: object; level: number; keys: SoftKeys }[]>([]);
/** Es gilt die höchste Ebene, bei gleicher Ebene die zuletzt geöffnete. */
const top = computed(() => layers.value.reduce((a, b) => (b.level >= a.level ? b : a), { id: {}, level: -1, keys: [] as SoftKeys }));
export const softKeys = computed(() => arrange(top.value.keys));

/** Ist die Liste hinter „Mehr“ offen? Die gewählte Zeile, sonst null. */
export const more = signal<number | null>(null);

/** Belegt die Funktionstasten, solange die Komponente zu sehen ist. Ebenen: 0 Bereich, 1 Ansicht darin, 10 Blatt darüber. */
export function useSoft(keys: SoftKeys, level = 0): void {
  const id = useRef({}).current;
  useLayoutEffect(() => { layers.value = [...layers.peek().filter((l) => l.id !== id), { id, level, keys }]; });
  useLayoutEffect(() => () => { layers.value = layers.peek().filter((l) => l.id !== id); more.value = null; }, []);
}
