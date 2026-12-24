import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { approxLatex } from '../../core/format';
import type { Answer, Failed, Solved } from '../../engine/client';
import { message, t } from '../../i18n';
import { Result, Tex } from '../Tex';
import { present } from '../result';
import { useSoft } from '../soft';
import { engine, engineState, mode, persisted, say, sheet } from '../state';
import { subject } from '../subject';
import { getField, insert, onCommand } from '../target';
import './steps.css';

interface Step { rule: string; args?: Record<string, string>; math: string; detail?: string[]; sub?: Step[] }
interface Way { ok: true; title: string; steps: Step[]; ways?: { name: string; steps: Step[] }[]; result: Answer | Solved }
/** Eine Zeile des Wegs: ein Schritt oder eines der Ergebnisse am Ende. */
interface Row { key: string; depth: number; step?: Step; answer?: Answer; tex?: string; text?: string; parent?: string }

/** Der zuletzt gewählte Rechenweg gilt auch für die nächste Gleichung. */
const favourite = persisted('steps.way', '');

/** Namen wie ggT stehen auch in Formeln in der eingestellten Sprache, ebenso die Worte in Fallunterscheidungen. */
const words = (tex: string) => tex.replace(/\\operatorname\{(\w+)\}/g, (_, n: string) => `\\operatorname{${t(n)}}`);

/** Zerlegt eine Formel an Stellen, an denen eine neue Zeile anfangen darf: zwischen Aussagen, sonst vor einem Gleichheitszeichen. */
export function pieces(tex: string): { parts: string[]; claims: boolean } {
  const cut = (mark: RegExp) => {
    const out = [''];
    let depth = 0;
    for (let i = 0; i < tex.length;) {
      const rest = tex.slice(i);
      const hit = depth === 0 && i > 0 ? mark.exec(rest)?.[0] : undefined;
      const token = hit ?? /^(?:\\[a-zA-Z]+|\\?[^])/.exec(rest)![0];
      if (hit !== undefined) out.push(hit.replace(/^,?(?:\\quad)?/, ''));
      else {
        if (token === '{' || token === '\\left' || token === '\\begin') depth++;
        else if (token === '}' || token === '\\right' || token === '\\end') depth--;
        out[out.length - 1] += token;
      }
      i += token.length;
    }
    return out;
  };
  const claims = cut(/^(?:,\\quad|\\quad(?=\\vee))/);
  return claims.length > 1 ? { parts: claims, claims: true } : { parts: cut(/^=/), claims: false };
}

/** Formel, die erst umbricht, dann kleiner wird und sich erst danach seitlich schieben lässt. */
function Formula({ children, class: name }: { children: string; class: string }) {
  const box = useRef<HTMLDivElement>(null);
  const { parts, claims } = pieces(words(children));
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => {
      const inner = el.firstElementChild as HTMLElement;
      inner.style.fontSize = '';
      const k = el.clientWidth / inner.scrollWidth;
      if (k < 1) inner.style.fontSize = `${Math.max(0.62, k * 0.98)}em`;
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  });
  return <div class={name} ref={box}><div class={claims ? 'claims' : undefined}>{parts.map((p, i) => <Tex key={i}>{p}</Tex>)}</div></div>;
}

/** Regeltext mit eingesetzten Formeln. */
const Rule = ({ step }: { step: Step }) => (
  <p class="rule">{t(step.rule).split(/\{(\w+)\}/).map((part, i) => (i % 2 ? <Tex key={i}>{words(step.args?.[part] ?? '')}</Tex> : part))}</p>
);

const rowsOf = (steps: Step[], open: Set<string>, parent = ''): Row[] => steps.flatMap((step, i) => {
  const key = parent ? `${parent}.${i + 1}` : `${i + 1}`;
  return [{ key, depth: key.split('.').length - 1, step, parent: parent || undefined }, ...(step.sub && open.has(key) ? rowsOf(step.sub, open, key) : [])];
});
function results(r: Way['result']): Row[] {
  const row = (i: number, x: Partial<Row>): Row => ({ key: `=${i}`, depth: 0, ...x });
  if (!('solutions' in r)) return [row(0, { answer: r })];
  const v = (tex: string) => `${r.variable}=${tex}`;
  const all = [...r.solutions.map((answer, i) => row(i, { answer, tex: `${r.variable}=` })), ...r.families.map((f, i) => row(r.solutions.length + i, { tex: v(f) }))];
  return all.length ? all : [row(0, { text: message({ message: r.text, args: r.args }) })];
}

