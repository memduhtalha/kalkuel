import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { Expr } from '../../core/ast';
import { parseEquation } from '../../core/parse';
import type { Answer, Failed, Solved } from '../../engine/client';
import { message, t } from '../../i18n';
import { toCalc } from '../act';
import { Whole } from '../Whole';
import { Line } from '../kit';
import { Crossing } from '../Crossing';
import { MathInput, readLatex } from '../MathInput';
import { focusStop } from '../nav';
import { present } from '../result';
import { useSoft } from '../soft';
import { angle, busy, engine, engineState, env, equation, persisted, say, sheet } from '../state';
import { subject } from '../subject';
import { getField, onCommand, settled } from '../target';
import { Result, Tex } from '../Tex';
import { draw, toSubject } from './Calculate';
import './areas.css';

interface SystemSolved { ok: true; solutions: { name: string; value: Answer }[][]; text: string; args: Record<string, string> }
const solved = signal<Solved | Failed | null>(null);
const system = signal<SystemSolved | null>(null);
const drawn = signal<[Expr, Expr] | null>(null);
/** Weitere Gleichungen; mit ihnen wird aus der Gleichung ein System. */
const more = persisted<string[]>('system', []);
const MOST = 4;
const lines = () => [equation.value, ...more.value];
const forget = () => { solved.value = null; system.value = null; };
const setLine = (i: number, v: string) => {
  if (lines()[i] === v) return;
  if (i === 0) equation.value = v; else more.value = more.value.map((x, k) => (k === i - 1 ? v : x));
  forget();
};
const focusLine = (i: number) => requestAnimationFrame(() => { const f = document.querySelectorAll<HTMLElement>('.solve math-field')[i]; if (f) focusStop(f); });
/** In welcher Gleichung der Cursor steht. −1: in keiner. */
const lineAt = () => [...document.querySelectorAll('.solve math-field')].findIndex((f) => f === document.activeElement || f.contains(document.activeElement));

/** Fehlt die rechte Seite, ist null gemeint. Das steht dann auch im Feld. */
export const complete = (l: string) => (!l.trim() ? l : l.includes('=') ? l.replace(/=\s*$/, '=0') : `${l}=0`);

async function solve(): Promise<void> {
  if (busy.value) return;
  await settled();
  const texts = lines().map(readLatex).map(complete).filter((l) => l.trim());
  const sides: [Expr, Expr][] = [];
  forget();
  if (!texts.length) { solved.value = { ok: false, error: { kind: 'empty', message: 'Gib zuerst eine Gleichung ein.' } }; return; }
  for (const text of texts) {
    const r = parseEquation(text);
    if (!r.ok) { solved.value = { ok: false, error: r.error }; return; }
    sides.push(r.value);
  }
  lines().forEach((l, i) => setLine(i, complete(l)));
  busy.value = true;
  drawn.value = sides.length === 1 ? sides[0]! : null;
  const base = { env: env.value, angle: angle.value };
  if (sides.length > 1) {
    const r = await engine.run<SystemSolved>({ kind: 'system', systems: sides, ...base }, 30_000);
    if (r.ok) system.value = r; else solved.value = r;
  } else solved.value = await engine.run<Solved>({ kind: 'solve', sides: sides[0], ...base }, 30_000);
  busy.value = false;
}

/** Setzt das = hinter alles, worin der Cursor steht: aus √(x| wird √x = . */
export function insertEquals(): void {
  const f = getField();
  if (!f) return;
  f.focus();
  for (let i = 0; i < 8; i++) {
    const at = f.position;
    f.executeCommand('moveAfterParent');
    if (f.position === at) break;
  }
  f.insert('=', { selectionMode: 'after' });
}

/** Eine gerade angelegte Zeile holt sich den Cursor selbst, sobald ihr Feld da ist. */
let fresh = false;
function addLine(): void {
  if (lines().length >= MOST) return;
  fresh = true;
  more.value = [...more.value, ''];
  forget();
  setTimeout(() => { fresh = false; }, 300);
}
/** Leere Zeile mit ⌫ entfernen; sonst löscht die Taste ganz normal im Feld. */
function removeLine(): boolean {
  const i = lineAt();
  if (i < 0 || !more.value.length || lines()[i]) return false;
  const rest = lines().filter((_, k) => k !== i);
  equation.value = rest[0]!;
  more.value = rest.slice(1);
  forget();
  focusLine(Math.max(0, i - 1));
  return true;
}
function clear(): void {
  if (busy.value) return engine.cancel();
  if (!lines().some(Boolean)) more.value = [];
  // MathLive merkt sich Getipptes über das Leeren hinweg: Aus 5+x, C, x würde sonst 5+×.
  getField()?.executeCommand('moveToMathfieldEnd');
  if (solved.value || system.value) forget(); else { equation.value = ''; more.value = more.value.map(() => ''); }
  focusLine(0);
}
function plot(): void {
  // Aus y = … wird die Funktion rechts, sonst zeigen beide Seiten ihren Schnittpunkt.
  const sides = lines().flatMap((l) => { const [a = '', b = ''] = l.split('='); return a.trim() === 'y' ? [b] : b.trim() === 'y' ? [a] : [a, b]; });
  sides.map((x) => x.trim()).filter((x) => x && x !== '0').forEach(draw);
}
function steps(): void {
  const s = toSubject(complete(equation.value));
  if (!s) return say(t('Die Gleichung ist noch nicht vollständig'));
  subject.value = s;
  sheet.value = 'steps';
}
/** Ein Druck auf = setzt erst das Gleichheitszeichen, beim nächsten Mal wird gelöst. */
function equals(): void {
  const i = lineAt();
  if (i >= 0 && lines()[i] && !lines()[i]!.includes('=')) insertEquals(); else void solve();
}
function next(): void {
  const i = lineAt();
  if (i >= 0 && i < lines().length - 1) focusLine(i + 1); else void solve();
}

