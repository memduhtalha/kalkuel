import { defineConfig } from 'vitest/config';

// SharedArrayBuffer (Abbruch im Rechenkern) gibt es nur mit diesen Headern.
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true, headers, watch: { ignored: ['**/src-tauri/**'] } },
  preview: { port: 4173, strictPort: true, headers },
  worker: { format: 'es' },
  // WebView2 ist immer ein aktuelles Chromium.
  build: { target: 'esnext' },
  test: { include: ['tests/**/*.test.{ts,tsx}'], setupFiles: ['tests/setup.ts'] },
});
