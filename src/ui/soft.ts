import { computed, signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';

/** Beschriftung einer der sechs Funktionstasten unter der Anzeige. `label` ist schon übersetzt und höchstens 9 Zeichen lang. */
export interface Soft {
  label: string;
  act: () => void;
  /** Leuchtet: ein Schalter ist an oder diese Ansicht ist offen. */
  on?: boolean;
  /** Geht gerade nicht. */
  off?: boolean;
}
export type SoftKeys = (Soft | null)[];

const layers = signal<{ id: object; level: number; keys: SoftKeys }[]>([]);
/** Es gilt die höchste Ebene, bei gleicher Ebene die zuletzt geöffnete. */
export const softKeys = computed<SoftKeys>(() => layers.value.reduce((a, b) => (b.level >= a.level ? b : a), { id: {}, level: -1, keys: [] as SoftKeys }).keys);

/** Belegt F1 bis F6, solange die Komponente zu sehen ist. Ebenen: 0 Bereich, 1 Ansicht darin, 10 Blatt darüber. */
export function useSoft(keys: SoftKeys, level = 0): void {
  const id = useRef({}).current;
  useLayoutEffect(() => { layers.value = [...layers.peek().filter((l) => l.id !== id), { id, level, keys }]; });
  useLayoutEffect(() => () => { layers.value = layers.peek().filter((l) => l.id !== id); }, []);
}