const EXAMPLES = [['x^2=5x-6'], ['x+y=5', 'x-y=1']];
/** Die Gleichung kommt aus dem Rechnen und soll gleich gelöst werden. */
export const autoSolve = signal(false);
export const put = (latex: string | null) => { if (latex) toCalc(latex); };

export function Solve() {
  useEffect(() => onCommand({ equals, ok: () => (lineAt() < 0 ? false : next()), clear, back: removeLine }), []);
  useEffect(() => { if (autoSolve.value && engineState.value === 'ready') { autoSolve.value = false; more.value = more.value.map(() => ''); void solve(); } }, [autoSolve.value, engineState.value]);
  const s = solved.value;
  const y = system.value;
  const some = lines().some((l) => l.trim());
  useSoft([
    { label: engineState.value === 'loading' ? t('Lädt …') : t('Lösen'), act: () => void solve(), off: !some || busy.value || engineState.value === 'loading' },
    { label: t('Lösungsweg'), act: steps, off: !equation.value.trim() || more.value.some((l) => l.trim()) },
    { label: t('Zeichnen'), act: plot, off: !some },
    { label: t('+ Gleichung'), act: addLine, off: lines().length >= MOST },
  ]);
  // Nur reelle Zahlen haben einen Platz im Bild.
  const at = s?.ok ? s.solutions.flatMap((a) => (a.approx && Number(a.approx[1]) === 0 ? [Number(a.approx[0])] : [])) : [];
  const load = (eqs: string[]) => { equation.value = eqs[0]!; more.value = eqs.slice(1); void solve(); };
  // Steht vor dem Wert schon ≈, wäre ein = davor falsch.
  const single = (a: Answer, name: string, key: string) => <Line key={key} onClick={() => put(a.latex)} end={<Whole><Result value={a} decimal={false} /></Whole>}><Tex>{present(a, false).main.startsWith('\\approx') ? name.replace(/=$/, '') : name}</Tex></Line>;
  const count = s?.ok ? s.solutions.length + s.families.length : 0;
  // Alle Lösungen sollen zu sehen sein: erst kleinere Schrift, dann weicht das Bild.
  const rows = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = rows.current!;
    const fit = () => {
      el.classList.remove('snug', 'alone');
      for (const c of ['snug', 'alone']) if (el.scrollHeight > el.clientHeight + 1) el.classList.add(c);
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el.parentElement!);
    return () => o.disconnect();
  }, [s, y, drawn.value]);
  return (
    <div class="view solve">
      <div class={`eqs${lines().length > 1 ? ' many' : ''}`}>
        {lines().map((l, i) => (
          <MathInput key={i} value={l} label={t('Gleichung')} hint={i ? t('Weitere Gleichung') : t('Gleichung eingeben')} focus={i === 0 || fresh} onInput={(v) => setLine(i, v)} />
        ))}
      </div>
      <div ref={rows} class={`rows${count > 2 || y ? ' tight' : ''}${count > 3 ? ' long' : ''}`} role="status">
        {busy.value && <p class="empty"><i class="spin" />{t('Kalkül rechnet, AC bricht ab')}</p>}
        {!s && !y && !busy.value && !some && <div class="examples"><p class="note">{t('Zum Beispiel')}</p>{EXAMPLES.map((x) => <Line key={x[0]} onClick={() => load(x)}><Tex>{x.join(',\\quad ')}</Tex></Line>)}</div>}
        {s && !s.ok && s.error.kind !== 'aborted' && <p class="error">{message(s.error)}</p>}
        {s?.ok && (
          <>
            {s.text && <p class={count ? 'note' : 'verdict'}>{message({ message: s.text, args: s.args })}</p>}
            {s.solutions.map((a, i) => single(a, s.solutions.length > 1 ? `${s.variable}_{${i + 1}}=` : `${s.variable}=`, String(i)))}
            {s.families.map((f) => <Line key={f} onClick={() => put(f)} end={<Whole><span class="main"><Tex>{f}</Tex></span></Whole>}><Tex>{`${s.variable}=`}</Tex></Line>)}
            {s.conditions.length > 0 && <p class="note">{t('Gilt für')} <Tex>{s.conditions.join(',\\; ')}</Tex></p>}
            {s.set && <p class="note"><Tex>{`${s.variable}\\in ${s.set}`}</Tex></p>}
          </>
        )}
        {y && (
          <>
            {y.text && <p class="note">{message({ message: y.text, args: y.args })}</p>}
            {y.solutions.map((sol, i) => [
              y.solutions.length > 1 && <p class="note" key={`h${i}`}>{t('Lösung {n}', { n: i + 1 })}</p>,
              ...sol.map((v) => single(v.value, `${v.name}=`, `${i}${v.name}`)),
            ])}
          </>
        )}
      </div>
      {s?.ok && drawn.value && at.length > 0 && <Crossing sides={drawn.value} name={s.variable} at={at} />}
    </div>
  );
}
