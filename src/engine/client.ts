import type { CalcError } from '../core/ast';
import type { Approx } from '../core/format';
import type { FromWorker, ToWorker } from './exact-worker';

export interface Answer { ok: true; latex: string | null; approx: Approx | null; plusC: boolean; notes: string[] }
export interface Solved { ok: true; variable: string; solutions: Answer[]; text: string; args?: Record<string, string>; set: string | null; conditions: string[]; families: string[] }
export interface MatrixFacts { ok: true; det: string | null; inverse: string[][] | null; transposed: string[][]; rank: number; eigen: string[] | null }
export interface Output { ok: true; output: string; error: { line: number | null; text: string } | null }
export type Failed = { ok: false; error: CalcError };

interface Job { id: number; request: string; limit: number; done: (r: unknown) => void; started: boolean; stopped?: boolean; timer?: number; kind: string; onText?: (text: string) => void }

const fail = (kind: CalcError['kind'], message: string): Failed => ({ ok: false, error: { kind, message } });

/** Spricht mit dem exakten Rechenkern. Es läuft immer eine Rechnung; die übrigen warten. */
export class Engine {
  private worker!: Worker;
  private flag!: Uint8Array;
  private queue: Job[] = [];
  private active: Job | null = null;
  private nextId = 1;
  private ready = false;
  private broken = false;

  constructor(private readonly onState: (s: 'loading' | 'ready' | 'failed') => void) {
    this.spawn();
  }

  /** `kind` fasst Gleichartiges zusammen: eine neue Vorschau ersetzt die alte. */
  run<T>(request: object, limit: number, kind = 'main', onText?: (text: string) => void): Promise<T | Failed> {
    if (this.broken) return Promise.resolve(fail('engine', 'Der exakte Rechenkern ist nicht geladen. Starte Kalkül neu.'));
    if (kind !== 'main') this.cancel(kind);
    // Eine echte Rechnung wartet nicht. Eine Vorschau ist dann überholt, Weg und Einblick kommen danach noch einmal dran.
    else if (this.active?.kind === 'preview') this.cancel('preview');
    else if (this.active && this.active.kind !== 'main') this.postpone(this.active);
    return new Promise((resolve) => {
      this.queue.push({ id: this.nextId++, request: JSON.stringify(request), limit, kind, onText, started: false, done: resolve as (r: unknown) => void });
      this.next();
    });
  }

  cancel(kind = 'main'): void {
    for (const job of this.queue.filter((j) => j.kind === kind)) job.done(fail('aborted', 'Abgebrochen.'));
    this.queue = this.queue.filter((j) => j.kind !== kind);
    if (this.active?.kind === kind) this.interrupt(this.active, 'aborted');
  }

  private postpone(job: Job): void {
    if (job.stopped) return;
    this.queue.push({ ...job, id: this.nextId++, started: false, timer: undefined });
    job.done = () => {};
    this.interrupt(job, 'aborted');
  }

  private interrupt(job: Job, why: 'aborted' | 'timeout'): void {
    job.done(why === 'aborted' ? fail('aborted', 'Abgebrochen.') : fail('timeout', 'Das dauert zu lange. Kalkül hat die Rechnung gestoppt.'));
    job.done = () => {};
    job.onText = undefined;
    job.stopped = true;
    if (job.started) this.flag[0] = 2;
    clearTimeout(job.timer);
    // Hört der Kern nicht auf das Zeichen, wird er ersetzt.
    job.timer = window.setTimeout(() => {
      if (this.active !== job) return;
      this.worker.terminate();
      this.active = null;
      this.spawn();
    }, 1500);
  }

  private spawn(): void {
    this.ready = false;
    this.onState('loading');
    const shared = new SharedArrayBuffer(1);
    this.flag = new Uint8Array(shared);
    this.worker = new Worker(new URL('./exact-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data);
    this.worker.onerror = () => this.fail();
    this.worker.postMessage({ type: 'init', interrupt: shared } satisfies ToWorker);
  }

  private fail(): void {
    this.broken = true;
    this.onState('failed');
    for (const job of [...(this.active ? [this.active] : []), ...this.queue]) job.done(fail('engine', 'Der exakte Rechenkern ist nicht geladen. Starte Kalkül neu.'));
    this.queue = [];
    this.active = null;
  }

  private receive(data: FromWorker): void {
    if (data.type === 'ready') {
      this.ready = true;
      this.onState('ready');
      this.next();
    } else if (data.type === 'failed') {
      this.fail();
    } else if (this.active?.id === data.id) {
      if (data.type === 'text') {
        this.active.onText?.(data.text);
        return;
      }
      if (data.type === 'started') {
        this.active.started = true;
        return;
      }
      clearTimeout(this.active.timer);
      this.active.done(JSON.parse(data.response));
      this.active = null;
      this.next();
    }
  }

  private next(): void {
    if (!this.ready || this.active) return;
    // Echte Rechnungen zuerst, dann Vorschauen.
    const i = Math.max(0, this.queue.findIndex((j) => j.kind === 'main'));
    const [job] = this.queue.splice(i, 1);
    if (!job) return;
    this.active = job;
    job.timer = window.setTimeout(() => this.interrupt(job, 'timeout'), job.limit);
    this.worker.postMessage({ type: 'run', id: job.id, request: job.request } satisfies ToWorker);
  }
}
