import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Engine } from '../../src/engine/client';

/** Steht für den Worker: nimmt Aufträge an und antwortet erst, wenn der Test es sagt. */
class FakeWorker {
  static last: FakeWorker;
  onmessage: (e: { data: unknown }) => void = () => {};
  jobs: { id: number; request: { kind: string } }[] = [];
  constructor() { FakeWorker.last = this; }
  postMessage(m: { type: string; id: number; request: string }) {
    if (m.type === 'run') this.jobs.push({ id: m.id, request: JSON.parse(m.request) });
  }
  terminate() {}
  say(data: unknown) { this.onmessage({ data }); }
  answer(response: object) { this.say({ type: 'done', id: this.jobs.at(-1)!.id, response: JSON.stringify(response) }); }
  get kind() { return this.jobs.at(-1)!.request.kind; }
}
const start = () => {
  const engine = new Engine(() => {});
  FakeWorker.last.say({ type: 'ready', ms: 1 });
  return engine;
};
beforeEach(() => { vi.stubGlobal('Worker', FakeWorker); vi.stubGlobal('window', globalThis); vi.useFakeTimers(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('eine Rechnung schiebt den Lösungsweg nur auf', async () => {
  const engine = start();
  const steps = engine.run<{ ok: true }>({ kind: 'steps' }, 20_000, 'steps');
  const sum = engine.run<{ ok: true }>({ kind: 'calculate' }, 8000);
  FakeWorker.last.answer({ ok: false, error: { kind: 'aborted', message: '' } });
  expect(FakeWorker.last.kind).toBe('calculate');
  FakeWorker.last.answer({ ok: true });
  expect(await sum).toEqual({ ok: true });
  expect(FakeWorker.last.kind).toBe('steps');
  FakeWorker.last.answer({ ok: true, way: 1 });
  expect(await steps).toEqual({ ok: true, way: 1 });
});
test('das gilt auch, wenn der Kern ersetzt werden musste', async () => {
  const engine = start();
  const steps = engine.run<{ ok: true }>({ kind: 'steps' }, 20_000, 'steps');
  const sum = engine.run<{ ok: true }>({ kind: 'calculate' }, 8000);
  vi.advanceTimersByTime(1600);
  FakeWorker.last.say({ type: 'ready', ms: 1 });
  FakeWorker.last.answer({ ok: true });
  await sum;
  FakeWorker.last.answer({ ok: true });
  expect(await steps).toEqual({ ok: true });
});
test('eine aufgeschobene Arbeit lässt sich noch abbrechen', async () => {
  const engine = start();
  const steps = engine.run({ kind: 'steps' }, 20_000, 'steps');
  void engine.run({ kind: 'calculate' }, 8000);
  engine.cancel('steps');
  expect(await steps).toMatchObject({ ok: false, error: { kind: 'aborted' } });
  FakeWorker.last.answer({ ok: false });
  FakeWorker.last.answer({ ok: true });
  expect(FakeWorker.last.jobs).toHaveLength(2);
});
test('eine Vorschau fällt weg', async () => {
  const engine = start();
  const preview = engine.run({ kind: 'calculate' }, 1500, 'preview');
  void engine.run({ kind: 'calculate' }, 8000);
  expect(await preview).toMatchObject({ ok: false, error: { kind: 'aborted' } });
});
