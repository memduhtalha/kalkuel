import type { loadPyodide as LoadPyodide } from 'pyodide';
import pythonSource from './exact.py?raw';

export type ToWorker =
  | { type: 'init'; interrupt: SharedArrayBuffer }
  | { type: 'run'; id: number; request: string };

export type FromWorker =
  | { type: 'ready'; ms: number }
  | { type: 'failed'; message: string }
  | { type: 'started'; id: number }
  | { type: 'text'; id: number; text: string }
  | { type: 'done'; id: number; response: string };

// Der Worker braucht nur postMessage und onmessage, die DOM-Typen kennen hier aber das Fenster.
const port = self as unknown as {
  postMessage(message: FromWorker): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

const WARM_UP = JSON.stringify({
  kind: 'calculate', angle: 'rad', env: { vars: {}, ans: null },
  expr: { t: 'int', v: 'x', x: { t: 'fn', n: 'sin', a: [{ t: 'sym', n: 'x' }] } },
});

let evaluate: (request: string) => string;
let flag: Uint8Array;
let current = 0;

async function load(interrupt: SharedArrayBuffer): Promise<void> {
  const base = new URL('/pyodide/', self.location.origin).href;
  // Als volle Adresse, damit Vite die Datei aus public/ nicht bündeln will.
  const pyodideUrl = `${base}pyodide.mjs`;
  const { loadPyodide } = (await import(/* @vite-ignore */ pyodideUrl)) as { loadPyodide: typeof LoadPyodide };
  // packageBaseUrl ausdrücklich setzen: sonst ist als Ausweichadresse ein CDN eingetragen.
  const pyodide = await loadPyodide({ indexURL: base, packageBaseUrl: base });
  await pyodide.loadPackage('sympy');
  pyodide.runPython(pythonSource);
  evaluate = pyodide.globals.get('evaluate');
  pyodide.globals.set('emit', (text: string) => port.postMessage({ type: 'text', id: current, text }));
  // Einmal rechnen lassen: die erste echte Rechnung ist dann schon schnell.
  evaluate(WARM_UP);
  flag = new Uint8Array(interrupt);
  pyodide.setInterruptBuffer(flag);
}

port.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      await load(data.interrupt);
      // Zeit seit dem Start des Workers
      port.postMessage({ type: 'ready', ms: performance.now() });
    } else {
      // Ein Abbruch, der für die vorige Rechnung zu spät kam, darf diese nicht treffen.
      flag[0] = 0;
      current = data.id;
      port.postMessage({ type: 'started', id: data.id });
      port.postMessage({ type: 'done', id: data.id, response: evaluate(data.request) });
    }
  } catch (error) {
    port.postMessage({ type: 'failed', message: String(error) });
  }
};
