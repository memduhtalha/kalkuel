import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { Output } from '../../engine/client';
import { message, t } from '../../i18n';
import { busy, code, engine, engineState } from '../state';
import { onCommand } from '../target';

const out = signal('');
const problem = signal('');
/** So viel Text zeigt die Ausgabe höchstens; der Anfang fällt zuerst weg. */
const KEEP = 20_000;

export async function runCode(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  out.value = '';
  problem.value = '';
  const add = (text: string) => (out.value = (out.value + text).slice(-KEEP));
  const r = await engine.run<Output>({ kind: 'python', code: code.value }, 60_000, 'main', add);
  busy.value = false;
  if (r.ok) {
    add(r.output);
    problem.value = !r.error ? '' : r.error.line ? t('Zeile {line}: {text}', { line: r.error.line, text: t(r.error.text) }) : t(r.error.text);
    if (!out.value && !r.error) out.value = t('Fertig, ohne Ausgabe.');
  } else problem.value = r.error.kind === 'aborted' ? t('Gestoppt.') : message(r.error);
}

const type = (text: string) => document.execCommand('insertText', false, text);

function indent(e: KeyboardEvent, ta: HTMLTextAreaElement): void {
  const at = ta.selectionStart;
  const start = ta.value.lastIndexOf('\n', at - 1) + 1;
  const before = ta.value.slice(start, at);
  if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    type('    ');
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const spaces = Math.min(4, /^ */.exec(ta.value.slice(start))![0].length);
    if (!spaces) return;
    ta.setSelectionRange(start, start + spaces);
    document.execCommand('delete');
    ta.setSelectionRange(Math.max(start, at - spaces), Math.max(start, at - spaces));
  } else if (e.key === 'Backspace' && at === ta.selectionEnd && /^ +$/.test(before)) {
    // In der Einrückung nimmt die Rücktaste eine ganze Stufe weg.
    e.preventDefault();
    ta.setSelectionRange(at - (before.length % 4 || 4), at);
    document.execCommand('delete');
  } else if (e.key === 'Enter' && !e.ctrlKey) {
    // Einrückung übernehmen, nach einem Doppelpunkt eine Stufe tiefer, nach return eine höher.
    e.preventDefault();
    const deep = /^ */.exec(before)![0].length;
    const next = /:\s*(#.*)?$/.test(before) ? deep + 4 : /^\s*(return|break|continue|pass|raise)\b/.test(before) ? Math.max(0, deep - 4) : deep;
    type(`\n${' '.repeat(next)}`);
  }
}

export function Python() {
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => onCommand({ equals: () => void runCode(), decimalEquals: () => void runCode(), ok: () => type('\n') }), []);
  useEffect(() => document.querySelector<HTMLTextAreaElement>('.python textarea')?.focus(), []);
  useEffect(() => { pre.current!.scrollTop = pre.current!.scrollHeight; }, [out.value, problem.value]);
  const loading = engineState.value === 'loading';
  return (
    <div class="view python">
      <textarea spellcheck={false} value={code.value} aria-label={t('Programm')} onInput={(e) => (code.value = e.currentTarget.value)} onKeyDown={(e) => indent(e, e.currentTarget)} />
      <div class="output">
        <div class="bar">
          {busy.value
            ? <button class="go stop" onClick={() => engine.cancel()}>{t('Stopp')}</button>
            : <button class="go run" onClick={() => void runCode()} disabled={loading}>{loading ? t('Lädt …') : t('Ausführen')}</button>}
          <small>{busy.value ? t('läuft …') : t('Strg + Enter')}</small>
        </div>
        <pre ref={pre}>{out.value}{problem.value && <b role="status">{out.value && !out.value.endsWith('\n') ? '\n' : ''}{problem.value}</b>}</pre>
      </div>
    </div>
  );
}
