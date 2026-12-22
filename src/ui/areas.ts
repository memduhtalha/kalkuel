/** Die Bereiche von Kalkül. Reihenfolge = Reihenfolge im Menü und bei Strg + Zahl. */
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

export const AREAS = [
  { id: 'calc', name: 'Rechnen', hint: 'Brüche, Wurzeln, Integrale', icon: svg('M5 7h6M8 4v6M14 7h5M5 15l5 5M10 15l-5 5M14 16h5M14 19.500h5') },
  { id: 'graph', name: 'Graph', hint: 'Funktionen zeichnen', icon: svg('M4 4v16h16M6 16c3-13 6-11 7-6s3 7 6-4') },
  { id: 'solve', name: 'Lösen', hint: 'Gleichungen', icon: svg('M4 8l5 8M9 8l-5 8M13 10.500h7M13 14.500h7') },
  { id: 'table', name: 'Tabelle', hint: 'Wertetabelle', icon: svg('M4 5h16v14H4zM4 9.500h16M4 14h16M10 5v14') },
  { id: 'stats', name: 'Statistik', hint: 'Daten, Regression, Verteilungen', icon: svg('M5 20V12M10 20V6M15 20v-9M20 20V9M3 20h18') },
  { id: 'units', name: 'Einheiten', hint: 'Umrechnen', icon: svg('M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4') },
  { id: 'constants', name: 'Konstanten', hint: 'Naturkonstanten', icon: svg('M12 10.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3M12 6c5 0 9 2.700 9 6s-4 6-9 6-9-2.700-9-6 4-6 9-6M12 2.500c3 0 5 4 5 9.500s-2 9.500-5 9.500-5-4-5-9.500 2-9.500 5-9.500') },
  { id: 'formulas', name: 'Formeln', hint: 'Formelsammlung, die mitrechnet', icon: svg('M5 4h14v16H5zM9 8h6M9 12h6M9 16h3') },
  { id: 'matrix', name: 'Matrix', hint: 'Determinante, Inverse', icon: svg('M8 4H5v16h3M16 4h3v16h-3M10 9h.1M14 9h.1M10 15h.1M14 15h.1') },
  { id: 'base', name: 'Zahlensysteme', hint: 'Hex, Binär, Bits', icon: svg('M5 6v12M9 6h5v12H9zM18 6v12') },
  { id: 'python', name: 'Python', hint: 'Kleine Programme', icon: svg('M8 7l-5 5 5 5M16 7l5 5-5 5M13.500 5l-3 14') },
] as const;

export type Mode = (typeof AREAS)[number]['id'];
/** Diese Bereiche haben eine eigene Taste auf dem Gehäuse. */
export const FAVORITES: Mode[] = ['calc', 'graph', 'solve', 'table', 'stats'];
export const area = (id: Mode) => AREAS.find((a) => a.id === id)!;
