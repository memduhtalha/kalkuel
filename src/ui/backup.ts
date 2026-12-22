/** Alles, was Kalkül speichert, als eine Datei. */
const ours = (key: string) => /^kalkuel[-.]/.test(key);

export function pack(storage: Record<string, string>): string {
  return JSON.stringify({ app: 'kalkuel', data: Object.fromEntries(Object.entries(storage).filter(([k]) => ours(k))) }, null, 1);
}

/** null: das ist keine Sicherung von Kalkül. */
export function unpack(text: string): Record<string, string> | null {
  try {
    const { app, data } = JSON.parse(text) as { app: string; data: Record<string, string> };
    const all = Object.entries(data);
    if (app !== 'kalkuel' || !all.length || !all.every(([k, v]) => ours(k) && typeof v === 'string')) return null;
    all.forEach(([, v]) => JSON.parse(v));
    return data;
  } catch {
    return null;
  }
}

/** Ersetzt alles Gespeicherte; ohne `data` bleibt nichts übrig. */
export function restore(data: Record<string, string> = {}): void {
  Object.keys(localStorage).filter(ours).forEach((k) => localStorage.removeItem(k));
  for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
  location.reload();
}

export function download(): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([pack({ ...localStorage })], { type: 'application/json' }));
  link.download = `kalkuel-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