const close = () => { sheet.value = null; getField()?.focus(); };
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
function put(a: Answer): void {
  const tex = a.latex ?? (a.approx && approxLatex(a.approx));
  if (!tex) return say(t('Das lässt sich nicht einsetzen'));
  const typed = subject.value?.latex;
  sheet.value = null;
  mode.value = 'calc';
  requestAnimationFrame(() => {
    const f = getField();
    // Steht die Aufgabe selbst noch im Feld, tritt das Ergebnis an ihre Stelle.
    if (f && f.value === typed) f.executeCommand('selectAll');
    insert({ tex, text: '' });
  });
}

export function Steps() {
  const s = subject.value;
  const [way, setWay] = useState<Way | Failed | null>(null);
  useEffect(() => {
    if (!s) return;
    let current = true;
    setWay(null);
    void engine.run<Way>({ kind: 'steps', expr: s.expr, sides: s.sides, env: s.env, angle: s.angle }, 20_000, 'steps').then((r) => { if (current) setWay(r); });
    return () => { current = false; engine.cancel('steps'); };
  }, [s]);
  if (s && way?.ok) return <Tape task={s.latex} way={way} />;
  return <Waiting text={!s ? t('Wähle zuerst eine Rechnung.') : way && !way.ok ? message(way.error) : null} task={s?.latex} />;
}

function Waiting({ text, task }: { text: string | null; task?: string }) {
  useEffect(() => onCommand({ ok: () => (text ? close() : undefined), equals: () => (text ? close() : undefined) }, 10), [text]);
  useSoft([text && task ? { label: t('Einblick'), act: () => { sheet.value = 'insight'; } } : null, null, null, { label: t('Schließen'), act: close }], 10);
  return (
    <div class="steps">
      {task && <div class="asked"><Formula class="task">{task}</Formula></div>}
      <p class="empty">{text ?? <><span class="spin" />{engineState.value === 'loading' ? t('Der exakte Rechenkern lädt …') : t('Kalkül sucht den Weg …')}</>}</p>
    </div>
  );
}

function Tape({ task, way }: { task: string; way: Way }) {
  const tape = useRef<HTMLDivElement>(null);
  /** Wohin das Band gerade läuft; bei schnellem Tippen ist es dort noch nicht angekommen. */
  const aim = useRef(0);
  const roll = (top: number) => {
    const box = tape.current!;
    aim.current = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight));
    box.scrollTo({ top: aim.current, behavior: calm() ? 'auto' : 'smooth' });
  };
  const names = way.ways?.map((w) => w.name) ?? [];
  const chosen = Math.max(0, names.indexOf(favourite.value));
  const steps = way.ways?.[chosen]?.steps ?? way.steps;
  // `shown` zählt die aufgedeckten Schritte; der letzte ist das Ergebnis.
  const [{ at, shown, open }, set] = useState({ at: '1', shown: 1, open: new Set<string>() });
  const total = steps.length + 1;
  /** „Alle“ zeigt auch die Sätze der anderen Schritte, sonst stehen dort nur ihre Formeln. */
  const full = shown === Infinity;
  const ends = results(way.result);
  const rows = [...rowsOf(steps.slice(0, shown), open), ...(shown >= total ? ends : [])];
  const here = Math.max(0, rows.findIndex((r) => r.key === at));
  const row = rows[here]!;
  const answer = row.answer ?? ends.find((r) => r.answer)?.answer;

  /** Ein Schritt, der höher ist als das Fenster, läuft erst ganz durch, bevor es weitergeht. */
  const slide = (d: 1 | -1) => {
    const box = tape.current!;
    const el = box.querySelector<HTMLElement>('[aria-current]');
    const hidden = el ? (d > 0 ? el.offsetTop + el.offsetHeight - aim.current - box.clientHeight : aim.current - el.offsetTop) : 0;
    if (hidden > 6) roll(aim.current + d * Math.min(hidden + 4, box.clientHeight * 0.7));
    return hidden > 6;
  };
  const next = () => {
    if (slide(1)) return;
    if (rows[here + 1]) return set({ at: rows[here + 1]!.key, shown, open });
    if (shown < total) set({ at: shown + 1 === total ? '=0' : `${shown + 1}`, shown: shown + 1, open });
  };
  const back = () => { if (slide(-1)) return; if (here) set({ at: rows[here - 1]!.key, shown, open }); else roll(0); };
  const toggle = (key: string) => {
    const now = new Set(open);
    if (!now.delete(key)) now.add(key);
    set({ at: key, shown, open: now });
  };
  const all = () => set({ at, shown: !full ? Infinity : row.step ? Number(at.split('.')[0]) : total, open });
  const other = () => {
    favourite.value = names[(chosen + 1) % names.length]!;
    set({ at: '1', shown: full ? Infinity : 1, open: new Set() });
  };
  const ok = () => (row.step?.sub ? toggle(row.key) : row.answer ? put(row.answer) : here === rows.length - 1 && shown >= total ? close() : next());
  /** Zu breite Formeln schieben sich erst seitlich, dann öffnet → und schließt ← die Zwischenschritte. */
  const side = (d: 1 | -1) => {
    const wide = [...(tape.current?.querySelectorAll<HTMLElement>('[aria-current] .math,[aria-current] .detail') ?? [])].find((e) => (d > 0 ? e.scrollLeft + e.clientWidth < e.scrollWidth - 1 : e.scrollLeft > 0));
    if (wide) return wide.scrollBy({ left: d * wide.clientWidth * 0.6, behavior: calm() ? 'auto' : 'smooth' });
    if (row.step?.sub && open.has(row.key) === d < 0) toggle(row.key);
    else if (d < 0 && row.parent) toggle(row.parent);
  };
  const copy = () => {
    const tex = row.step?.math ?? `${row.tex ?? ''}${row.answer?.latex ?? ''}`;
    if (tex) void navigator.clipboard.writeText(tex).then(() => say(t('Kopiert: {text}', { text: tex.length > 34 ? `${tex.slice(0, 32)}…` : tex })), () => say(t('Kopieren ging nicht')));
  };

  const keys = useRef({ next, back, ok, side, copy });
  keys.current = { next, back, ok, side, copy };
  useEffect(() => onCommand({
    down: () => keys.current.next(), up: () => keys.current.back(), left: () => keys.current.side(-1), right: () => keys.current.side(1),
    ok: () => keys.current.ok(), equals: () => keys.current.ok(), copy: () => keys.current.copy(),
  }, 10), []);
  const last = here === rows.length - 1 && shown >= total;
  useSoft([
    { label: t('Weiter'), act: next, off: last }, { label: t('Zurück'), act: back, off: !here },
    { label: t('Genauer'), act: () => toggle(row.key), on: open.has(row.key), off: !row.step?.sub },
    { label: t('Alle'), name: t('Alle Schritte zeigen'), act: all, on: full, more: true },
    { label: t('Variante'), name: t('Anders rechnen: {name}', { name: t(names[(chosen + 1) % names.length] ?? '') }), act: other, off: names.length < 2, more: true },
    { label: t('Einsetzen'), name: t('Ergebnis einsetzen'), act: () => answer && put(answer), off: !answer, more: true },
    { label: t('Kopieren'), name: t('Diese Zeile kopieren'), act: copy, off: !row.step && !row.answer?.latex && !row.tex, more: true },
  ], 10);
  // Der aktuelle Schritt steht immer etwa auf gleicher Höhe, darüber bleibt Platz für die letzten.
  useLayoutEffect(() => {
    const box = tape.current!;
    const el = box.querySelector<HTMLElement>('[aria-current]');
    if (el) roll(el.offsetTop - Math.max(0, Math.min(box.clientHeight * 0.42, box.clientHeight - el.offsetHeight - 8)));
  }, [at, shown, open, chosen]);

  return (
    <div class="steps">
      <div class="asked"><Formula class="task">{task}</Formula><small>{t('{n} von {m}', { n: Math.min(row.step ? Number(row.key.split('.')[0]) : steps.length, steps.length), m: steps.length })}</small></div>
      <div class="tape" ref={tape} onScroll={(e) => e.currentTarget.classList.toggle('deep', e.currentTarget.scrollTop > 4)} onScrollEnd={(e) => { aim.current = e.currentTarget.scrollTop; }} role="list" aria-live="polite" aria-label={t(way.title)}>
        {rows.map((r) => {
          const now = r === row;
          const click = () => (now && r.step?.sub ? toggle(r.key) : set({ at: r.key, shown, open }));
          if (!r.step) return (
            <div key={`${chosen}${r.key}`} class="step end" role="listitem" aria-current={now ? 'step' : undefined} onClick={click}>
              {r.text ? <p class="says">{r.text}</p> : <div class="answer">{r.tex && <Tex>{words(r.answer && present(r.answer, false).main.startsWith('\\approx') ? r.tex.replace(/=$/, '') : r.tex)}</Tex>}{r.answer && <Result value={r.answer.latex ? { ...r.answer, latex: words(r.answer.latex) } : r.answer} decimal={false} />}</div>}
            </div>
          );
          const { step } = r;
          return (
            <div key={`${chosen}:${r.key}`} class={`step d${Math.min(r.depth, 3)}`} role="listitem" aria-current={now ? 'step' : undefined} aria-expanded={step.sub ? open.has(r.key) : undefined} onClick={click}>
              {(now || full) && <Rule step={step} />}
              {now && step.detail?.map((d) => <Formula key={d} class="detail">{d}</Formula>)}
              <Formula class="math">{step.math}</Formula>
            </div>
          );
        })}
      </div>
    </div>
  );
}
